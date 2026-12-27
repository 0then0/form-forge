import "server-only";

import {
  DEFAULT_FORM_LANGUAGE,
  defaultFormSchema,
  formSchemaV1Schema,
  type FormSchemaV1,
} from "@form-forge/form-schema";
import { and, desc, eq, inArray, lt, max, ne, or } from "drizzle-orm";
import { createHash } from "node:crypto";
import { cache } from "react";
import { z } from "zod";

import { requireWorkspace } from "@/auth/permissions";
import { db } from "@/db/client";
import {
  auditLogs,
  forms,
  formVersions,
  outboxEvents,
  submissions,
  webhookDeliveries,
  webhookEndpoints,
} from "@/db/schema";
import { AppError, notFoundError } from "@/lib/errors";
import { requireUuidParam } from "@/lib/route-params";
import {
  formPolicyMutationSchema,
  type FormPolicy,
  invalidIntakeWindow,
  invalidOptionsError,
  isValidIntakeWindow,
  optionHistoryError,
  type OptionSeats,
} from "@/lib/form-policy";
import { slugify } from "@/lib/slug";

const hashSchema = (schema: FormSchemaV1): string =>
  createHash("sha256").update(JSON.stringify(schema)).digest("hex");

const uniqueFormSlug = (name: string) =>
  `${slugify(name)}-${crypto.randomUUID().slice(0, 8)}`;

const draftMutationSchema = z
  .object({
    expectedRevision: z.iso.datetime(),
    schema: formSchemaV1Schema,
  })
  .strict();

export const assertDraftRevision = (actual: Date, expected: string) => {
  if (actual.getTime() !== new Date(expected).getTime()) {
    throw new AppError(
      "CONFLICT",
      "This draft changed in another session. Reload before continuing.",
      409,
    );
  }
};

const nextDraftRevision = (current: Date): Date =>
  new Date(Math.max(Date.now(), current.getTime() + 1));

const listForms = async (workspaceSlug: string, archived: boolean) => {
  const workspace = await requireWorkspace(workspaceSlug);
  const lastSaves = db
    .select({
      formId: auditLogs.resourceId,
      savedAt: max(auditLogs.createdAt).as("saved_at"),
    })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.workspaceId, workspace.id),
        eq(auditLogs.resourceType, "form"),
        inArray(auditLogs.action, [
          "form.created",
          "form.draft_saved",
          "form.published",
          "form.version_restored",
        ]),
      ),
    )
    .groupBy(auditLogs.resourceId)
    .as("last_saves");
  const rows = await db
    .select({
      id: forms.id,
      name: forms.name,
      slug: forms.slug,
      status: forms.status,
      publishedVersionId: forms.publishedVersionId,
      updatedAt: forms.updatedAt,
      archivedAt: forms.archivedAt,
      lastSavedAt: lastSaves.savedAt,
    })
    .from(forms)
    .leftJoin(lastSaves, eq(lastSaves.formId, forms.id))
    .where(
      and(
        eq(forms.workspaceId, workspace.id),
        archived ? eq(forms.status, "archived") : ne(forms.status, "archived"),
      ),
    )
    .orderBy(desc(forms.updatedAt));
  return rows;
};

export const listActiveForms = (workspaceSlug: string) =>
  listForms(workspaceSlug, false);
export const listArchivedForms = (workspaceSlug: string) =>
  listForms(workspaceSlug, true);

export const publishSavedDraft = async (
  workspaceSlug: string,
  formId: string,
  expectedRevision: string,
) => {
  const form = await getForm(workspaceSlug, formId);
  return publishForm(workspaceSlug, formId, {
    expectedRevision,
    schema: form.draftSchema,
  });
};

// Every new form starts as an unpublished draft with its own identity, slug
// and the database defaults for operational settings.
export const createDraftForm = async (
  workspaceSlug: string,
  schema: FormSchemaV1,
  auditMetadata: Record<string, unknown> = {},
) => {
  const workspace = await requireWorkspace(workspaceSlug, "editor");

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(forms)
      .values({
        createdBy: workspace.user.id,
        draftSchema: schema,
        name: schema.title,
        slug: uniqueFormSlug(schema.title),
        workspaceId: workspace.id,
      })
      .returning();
    if (!created) throw new Error("Form creation did not return a row");

    await tx.insert(auditLogs).values({
      action: "form.created",
      actorId: workspace.user.id,
      metadata: { ...auditMetadata, name: created.name },
      resourceId: created.id,
      resourceType: "form",
      workspaceId: workspace.id,
    });
    return created;
  });
};

export const createForm = (workspaceSlug: string, name: string) =>
  createDraftForm(workspaceSlug, { ...defaultFormSchema(), title: name });

export const getFormForViewing = cache(
  async (workspaceSlug: string, formId: string) => {
    const validFormId = requireUuidParam(formId, "form ID");
    const workspace = await requireWorkspace(workspaceSlug);
    const [form] = await db
      .select()
      .from(forms)
      .where(
        and(eq(forms.id, validFormId), eq(forms.workspaceId, workspace.id)),
      )
      .limit(1);
    if (!form) throw notFoundError("Form not found");
    return { ...form, draftSchema: formSchemaV1Schema.parse(form.draftSchema) };
  },
);

export const getForm = cache(async (workspaceSlug: string, formId: string) => {
  const form = await getFormForViewing(workspaceSlug, formId);
  if (form.status === "archived") throw notFoundError("Form not found");
  return form;
});

export const saveDraft = async (
  workspaceSlug: string,
  formId: string,
  input: unknown,
) => {
  const validFormId = requireUuidParam(formId, "form ID");
  const workspace = await requireWorkspace(workspaceSlug, "editor");
  const { expectedRevision, schema } = draftMutationSchema.parse(input);

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: forms.id,
        status: forms.status,
        updatedAt: forms.updatedAt,
      })
      .from(forms)
      .where(
        and(eq(forms.id, validFormId), eq(forms.workspaceId, workspace.id)),
      )
      .limit(1)
      .for("update");
    if (!existing || existing.status === "archived") {
      throw notFoundError("Form not found");
    }
    assertDraftRevision(existing.updatedAt, expectedRevision);

    const [updated] = await tx
      .update(forms)
      .set({
        draftSchema: schema,
        name: schema.title,
        updatedAt: nextDraftRevision(existing.updatedAt),
      })
      .where(eq(forms.id, validFormId))
      .returning();
    if (!updated) throw new Error("Draft update did not return a row");

    await tx.insert(auditLogs).values({
      action: "form.draft_saved",
      actorId: workspace.user.id,
      metadata: { fieldCount: schema.fields.length },
      resourceId: validFormId,
      resourceType: "form",
      workspaceId: workspace.id,
    });
    return updated;
  });
};

export const publishForm = async (
  workspaceSlug: string,
  formId: string,
  input: unknown,
) => {
  const validFormId = requireUuidParam(formId, "form ID");
  const workspace = await requireWorkspace(workspaceSlug, "editor");
  const { expectedRevision, schema } = draftMutationSchema.parse(input);

  return db.transaction(async (tx) => {
    const [form] = await tx
      .select()
      .from(forms)
      .where(
        and(eq(forms.id, validFormId), eq(forms.workspaceId, workspace.id)),
      )
      .limit(1)
      .for("update");
    if (!form || form.status === "archived")
      throw notFoundError("Form not found");

    assertDraftRevision(form.updatedAt, expectedRevision);
    if (schema.fields.length === 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Add at least one field before publishing",
        422,
      );
    }
    const schemaHash = hashSchema(schema);
    const [currentVersion] = form.publishedVersionId
      ? await tx
          .select({ schemaHash: formVersions.schemaHash })
          .from(formVersions)
          .where(eq(formVersions.id, form.publishedVersionId))
          .limit(1)
      : [];
    // Older English versions were hashed before the language setting existed.
    const { language, ...legacySettings } = schema.settings;
    if (
      currentVersion?.schemaHash === schemaHash ||
      (currentVersion &&
        language === DEFAULT_FORM_LANGUAGE &&
        currentVersion.schemaHash ===
          hashSchema({ ...schema, settings: legacySettings }))
    ) {
      throw new AppError(
        "CONFLICT",
        "This draft is identical to a published version",
        409,
      );
    }

    const [latest] = await tx
      .select({ value: max(formVersions.versionNumber) })
      .from(formVersions)
      .where(eq(formVersions.formId, validFormId));
    const versionNumber = (latest?.value ?? 0) + 1;

    const [version] = await tx
      .insert(formVersions)
      .values({
        formId: validFormId,
        publishedBy: workspace.user.id,
        schema,
        schemaHash,
        versionNumber,
      })
      .returning();
    if (!version) throw new Error("Version creation did not return a row");

    const [updatedForm] = await tx
      .update(forms)
      .set({
        draftSchema: schema,
        name: schema.title,
        publishedVersionId: version.id,
        status: "published",
        updatedAt: nextDraftRevision(form.updatedAt),
      })
      .where(eq(forms.id, validFormId))
      .returning({ updatedAt: forms.updatedAt });
    if (!updatedForm) throw new Error("Published form update returned no row");

    await tx.insert(auditLogs).values({
      action: "form.published",
      actorId: workspace.user.id,
      metadata: { schemaHash, versionNumber },
      resourceId: validFormId,
      resourceType: "form",
      workspaceId: workspace.id,
    });
    return {
      ...version,
      draftRevision: updatedForm.updatedAt.toISOString(),
    };
  });
};

export const listFormVersions = async (
  workspaceSlug: string,
  formId: string,
  cursor?: number,
) => {
  const validFormId = requireUuidParam(formId, "form ID");
  await getFormForViewing(workspaceSlug, validFormId);
  const limit = 10;
  const rows = await db
    .select({
      id: formVersions.id,
      publishedAt: formVersions.publishedAt,
      schema: formVersions.schema,
      schemaHash: formVersions.schemaHash,
      versionNumber: formVersions.versionNumber,
    })
    .from(formVersions)
    .where(
      cursor === undefined
        ? eq(formVersions.formId, validFormId)
        : and(
            eq(formVersions.formId, validFormId),
            lt(formVersions.versionNumber, cursor),
          ),
    )
    .orderBy(desc(formVersions.versionNumber))
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  return {
    data,
    nextCursor: hasMore ? (data.at(-1)?.versionNumber ?? null) : null,
  };
};

export const restoreDraftFromVersion = async (
  workspaceSlug: string,
  formId: string,
  versionId: string,
  expectedRevision: string,
) => {
  const validFormId = requireUuidParam(formId, "form ID");
  const validVersionId = requireUuidParam(versionId, "version ID");
  const workspace = await requireWorkspace(workspaceSlug, "editor");

  return db.transaction(async (tx) => {
    const [form] = await tx
      .select({
        id: forms.id,
        status: forms.status,
        updatedAt: forms.updatedAt,
      })
      .from(forms)
      .where(
        and(eq(forms.id, validFormId), eq(forms.workspaceId, workspace.id)),
      )
      .limit(1)
      .for("update");
    if (!form || form.status === "archived") {
      throw notFoundError("Form not found");
    }
    assertDraftRevision(
      form.updatedAt,
      z.iso.datetime().parse(expectedRevision),
    );

    const [version] = await tx
      .select({
        id: formVersions.id,
        schema: formVersions.schema,
        versionNumber: formVersions.versionNumber,
      })
      .from(formVersions)
      .where(
        and(
          eq(formVersions.id, validVersionId),
          eq(formVersions.formId, validFormId),
        ),
      )
      .limit(1);
    if (!version) throw notFoundError("Form version not found");

    const schema = formSchemaV1Schema.parse(version.schema);
    const [updated] = await tx
      .update(forms)
      .set({
        draftSchema: schema,
        name: schema.title,
        updatedAt: nextDraftRevision(form.updatedAt),
      })
      .where(eq(forms.id, form.id))
      .returning({
        draftSchema: forms.draftSchema,
        updatedAt: forms.updatedAt,
      });
    if (!updated) throw new Error("Draft restore did not return a row");

    await tx.insert(auditLogs).values({
      action: "form.version_restored",
      actorId: workspace.user.id,
      metadata: { versionId: version.id, versionNumber: version.versionNumber },
      resourceId: validFormId,
      resourceType: "form",
      workspaceId: workspace.id,
    });

    return {
      draftRevision: updated.updatedAt.toISOString(),
      draftSchema: schema,
      versionNumber: version.versionNumber,
    };
  });
};

export const archiveForm = async (workspaceSlug: string, formId: string) => {
  const validFormId = requireUuidParam(formId, "form ID");
  const workspace = await requireWorkspace(workspaceSlug, "editor");
  return db.transaction(async (tx) => {
    const [archived] = await tx
      .update(forms)
      .set({
        archivedAt: new Date(),
        status: "archived",
        updatedAt: new Date(),
      })
      .where(
        and(eq(forms.id, validFormId), eq(forms.workspaceId, workspace.id)),
      )
      .returning({ id: forms.id });
    if (!archived) throw notFoundError("Form not found");
    await tx.insert(auditLogs).values({
      action: "form.archived",
      actorId: workspace.user.id,
      metadata: {},
      resourceId: validFormId,
      resourceType: "form",
      workspaceId: workspace.id,
    });
    return archived;
  });
};

export const restoreArchivedForm = async (
  workspaceSlug: string,
  formId: string,
) => {
  const validFormId = requireUuidParam(formId, "form ID");
  const workspace = await requireWorkspace(workspaceSlug, "editor");
  return db.transaction(async (tx) => {
    const [form] = await tx
      .select()
      .from(forms)
      .where(
        and(eq(forms.id, validFormId), eq(forms.workspaceId, workspace.id)),
      )
      .limit(1)
      .for("update");
    if (form?.status !== "archived")
      throw notFoundError("Archived form not found");
    const [restored] = await tx
      .update(forms)
      .set({
        archivedAt: null,
        status: form.publishedVersionId ? "published" : "draft",
        updatedAt: nextDraftRevision(form.updatedAt),
      })
      .where(eq(forms.id, validFormId))
      .returning({ id: forms.id, status: forms.status });
    await tx.insert(auditLogs).values({
      action: "form.unarchived",
      actorId: workspace.user.id,
      metadata: {},
      resourceId: validFormId,
      resourceType: "form",
      workspaceId: workspace.id,
    });
    return restored;
  });
};

export const permanentlyDeleteForm = async (
  workspaceSlug: string,
  formId: string,
  confirmation: string,
) => {
  const validFormId = requireUuidParam(formId, "form ID");
  const workspace = await requireWorkspace(workspaceSlug, "owner");
  return db.transaction(async (tx) => {
    const [form] = await tx
      .select()
      .from(forms)
      .where(
        and(eq(forms.id, validFormId), eq(forms.workspaceId, workspace.id)),
      )
      .limit(1)
      .for("update");
    if (!form) throw notFoundError("Form not found");
    if (form.status !== "archived")
      throw new AppError(
        "CONFLICT",
        "Archive the form before deleting it permanently",
        409,
      );
    if (confirmation !== form.name)
      throw new AppError(
        "VALIDATION_ERROR",
        "Enter the form name to confirm permanent deletion",
        422,
      );
    // Delivery creation locks submissions; sending locks endpoints. Do not wait
    // while holding either side of that graph, or a worker can deadlock deletion.
    try {
      await tx
        .select({ id: submissions.id })
        .from(submissions)
        .where(eq(submissions.formId, validFormId))
        .for("update", { noWait: true });
      await tx
        .select({ id: webhookEndpoints.id })
        .from(webhookEndpoints)
        .where(eq(webhookEndpoints.formId, validFormId))
        .for("update", { noWait: true });
    } catch (error) {
      const cause = error instanceof Error && error.cause ? error.cause : error;
      if (
        typeof cause === "object" &&
        cause !== null &&
        "code" in cause &&
        cause.code === "55P03"
      )
        throw new AppError(
          "CONFLICT",
          "Background processing is using this form. Wait for it to finish before deleting the form.",
          409,
        );
      throw error;
    }
    const submissionIds = tx
      .select({ id: submissions.id })
      .from(submissions)
      .where(eq(submissions.formId, validFormId));
    const deliveryIds = tx
      .select({ id: webhookDeliveries.id })
      .from(webhookDeliveries)
      .where(inArray(webhookDeliveries.submissionId, submissionIds));
    const [active] = await tx
      .select({ id: webhookDeliveries.id })
      .from(webhookDeliveries)
      .where(
        and(
          inArray(webhookDeliveries.submissionId, submissionIds),
          eq(webhookDeliveries.status, "processing"),
        ),
      )
      .limit(1);
    if (active)
      throw new AppError(
        "CONFLICT",
        "A webhook delivery is still processing. Wait for it to finish before deleting the form.",
        409,
      );
    await tx
      .delete(outboxEvents)
      .where(
        or(
          and(
            eq(outboxEvents.type, "submission.received"),
            inArray(outboxEvents.aggregateId, submissionIds),
          ),
          and(
            inArray(outboxEvents.type, [
              "delivery.requested",
              "delivery.retry_requested",
            ]),
            inArray(outboxEvents.aggregateId, deliveryIds),
          ),
        ),
      );
    await tx.delete(submissions).where(eq(submissions.formId, validFormId));
    // Break the published-version reference before cascading form versions.
    await tx
      .update(forms)
      .set({ publishedVersionId: null })
      .where(eq(forms.id, validFormId));
    await tx.delete(forms).where(eq(forms.id, validFormId));
    await tx.insert(auditLogs).values({
      action: "form.deleted",
      actorId: workspace.user.id,
      metadata: { name: form.name },
      resourceId: validFormId,
      resourceType: "form",
      workspaceId: workspace.id,
    });
    return { id: validFormId };
  });
};

const updateOptionSeats = async (
  tx: Pick<typeof db, "select">,
  form: typeof forms.$inferSelect,
  limits: FormPolicy["optionLimits"],
): Promise<OptionSeats | null | undefined> => {
  if (limits === undefined) return undefined;
  const previous = form.optionSeats;
  if (limits === null) {
    if (!previous || !form.acceptedCount) return null;
    return {
      fieldKey: previous.fieldKey,
      options: previous.options.map((option) => ({ ...option, limit: null })),
    };
  }
  if (form.acceptedCount && previous?.fieldKey !== limits.fieldKey)
    throw new AppError("CONFLICT", optionHistoryError, 409);

  const [version] = form.publishedVersionId
    ? await tx
        .select({ schema: formVersions.schema })
        .from(formVersions)
        .where(
          and(
            eq(formVersions.formId, form.id),
            eq(formVersions.id, form.publishedVersionId),
          ),
        )
    : [];
  const field = version?.schema.fields.find(
    ({ key }) => key === limits.fieldKey,
  );
  const values = new Set(limits.options.map(({ value }) => value));
  if (
    field?.type !== "select" ||
    values.size !== limits.options.length ||
    values.size !== field.options.length ||
    field.options.some(({ value }) => !values.has(value))
  )
    throw new AppError("VALIDATION_ERROR", invalidOptionsError, 422);

  // Keep quotas for older versions, even when a value leaves the latest schema.
  const saved = new Map(
    previous?.fieldKey === field.key
      ? previous.options.map((option) => [option.value, option])
      : [],
  );
  for (const option of limits.options) {
    saved.set(option.value, {
      ...option,
      acceptedCount: saved.get(option.value)?.acceptedCount ?? 0,
      occupiedCount: saved.get(option.value)?.occupiedCount ?? 0,
    });
  }
  return { fieldKey: field.key, options: [...saved.values()] };
};

// Operational settings never rewrite an immutable published schema or a draft revision.
export const updateFormPolicy = async (
  workspaceSlug: string,
  formId: string,
  input: unknown,
) => {
  const workspace = await requireWorkspace(workspaceSlug, "editor");
  const id = requireUuidParam(formId, "form ID");
  const { expectedRevision, policy } = formPolicyMutationSchema.parse(input);
  return db.transaction(async (tx) => {
    const [form] = await tx
      .select()
      .from(forms)
      .where(and(eq(forms.id, id), eq(forms.workspaceId, workspace.id)))
      .for("update");
    if (!form || form.status === "archived")
      throw notFoundError("Form not found");
    if (form.policyUpdatedAt.getTime() !== new Date(expectedRevision).getTime())
      throw new AppError(
        "CONFLICT",
        "These settings changed in another session. Reload before saving.",
        409,
      );
    const opensAt =
      policy.opensAt === undefined
        ? (form.opensAt?.toISOString() ?? null)
        : policy.opensAt;
    if (!isValidIntakeWindow({ opensAt, closesAt: policy.closesAt })) {
      throw new AppError("VALIDATION_ERROR", invalidIntakeWindow, 422, {
        "policy.opensAt": [invalidIntakeWindow],
      });
    }
    const { optionLimits, ...general } = policy;
    const optionSeats = await updateOptionSeats(tx, form, optionLimits);
    const [updated] = await tx
      .update(forms)
      .set({
        ...general,
        optionSeats,
        opensAt: opensAt ? new Date(opensAt) : null,
        closesAt: policy.closesAt ? new Date(policy.closesAt) : null,
        policyUpdatedAt: nextDraftRevision(form.policyUpdatedAt),
      })
      .where(eq(forms.id, id))
      .returning();
    await tx.insert(auditLogs).values({
      action: "form.policy_updated",
      actorId: workspace.user.id,
      workspaceId: workspace.id,
      resourceType: "form",
      resourceId: id,
      metadata: {
        collectMetadata: policy.collectMetadata,
        paused: policy.paused,
        opensAt: updated?.opensAt?.toISOString() ?? null,
        closesAt: policy.closesAt,
        maxAccepted: policy.maxAccepted,
        optionFieldKey: updated?.optionSeats?.fieldKey ?? null,
      },
    });
    return updated;
  });
};
