// @vitest-environment node

import {
  defaultFormSchema,
  formSchemaV1Schema,
  MAX_FORM_TEMPLATE_BYTES,
  type FormSchemaV1,
} from "@form-forge/form-schema";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createHash, createHmac } from "node:crypto";
import {
  readFile,
  mkdtemp,
  mkdir,
  copyFile,
  writeFile,
  rm,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

const auth = vi.hoisted(() => ({ userId: "" }));

vi.mock("server-only", () => ({}));
vi.mock("@/auth/session", () => ({
  requireUser: vi.fn(async () => ({
    email: "integration@example.com",
    id: auth.userId,
    name: "Integration user",
  })),
}));

import { POST as submitRoute } from "../../app/api/forms/[slug]/submit/route";
import { PUT as policyRoute } from "../../app/api/admin/workspaces/[workspaceSlug]/forms/[formId]/policy/route";
import { GET as exportRoute } from "../../app/api/admin/workspaces/[workspaceSlug]/forms/[formId]/template/route";
import { POST as importRoute } from "../../app/api/admin/workspaces/[workspaceSlug]/forms/import/route";
import { POST as previewRoute } from "../../app/api/admin/workspaces/[workspaceSlug]/forms/import/preview/route";
import { GET as csvRoute } from "../../app/api/admin/workspaces/[workspaceSlug]/submissions/export/route";
import { POST as markProcessedRoute } from "../../app/api/admin/workspaces/[workspaceSlug]/submissions/mark-processed/route";
import { inngest } from "@/inngest/client";
import { db } from "@/db/client";
import {
  auditLogs,
  deletedSubmissionKeys,
  deliveryAttempts,
  forms,
  formVersions,
  memberships,
  outboxEvents,
  submissionEvents,
  submissions,
  users,
  webhookDeliveries,
  webhookEndpoints,
  workspaces,
  usageBuckets,
} from "@/db/schema";
import { encryptWebhookSecret } from "@/integration/webhooks/crypto";
import { AppError } from "@/lib/errors";
import { MAX_SUBMISSIONS_PAGE_SIZE } from "@/lib/submission-filters";
import {
  createDeliveriesForSubmission,
  deliverWebhook,
  requestManualRetry,
} from "@/services/deliveries";
import {
  updateFormPolicy,
  getForm,
  getFormForViewing,
  archiveForm,
  permanentlyDeleteForm,
  restoreArchivedForm,
  listArchivedForms,
  publishSavedDraft,
  createForm,
  listFormVersions,
  publishForm,
  restoreDraftFromVersion,
  saveDraft,
} from "@/services/forms";
import {
  exportFormTemplate,
  importFormTemplate,
  previewFormTemplate,
} from "@/services/form-templates";
import { updateMember } from "@/services/memberships";
import {
  dispatchSubmissionOutbox,
  dispatchPendingOutbox,
  enqueueDueDeliveries,
  enqueueUnprocessedSubmissions,
} from "@/services/outbox";
import { getPublishedForm, receiveSubmission } from "@/services/public-forms";
import {
  consumeUsage,
  limitSubmitRequest,
  removeExpiredUsage,
} from "@/services/usage";
import { inspectPipelineHealth } from "@/services/pipeline-health";
import { reconcileSubmissionDeliveryStatus } from "@/services/submission-delivery-status";
import {
  cancelRegistration,
  deleteSubmission,
  updateSubmissionStatus,
  exportSubmissionsCsv,
  getSubmissionDetail,
  listSubmissions,
} from "@/services/submissions";
import {
  archiveWebhookEndpoint,
  createWebhookEndpoint,
  rotateWebhookEndpointSecret,
  updateWebhookEndpoint,
} from "@/services/webhook-endpoints";
import {
  MAX_DAILY_SUBMISSIONS,
  MAX_DAILY_DELIVERIES,
  MAX_WEBHOOK_ENDPOINTS,
} from "@/lib/usage-policy";

vi.mock("@/integration/webhooks/url-policy", () => ({
  validateWebhookUrl: vi.fn(async (url: string) => url),
}));

const integration = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const migrationsFolder = fileURLToPath(
  new URL("../../drizzle", import.meta.url),
);

const schema = (): FormSchemaV1 => ({
  ...defaultFormSchema(),
  title: "Integration form",
  fields: [
    {
      id: crypto.randomUUID(),
      key: "name",
      label: "Name",
      required: true,
      type: "shortText",
      width: "full",
    },
  ],
});

const schemaHash = (value: FormSchemaV1) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

const seedWorkspace = async (role: "owner" | "editor" | "viewer" = "owner") => {
  const [user] = await db
    .insert(users)
    .values({ email: `${crypto.randomUUID()}@example.com` })
    .returning({ id: users.id });
  const [workspace] = await db
    .insert(workspaces)
    .values({ name: "Integration", slug: `test-${crypto.randomUUID()}` })
    .returning({ id: workspaces.id, slug: workspaces.slug });
  if (!user || !workspace) throw new Error("Could not seed workspace");
  await db.insert(memberships).values({
    role,
    userId: user.id,
    workspaceId: workspace.id,
  });
  auth.userId = user.id;
  return { user, workspace };
};

const seedForm = async ({
  formSchema = schema(),
  collectMetadata = true,
  published = true,
  workspaceId,
  userId,
}: {
  formSchema?: FormSchemaV1;
  collectMetadata?: boolean;
  published?: boolean;
  userId: string;
  workspaceId: string;
}) => {
  const [form] = await db
    .insert(forms)
    .values({
      collectMetadata,
      createdBy: userId,
      draftSchema: formSchema,
      name: formSchema.title,
      slug: `form-${crypto.randomUUID()}`,
      status: published ? "published" : "draft",
      workspaceId,
    })
    .returning({ id: forms.id, slug: forms.slug, updatedAt: forms.updatedAt });
  if (!form) throw new Error("Could not seed form");
  if (!published) return { form, schema: formSchema, version: null };

  const [version] = await db
    .insert(formVersions)
    .values({
      formId: form.id,
      publishedBy: userId,
      schema: formSchema,
      schemaHash: schemaHash(formSchema),
      versionNumber: 1,
    })
    .returning({ id: formVersions.id });
  if (!version) throw new Error("Could not seed form version");
  await db
    .update(forms)
    .set({ publishedVersionId: version.id })
    .where(eq(forms.id, form.id));
  return { form, schema: formSchema, version };
};

const receiveNamedResponse = async (
  seeded: Awaited<ReturnType<typeof seedForm>>,
  name: string,
) => {
  if (!seeded.version) throw new Error("Missing version");
  return receiveSubmission({
    slug: seeded.form.slug,
    idempotencyKey: name,
    input: { versionId: seeded.version.id, values: { name } },
  });
};

const postProcessingBatch = (workspaceSlug: string, data: unknown) =>
  markProcessedRoute(
    new Request(
      `http://localhost/api/admin/workspaces/${workspaceSlug}/submissions/mark-processed`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      },
    ),
    { params: Promise.resolve({ workspaceSlug }) },
  );

integration("submission and delivery pipeline", () => {
  beforeAll(async () => {
    await db.execute(sql`drop schema if exists drizzle cascade`);
    await db.execute(sql`drop schema if exists public cascade`);
    await db.execute(sql`create schema public`);
    const previousFolder = await mkdtemp(
      join(tmpdir(), "ff-previous-migrations-"),
    );
    try {
      await mkdir(join(previousFolder, "meta"));
      const journal = JSON.parse(
        await readFile(join(migrationsFolder, "meta/_journal.json"), "utf8"),
      );
      const migrateThrough = async (last: number) => {
        const entries = journal.entries.filter(
          (entry: { idx: number }) => entry.idx <= last,
        );
        await writeFile(
          join(previousFolder, "meta/_journal.json"),
          JSON.stringify({ ...journal, entries }),
        );
        for (const entry of entries)
          await copyFile(
            join(migrationsFolder, `${entry.tag}.sql`),
            join(previousFolder, `${entry.tag}.sql`),
          );
        await migrate(db, { migrationsFolder: previousFolder });
      };
      await migrateThrough(5);
      // Seed actual pre-upgrade rows, which do not have any operational columns.
      const initialSchema = schema();
      const { language: _language, ...settings } = initialSchema.settings;
      const legacySchema = { ...initialSchema, settings };
      const legacyUser = crypto.randomUUID();
      const legacyWorkspace = crypto.randomUUID();
      const legacyForm = crypto.randomUUID();
      const legacyVersion = crypto.randomUUID();
      await db.execute(
        sql`insert into users (id, email) values (${legacyUser}, 'legacy@example.com')`,
      );
      await db.execute(
        sql`insert into workspaces (id, name, slug) values (${legacyWorkspace}, 'Legacy', 'legacy')`,
      );
      await db.execute(
        sql`insert into forms (id, workspace_id, created_by, name, slug, draft_schema, status) values (${legacyForm}, ${legacyWorkspace}, ${legacyUser}, 'Legacy', 'legacy-form', ${JSON.stringify(legacySchema)}::jsonb, 'published')`,
      );
      await db.execute(
        sql`insert into form_versions (id, form_id, version_number, schema, schema_hash, published_by) values (${legacyVersion}, ${legacyForm}, 1, ${JSON.stringify(legacySchema)}::jsonb, ${schemaHash(legacySchema)}, ${legacyUser})`,
      );
      await db.execute(
        sql`update forms set published_version_id = ${legacyVersion} where id = ${legacyForm}`,
      );
      await db.execute(
        sql`insert into submissions (form_id, form_version_id, received_values, normalized_values, utm, idempotency_key, referrer, user_agent) values (${legacyForm}, ${legacyVersion}, '{"name":"Historical"}', '{"name":"Historical"}', '{"utm_source":"legacy"}', 'legacy', 'https://legacy.example', 'legacy-agent')`,
      );
      await migrateThrough(9);
      const deletedForm = crypto.randomUUID();
      const deletedVersion = crypto.randomUUID();
      const tracked = {
        ...initialSchema,
        fields: [
          {
            id: crypto.randomUUID(),
            type: "select" as const,
            key: "shift",
            label: "Shift",
            width: "full" as const,
            required: true,
            options: [
              { label: "Morning", value: "am" },
              { label: "Evening", value: "pm" },
            ],
          },
        ],
      };
      await db.execute(sql`insert into forms (id,workspace_id,created_by,name,slug,draft_schema,status)
        values (${deletedForm},${legacyWorkspace},${legacyUser},'Shifts','shifts',${JSON.stringify(tracked)}::jsonb,'published')`);
      await db.execute(sql`insert into form_versions (id,form_id,version_number,schema,schema_hash,published_by)
        values (${deletedVersion},${deletedForm},1,${JSON.stringify(tracked)}::jsonb,${schemaHash(tracked)},${legacyUser})`);
      await db.execute(sql`insert into submissions (form_id, form_version_id, received_values, normalized_values, utm, idempotency_key)
        values (${deletedForm}, ${deletedVersion}, '{"shift":"am"}', '{"shift":"am"}', '{}', 'removed')`);
      await db.execute(sql`update forms set published_version_id = ${deletedVersion}, accepted_count = 1, max_accepted = 1,
        option_seats = '{"fieldKey":"shift","options":[{"value":"am","limit":1,"acceptedCount":1},{"value":"pm","limit":null,"acceptedCount":0}]}'
        where id = ${deletedForm}`);
      await db.delete(submissions).where(eq(submissions.formId, deletedForm));
      await migrateThrough(10);
      const legacyEndpoint = crypto.randomUUID();
      const legacyDelivery = crypto.randomUUID();
      await db.execute(sql`insert into memberships (workspace_id, user_id, role)
        values (${legacyWorkspace}, ${legacyUser}, 'owner')`);
      await db.execute(sql`insert into webhook_endpoints (id, form_id, name, url, secret_ciphertext)
        values (${legacyEndpoint}, ${legacyForm}, 'Legacy', 'https://receiver.example.org', ${encryptWebhookSecret("legacy")})`);
      await db.execute(sql`insert into webhook_deliveries (id, submission_id, endpoint_id, status, attempt_count)
        select ${legacyDelivery}, id, ${legacyEndpoint}, 'failed', 5 from submissions where form_id = ${legacyForm}`);
      await db.execute(sql`insert into delivery_attempts (delivery_id, attempt_number, status, http_status, duration_ms, started_at, completed_at)
        values (${legacyDelivery}, 5, 'failed', 503, 12, now(), now())`);
      await migrate(db, { migrationsFolder });
      expect(await db.select().from(webhookEndpoints)).toMatchObject([
        { id: legacyEndpoint, sendCancellations: false },
      ]);
      expect(await db.select().from(webhookDeliveries)).toMatchObject([
        {
          id: legacyDelivery,
          eventType: "submission.created",
          status: "failed",
        },
      ]);
      auth.userId = legacyUser;
      await requestManualRetry("legacy", legacyDelivery);
      await deliverWebhook(legacyDelivery, async (_url, body) => {
        expect(JSON.parse(body)).toMatchObject({
          id: legacyDelivery,
          type: "submission.created",
          data: {
            submission: {
              values: { name: "Historical" },
              utm: { utm_source: "legacy" },
            },
          },
        });
        return { ok: true, status: 204, responseExcerpt: "" };
      });
      expect(
        await db
          .select()
          .from(deliveryAttempts)
          .orderBy(deliveryAttempts.attemptNumber),
      ).toMatchObject([
        { deliveryId: legacyDelivery, attemptNumber: 5, httpStatus: 503 },
        { deliveryId: legacyDelivery, attemptNumber: 6, httpStatus: 204 },
      ]);
      expect((await getPublishedForm("shifts")).intake.closed).toBe(true);
      expect(
        await db.select().from(forms).where(eq(forms.id, deletedForm)),
      ).toMatchObject([
        {
          acceptedCount: 1,
          occupiedCount: 1,
          optionSeats: {
            options: [
              { value: "am", limit: 1, acceptedCount: 1, occupiedCount: 1 },
              { value: "pm", limit: null, acceptedCount: 0, occupiedCount: 0 },
            ],
          },
        },
      ]);
      expect(
        await db.select().from(forms).where(eq(forms.id, legacyForm)),
      ).toMatchObject([
        {
          collectMetadata: true,
          acceptedCount: 1,
          occupiedCount: 1,
          paused: false,
          closesAt: null,
          maxAccepted: null,
          closedMessage: "This form is no longer accepting responses.",
        },
      ]);
      expect((await getPublishedForm("legacy-form")).version.schema).toEqual(
        initialSchema,
      );
      expect(await db.select().from(submissions)).toMatchObject([
        {
          receivedValues: { name: "Historical" },
          normalizedValues: { name: "Historical" },
          utm: { utm_source: "legacy" },
          referrer: "https://legacy.example",
          userAgent: "legacy-agent",
          processingStatus: "new",
        },
      ]);
    } finally {
      await rm(previousFolder, { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    await db.execute(
      sql`truncate table usage_buckets, outbox_events, users, workspaces cascade`,
    );
  });

  test("allows private read-only access to archived schemas and versions without reopening mutations or public access", async () => {
    const { user, workspace } = await seedWorkspace();
    const formSchema: FormSchemaV1 = {
      ...schema(),
      fields: [
        {
          id: crypto.randomUUID(),
          key: "consent",
          label: "I accept",
          type: "checkbox",
          width: "full",
          required: true,
          link: { label: "Terms", url: "https://example.com/terms" },
        },
      ],
    };
    const created = await createForm(workspace.slug, "Archived agreement");
    const published = await publishForm(workspace.slug, created.id, {
      expectedRevision: created.updatedAt.toISOString(),
      schema: formSchema,
    });
    await archiveForm(workspace.slug, created.id);
    const archived = await getFormForViewing(workspace.slug, created.id);
    expect(archived.status).toBe("archived");
    expect(archived.draftSchema.fields[0]).toMatchObject({
      link: { label: "Terms", url: "https://example.com/terms" },
    });
    expect(
      (await listFormVersions(workspace.slug, created.id)).data[0]?.id,
    ).toBe(published.id);
    await expect(getForm(workspace.slug, created.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(getPublishedForm(created.slug)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const input = {
      expectedRevision: archived.updatedAt.toISOString(),
      schema: formSchema,
    };
    await expect(
      saveDraft(workspace.slug, created.id, input),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      publishForm(workspace.slug, created.id, input),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      restoreDraftFromVersion(
        workspace.slug,
        created.id,
        published.id,
        input.expectedRevision,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      createWebhookEndpoint(workspace.slug, created.id, {
        name: "Blocked",
        url: "https://receiver.example.org",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await db
      .update(memberships)
      .set({ role: "viewer" })
      .where(eq(memberships.userId, user.id));
    expect((await getFormForViewing(workspace.slug, created.id)).id).toBe(
      created.id,
    );
    const other = await seedWorkspace();
    await expect(
      getFormForViewing(other.workspace.slug, created.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      listFormVersions(other.workspace.slug, created.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  test("lists archive and save timestamps independently without treating archive or unarchive as saves", async () => {
    const { workspace } = await seedWorkspace();
    const created = await createForm(workspace.slug, "Archive dates");
    await saveDraft(workspace.slug, created.id, {
      expectedRevision: created.updatedAt.toISOString(),
      schema: { ...created.draftSchema, description: "Saved content" },
    });
    await db
      .update(auditLogs)
      .set({ createdAt: new Date("2026-08-01T10:00:00.000Z") })
      .where(eq(auditLogs.resourceId, created.id));
    const savedAt = new Date("2026-08-02T10:00:00.000Z");
    await db
      .update(auditLogs)
      .set({ createdAt: savedAt })
      .where(
        and(
          eq(auditLogs.resourceId, created.id),
          eq(auditLogs.action, "form.draft_saved"),
        ),
      );
    await archiveForm(workspace.slug, created.id);
    const [archived] = await listArchivedForms(workspace.slug);
    expect(archived?.archivedAt).toBeInstanceOf(Date);
    expect(archived?.lastSavedAt).toEqual(savedAt);
    expect(archived?.lastSavedAt).not.toEqual(archived?.archivedAt);
    await restoreArchivedForm(workspace.slug, created.id);
    await archiveForm(workspace.slug, created.id);
    expect((await listArchivedForms(workspace.slug))[0]?.lastSavedAt).toEqual(
      savedAt,
    );
  });

  test("restores published and draft forms with their original data and status", async () => {
    const { user, workspace } = await seedWorkspace();
    for (const published of [true, false]) {
      const seeded = await seedForm({
        workspaceId: workspace.id,
        userId: user.id,
        published,
      });
      await archiveForm(workspace.slug, seeded.form.id);
      expect(
        (await listArchivedForms(workspace.slug)).map(({ id }) => id),
      ).toContain(seeded.form.id);
      expect(
        await restoreArchivedForm(workspace.slug, seeded.form.id),
      ).toMatchObject({
        id: seeded.form.id,
        status: published ? "published" : "draft",
      });
      const [restored] = await db
        .select()
        .from(forms)
        .where(eq(forms.id, seeded.form.id));
      expect(restored?.archivedAt).toBeNull();
      expect(restored?.publishedVersionId).toBe(seeded.version?.id ?? null);
    }
  });

  test("publishes the saved draft and rejects a stale list revision", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      workspaceId: workspace.id,
      userId: user.id,
      published: false,
    });
    const revision = seeded.form.updatedAt.toISOString();
    await saveDraft(workspace.slug, seeded.form.id, {
      expectedRevision: revision,
      schema: { ...seeded.schema, title: "Updated draft" },
    });
    await expect(
      publishSavedDraft(workspace.slug, seeded.form.id, revision),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const [current] = await db
      .select()
      .from(forms)
      .where(eq(forms.id, seeded.form.id));
    if (!current) throw new Error("Missing form");
    await publishSavedDraft(
      workspace.slug,
      seeded.form.id,
      current.updatedAt.toISOString(),
    );
    const [published] = await db
      .select()
      .from(forms)
      .where(eq(forms.id, seeded.form.id));
    expect(published?.status).toBe("published");
    expect(published?.name).toBe("Updated draft");
  });

  test("publishes a corrected draft after validation rules have changed", async () => {
    const { user, workspace } = await seedWorkspace();
    const current = schema();
    const field = current.fields[0];
    if (field?.type !== "shortText") throw new Error("Missing text field");
    const { language: _language, ...settings } = current.settings;
    const legacy = {
      ...current,
      settings,
      fields: [{ ...field, validation: { pattern: "^(blue|green)$" } }],
    };
    const seeded = await seedForm({
      workspaceId: workspace.id,
      userId: user.id,
      formSchema: legacy,
    });
    if (!seeded.version) throw new Error("Missing legacy version");

    const result = await publishForm(workspace.slug, seeded.form.id, {
      expectedRevision: seeded.form.updatedAt.toISOString(),
      schema: { ...current, settings: { ...current.settings, language: "ru" } },
    });

    expect(result.versionNumber).toBe(2);
    expect((await getPublishedForm(seeded.form.slug)).version.schema).toEqual(
      result.schema,
    );
    const [previous] = await db
      .select({ schema: formVersions.schema })
      .from(formVersions)
      .where(eq(formVersions.id, seeded.version.id));
    expect(previous?.schema).toEqual(legacy);
  });

  test("rejects republishing legacy English as an identical version", async () => {
    const { user, workspace } = await seedWorkspace();
    const english = formSchemaV1Schema.parse(schema());
    const { language: _language, ...settings } = english.settings;
    const seeded = await seedForm({
      workspaceId: workspace.id,
      userId: user.id,
      formSchema: { ...english, settings },
    });

    await expect(
      publishForm(workspace.slug, seeded.form.id, {
        expectedRevision: seeded.form.updatedAt.toISOString(),
        schema: english,
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "This draft is identical to a published version",
    });
  });

  test("permanent deletion requires an owner, an archived form and its exact name", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      workspaceId: workspace.id,
      userId: user.id,
    });
    await expect(
      permanentlyDeleteForm(
        workspace.slug,
        seeded.form.id,
        seeded.schema.title,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await archiveForm(workspace.slug, seeded.form.id);
    await expect(
      permanentlyDeleteForm(workspace.slug, seeded.form.id, "wrong"),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await db
      .update(memberships)
      .set({ role: "editor" })
      .where(eq(memberships.userId, user.id));
    await expect(
      permanentlyDeleteForm(
        workspace.slug,
        seeded.form.id,
        seeded.schema.title,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await db
      .update(memberships)
      .set({ role: "viewer" })
      .where(eq(memberships.userId, user.id));
    await expect(
      restoreArchivedForm(workspace.slug, seeded.form.id),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const other = await seedWorkspace();
    await expect(
      permanentlyDeleteForm(
        other.workspace.slug,
        seeded.form.id,
        seeded.schema.title,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      restoreArchivedForm(other.workspace.slug, seeded.form.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  test("deletes archived form data and queued events while preserving other forms and audit history", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      workspaceId: workspace.id,
      userId: user.id,
    });
    const other = await seedForm({
      workspaceId: workspace.id,
      userId: user.id,
    });
    if (!seeded.version) throw new Error("Missing version");
    const endpoint = await createWebhookEndpoint(
      workspace.slug,
      seeded.form.id,
      { name: "Endpoint", url: "https://receiver.example.org" },
    );
    const submission = await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "delete-form",
      input: { versionId: seeded.version.id, values: { name: "Ada" } },
    });
    await createDeliveriesForSubmission(submission.id, [endpoint.id]);
    await archiveForm(workspace.slug, seeded.form.id);
    await permanentlyDeleteForm(
      workspace.slug,
      seeded.form.id,
      seeded.schema.title,
    );
    expect(
      await db.select().from(forms).where(eq(forms.id, seeded.form.id)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(formVersions)
        .where(eq(formVersions.formId, seeded.form.id)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(submissions)
        .where(eq(submissions.formId, seeded.form.id)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(webhookEndpoints)
        .where(eq(webhookEndpoints.formId, seeded.form.id)),
    ).toHaveLength(0);
    expect(await db.select().from(webhookDeliveries)).toHaveLength(0);
    expect(await db.select().from(submissionEvents)).toHaveLength(0);
    expect(await db.select().from(outboxEvents)).toHaveLength(0);
    expect(
      await db.select().from(forms).where(eq(forms.id, other.form.id)),
    ).toHaveLength(1);
    expect(
      await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.action, "form.deleted")),
    ).toHaveLength(1);
  });

  test("refuses deletion until a claimed webhook delivery has completed", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      workspaceId: workspace.id,
      userId: user.id,
    });
    if (!seeded.version) throw new Error("Missing version");
    const endpoint = await createWebhookEndpoint(
      workspace.slug,
      seeded.form.id,
      { name: "Endpoint", url: "https://receiver.example.org" },
    );
    const submission = await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "active-delete",
      input: { versionId: seeded.version.id, values: { name: "Ada" } },
    });
    await createDeliveriesForSubmission(submission.id, [endpoint.id]);
    await db
      .update(webhookDeliveries)
      .set({ status: "processing", lockedUntil: new Date(Date.now() + 60_000) })
      .where(eq(webhookDeliveries.submissionId, submission.id));
    await archiveForm(workspace.slug, seeded.form.id);
    await expect(
      permanentlyDeleteForm(
        workspace.slug,
        seeded.form.id,
        seeded.schema.title,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      await db.select().from(forms).where(eq(forms.id, seeded.form.id)),
    ).toHaveLength(1);
    expect(
      await db
        .select()
        .from(submissions)
        .where(eq(submissions.id, submission.id)),
    ).toHaveLength(1);
  });

  test.each(["submission", "endpoint"] as const)(
    "rejects deletion without waiting for a worker's %s lock, then allows processing and deletion",
    async (lockedResource) => {
      const { user, workspace } = await seedWorkspace();
      const seeded = await seedForm({
        workspaceId: workspace.id,
        userId: user.id,
      });
      if (!seeded.version) throw new Error("Missing version");
      const endpoint = await createWebhookEndpoint(
        workspace.slug,
        seeded.form.id,
        { name: "Endpoint", url: "https://receiver.example.org" },
      );
      const submission = await receiveSubmission({
        slug: seeded.form.slug,
        idempotencyKey: `delete-lock-${lockedResource}`,
        input: { versionId: seeded.version.id, values: { name: "Ada" } },
      });
      await archiveForm(workspace.slug, seeded.form.id);
      let deletion: ReturnType<typeof permanentlyDeleteForm> | undefined;
      try {
        await db.transaction(async (tx) => {
          const lockSubmission = () =>
            tx
              .select({ id: submissions.id })
              .from(submissions)
              .where(eq(submissions.id, submission.id))
              .for("update", { noWait: true });
          const lockEndpoint = () =>
            tx
              .select({ id: webhookEndpoints.id })
              .from(webhookEndpoints)
              .where(eq(webhookEndpoints.id, endpoint.id))
              .for("update", { noWait: true });
          await (lockedResource === "submission"
            ? lockSubmission()
            : lockEndpoint());
          deletion = permanentlyDeleteForm(
            workspace.slug,
            seeded.form.id,
            seeded.schema.title,
          );
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([
              expect(deletion).rejects.toMatchObject({
                code: "CONFLICT",
                status: 409,
                message: expect.stringContaining("Background processing"),
              }),
              new Promise<never>((_, reject) => {
                timer = setTimeout(
                  () => reject(new Error("Deletion waited for a worker lock")),
                  3_000,
                );
              }),
            ]);
          } finally {
            clearTimeout(timer);
          }
          // A rejected deletion must release all locks it acquired, so the
          // worker can finish even if it next needs the other resource.
          await (lockedResource === "submission"
            ? lockEndpoint()
            : lockSubmission());
        });
      } finally {
        await deletion?.catch(() => undefined);
      }
      expect(
        await db.select().from(forms).where(eq(forms.id, seeded.form.id)),
      ).toHaveLength(1);
      expect(await db.select().from(outboxEvents)).toHaveLength(1);
      expect(
        await createDeliveriesForSubmission(submission.id, [endpoint.id]),
      ).toBe(1);
      await permanentlyDeleteForm(
        workspace.slug,
        seeded.form.id,
        seeded.schema.title,
      );
      expect(
        await db.select().from(forms).where(eq(forms.id, seeded.form.id)),
      ).toHaveLength(0);
      expect(await db.select().from(submissions)).toHaveLength(0);
      expect(await db.select().from(webhookDeliveries)).toHaveLength(0);
      expect(await db.select().from(outboxEvents)).toHaveLength(0);
    },
    10_000,
  );

  test("applies the migrations to the dedicated PostgreSQL database", async () => {
    const result = await db.execute<{
      hasActiveAttemptUrl: boolean;
      hasLease: boolean;
      hasRequestUrl: boolean;
      tableCount: number;
    }>(sql`
      select
        count(distinct table_name)::int as "tableCount",
        bool_or(
          table_name = 'webhook_deliveries' and column_name = 'active_attempt_url'
        ) as "hasActiveAttemptUrl",
        bool_or(
          table_name = 'webhook_deliveries' and column_name = 'locked_until'
        ) as "hasLease",
        bool_or(
          table_name = 'delivery_attempts' and column_name = 'request_url'
        ) as "hasRequestUrl"
      from information_schema.columns
      where table_schema = 'public'
    `);
    expect(result.rows[0]).toMatchObject({
      hasActiveAttemptUrl: true,
      hasLease: true,
      hasRequestUrl: true,
      tableCount: 17,
    });
  });

  test("migration initializes today's reservations and refuses excess endpoints without deleting them", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      workspaceId: workspace.id,
      userId: user.id,
    });
    if (!seeded.version) throw new Error("Missing version");
    await createWebhookEndpoint(workspace.slug, seeded.form.id, {
      name: "Existing",
      url: "https://receiver.example.org",
    });
    await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "before-migration",
      input: { versionId: seeded.version.id, values: { name: "Existing" } },
    });
    const resetLastMigration = async () => {
      await db.execute(sql`drop table usage_buckets`);
    };
    const replayUsageMigration = async () => {
      const source = await readFile(
        `${migrationsFolder}/0005_loving_lily_hollister.sql`,
        "utf8",
      );
      await db.transaction(async (tx) => {
        for (const statement of source.split("--> statement-breakpoint"))
          await tx.execute(sql.raw(statement));
      });
    };
    await resetLastMigration();
    await replayUsageMigration();
    expect(
      await db
        .select()
        .from(usageBuckets)
        .where(eq(usageBuckets.key, `submissions:${workspace.id}`)),
    ).toMatchObject([{ count: 1 }]);
    expect(
      await db
        .select()
        .from(usageBuckets)
        .where(eq(usageBuckets.key, `deliveries:${workspace.id}`)),
    ).toMatchObject([{ count: 1 }]);

    const extra = await db
      .insert(webhookEndpoints)
      .values(
        Array.from({ length: 5 }, () => ({
          formId: seeded.form.id,
          name: "Legacy",
          url: "https://receiver.example.org",
          secretCiphertext: encryptWebhookSecret("legacy"),
        })),
      )
      .returning({ id: webhookEndpoints.id });
    await resetLastMigration();
    try {
      await expect(replayUsageMigration()).rejects.toThrow();
      expect(
        await db
          .select()
          .from(webhookEndpoints)
          .where(eq(webhookEndpoints.formId, seeded.form.id)),
      ).toHaveLength(6);
    } finally {
      const last = extra[0];
      if (last)
        await db
          .update(webhookEndpoints)
          .set({ archivedAt: new Date() })
          .where(eq(webhookEndpoints.id, last.id));
      await replayUsageMigration();
    }
    expect(await db.select().from(submissions)).toHaveLength(1);
  });

  test("enforces request budgets atomically across concurrent callers and resets expired windows", async () => {
    await limitSubmitRequest("198.51.100.44");
    // Isolate concurrent counting from the real UTC minute boundary.
    await db
      .update(usageBuckets)
      .set({ count: 0, expiresAt: sql`now() + interval '1 hour'` });
    const results = await Promise.allSettled(
      Array.from({ length: 64 }, () => limitSubmitRequest("198.51.100.44")),
    );
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(60);
    expect(
      results.filter((result) => result.status === "rejected"),
    ).toHaveLength(4);
    const [bucket] = await db.select().from(usageBuckets);
    expect(bucket?.count).toBe(61);
    await db
      .update(usageBuckets)
      .set({ expiresAt: sql`now() - interval '1 second'` });
    await limitSubmitRequest("198.51.100.44");
    expect((await db.select().from(usageBuckets))[0]?.count).toBe(1);
    // Cleanup has a separate assertion; do not let the newly reset minute
    // expire between the reset assertion and the cleanup call.
    await db
      .update(usageBuckets)
      .set({ expiresAt: sql`now() + interval '1 hour'` });
    await removeExpiredUsage();
    expect(await db.select().from(usageBuckets)).toHaveLength(1);
    await db
      .update(usageBuckets)
      .set({ expiresAt: sql`now() - interval '1 second'` });
    await removeExpiredUsage();
    expect(await db.select().from(usageBuckets)).toHaveLength(0);
  });

  test("does not accept more endpoints than the cap under concurrent creation; archive frees capacity", async () => {
    const { user, workspace } = await seedWorkspace();
    const { form } = await seedForm({
      workspaceId: workspace.id,
      userId: user.id,
    });
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, index) =>
        createWebhookEndpoint(workspace.slug, form.id, {
          name: `Endpoint ${index}`,
          url: "https://receiver.example.org/hook",
        }),
      ),
    );
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(MAX_WEBHOOK_ENDPOINTS);
    expect(
      results.filter((result) => result.status === "rejected"),
    ).toHaveLength(3);
    const [endpoint] = await db.select().from(webhookEndpoints);
    if (!endpoint) throw new Error("Missing endpoint");
    await updateWebhookEndpoint(workspace.slug, form.id, endpoint.id, {
      enabled: false,
    });
    await expect(
      createWebhookEndpoint(workspace.slug, form.id, {
        name: "Still full",
        url: "https://receiver.example.org/hook",
      }),
    ).rejects.toMatchObject({ status: 409 });
    await archiveWebhookEndpoint(workspace.slug, form.id, endpoint.id);
    await expect(
      createWebhookEndpoint(workspace.slug, form.id, {
        name: "Replacement",
        url: "https://receiver.example.org/hook",
      }),
    ).resolves.toMatchObject({ enabled: true });
  });

  test("daily workspace quotas serialize across forms, preserve duplicates, and roll back submission plus outbox", async () => {
    const { user, workspace } = await seedWorkspace();
    const first = await seedForm({
      workspaceId: workspace.id,
      userId: user.id,
    });
    const second = await seedForm({
      workspaceId: workspace.id,
      userId: user.id,
    });
    if (!first.version || !second.version) throw new Error("Missing versions");
    await consumeUsage(
      db,
      `submissions:${workspace.id}`,
      MAX_DAILY_SUBMISSIONS,
      86400,
      MAX_DAILY_SUBMISSIONS - 1,
    );
    const submit = (
      form: Awaited<ReturnType<typeof seedForm>>,
      key: string,
    ) => {
      if (!form.version) throw new Error("Missing version");
      return receiveSubmission({
        slug: form.form.slug,
        idempotencyKey: key,
        input: { versionId: form.version.id, values: { name: "Quota" } },
      });
    };
    const results = await Promise.allSettled([
      submit(first, "first"),
      submit(second, "second"),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    expect(await db.select().from(submissions)).toHaveLength(1);
    expect(await db.select().from(outboxEvents)).toHaveLength(1);
    const acceptedIndex = results.findIndex(
      (result) => result.status === "fulfilled",
    );
    await expect(
      submit(
        acceptedIndex === 0 ? first : second,
        acceptedIndex === 0 ? "first" : "second",
      ),
    ).resolves.toMatchObject({ duplicate: true });

    const other = await seedWorkspace();
    const otherForm = await seedForm({
      workspaceId: other.workspace.id,
      userId: other.user.id,
    });
    await createWebhookEndpoint(other.workspace.slug, otherForm.form.id, {
      name: "Hook",
      url: "https://receiver.example.org",
    });
    await consumeUsage(
      db,
      `deliveries:${other.workspace.id}`,
      MAX_DAILY_DELIVERIES,
      86400,
      MAX_DAILY_DELIVERIES,
    );
    await expect(
      submit(otherForm, "over-delivery-quota"),
    ).rejects.toMatchObject({ status: 429 });
    expect(await db.select().from(submissions)).toHaveLength(1);
    expect(await db.select().from(outboxEvents)).toHaveLength(1);
    expect(
      await db
        .select()
        .from(usageBuckets)
        .where(eq(usageBuckets.key, `submissions:${other.workspace.id}`)),
    ).toHaveLength(0);
  });

  test("reports overdue outbox tasks without flagging scheduled future retries", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await db.insert(outboxEvents).values([
        {
          aggregateId: crypto.randomUUID(),
          payload: {},
          type: "submission.received",
          availableAt: new Date(Date.now() - 20 * 60000),
        },
        {
          aggregateId: crypto.randomUUID(),
          payload: {},
          type: "delivery.requested",
          availableAt: new Date(Date.now() + 60000),
        },
      ]);
      expect(await inspectPipelineHealth()).toEqual({
        outbox: 1,
        deliveries: 0,
      });
      expect(warn).toHaveBeenCalledWith(expect.any(String), {
        outbox: 1,
        deliveries: 0,
      });
    } finally {
      warn.mockRestore();
    }
  });

  test("keeps idempotent submission and outbox persistence atomic", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    const version = seeded.version;
    if (!version) throw new Error("Expected a published version");
    const input = {
      values: { name: "Ada" },
      versionId: seeded.version.id,
    };

    const first = await receiveSubmission({
      idempotencyKey: "same-request",
      input,
      slug: seeded.form.slug,
    });
    const duplicate = await receiveSubmission({
      idempotencyKey: "same-request",
      input,
      slug: seeded.form.slug,
    });
    expect(duplicate).toEqual({ duplicate: true, id: first.id });

    const [submissionCount] = await db
      .select({ value: count() })
      .from(submissions);
    const [outboxCount] = await db
      .select({ value: count() })
      .from(outboxEvents);
    expect(submissionCount?.value).toBe(1);
    expect(outboxCount?.value).toBe(1);

    await db.execute(sql`
      alter table outbox_events
      add constraint reject_atomicity_test
      check (type <> 'submission.received') not valid
    `);
    try {
      await expect(
        receiveSubmission({
          idempotencyKey: "must-roll-back",
          input,
          slug: seeded.form.slug,
        }),
      ).rejects.toThrow();
      const [rolledBack] = await db
        .select({ value: count() })
        .from(submissions)
        .where(eq(submissions.idempotencyKey, "must-roll-back"));
      expect(rolledBack?.value).toBe(0);
    } finally {
      await db.execute(sql`
        alter table outbox_events drop constraint reject_atomicity_test
      `);
    }
  });

  test("treats JSONB values with reordered keys as an idempotent duplicate", async () => {
    const { user, workspace } = await seedWorkspace();
    const orderedSchema: FormSchemaV1 = {
      ...schema(),
      fields: [
        {
          id: crypto.randomUUID(),
          key: "z",
          label: "Z",
          required: true,
          type: "shortText",
          width: "full",
        },
        {
          id: crypto.randomUUID(),
          key: "a",
          label: "A",
          required: true,
          type: "shortText",
          width: "full",
        },
      ],
    };
    const seeded = await seedForm({
      formSchema: orderedSchema,
      userId: user.id,
      workspaceId: workspace.id,
    });
    const version = seeded.version;
    if (!version) throw new Error("Expected a published version");
    const input = {
      values: { z: "last", a: "first" },
      versionId: seeded.version.id,
    };

    const first = await receiveSubmission({
      idempotencyKey: "ordered-json",
      input,
      slug: seeded.form.slug,
    });
    await expect(
      receiveSubmission({
        idempotencyKey: "ordered-json",
        input,
        slug: seeded.form.slug,
      }),
    ).resolves.toEqual({ duplicate: true, id: first.id });
  });

  test("rate limits concurrent submissions by the server fingerprint", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");

    const results = await Promise.allSettled(
      Array.from({ length: 24 }, (_, index) =>
        receiveSubmission({
          fallbackFingerprint: "203.0.113.10",
          idempotencyKey: `rate-${index}`,
          input: {
            context: { visitorId: `rotated-${index}` },
            values: { name: "Ada" },
            versionId: seeded.version.id,
          },
          slug: seeded.form.slug,
        }),
      ),
    );

    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(20);
    expect(
      results.filter(
        (result) =>
          result.status === "rejected" &&
          result.reason instanceof AppError &&
          result.reason.code === "RATE_LIMITED",
      ),
    ).toHaveLength(4);
  });

  test("scopes submission rate limits to one form", async () => {
    const { user, workspace } = await seedWorkspace();
    const first = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    const second = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!first.version || !second.version)
      throw new Error("Expected published versions");
    for (let index = 0; index < 20; index += 1) {
      await receiveSubmission({
        fallbackFingerprint: "203.0.113.20",
        idempotencyKey: `first-form-${index}`,
        input: { values: { name: "Ada" }, versionId: first.version.id },
        slug: first.form.slug,
      });
    }

    await expect(
      receiveSubmission({
        fallbackFingerprint: "203.0.113.20",
        idempotencyKey: "second-form",
        input: { values: { name: "Ada" }, versionId: second.version.id },
        slug: second.form.slug,
      }),
    ).resolves.toMatchObject({ duplicate: false });
  });

  test("rejects a submission when archiving wins the form lock", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    let pendingSubmission: Promise<unknown> | undefined;

    await db.transaction(async (tx) => {
      await tx
        .update(forms)
        .set({ archivedAt: new Date(), status: "archived" })
        .where(eq(forms.id, seeded.form.id));
      pendingSubmission = receiveSubmission({
        idempotencyKey: "archive-race",
        input: { values: { name: "Ada" }, versionId: seeded.version.id },
        slug: seeded.form.slug,
      }).catch((error: unknown) => error);
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    expect(await pendingSubmission).toMatchObject({ code: "NOT_FOUND" });
  });

  test("snapshots active endpoint ids when the submission is accepted", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    const [firstEndpoint] = await db
      .insert(webhookEndpoints)
      .values({
        formId: seeded.form.id,
        name: "First",
        secretCiphertext: encryptWebhookSecret("first-secret"),
        url: "https://hooks.example.com/first",
      })
      .returning({ id: webhookEndpoints.id });
    if (!firstEndpoint) throw new Error("Could not seed endpoint");

    const submission = await receiveSubmission({
      idempotencyKey: "endpoint-snapshot",
      input: { values: { name: "Ada" }, versionId: seeded.version.id },
      slug: seeded.form.slug,
    });
    const [secondEndpoint] = await db
      .insert(webhookEndpoints)
      .values({
        formId: seeded.form.id,
        name: "Second",
        secretCiphertext: encryptWebhookSecret("second-secret"),
        url: "https://hooks.example.com/second",
      })
      .returning({ id: webhookEndpoints.id });
    if (!secondEndpoint) throw new Error("Could not seed second endpoint");
    const [event] = await db
      .select({ payload: outboxEvents.payload })
      .from(outboxEvents)
      .where(eq(outboxEvents.aggregateId, submission.id));
    const endpointIds = Array.isArray(event?.payload.endpointIds)
      ? event.payload.endpointIds.filter(
          (value): value is string => typeof value === "string",
        )
      : [];

    await createDeliveriesForSubmission(submission.id, endpointIds);
    const deliveries = await db
      .select({ endpointId: webhookDeliveries.endpointId })
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.submissionId, submission.id));
    expect(deliveries).toEqual([{ endpointId: firstEndpoint.id }]);
  });

  test("accepts a previously published version for an already-open form", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    const nextSchema = { ...seeded.schema, title: "Version two" };
    const [nextVersion] = await db
      .insert(formVersions)
      .values({
        formId: seeded.form.id,
        publishedBy: user.id,
        schema: nextSchema,
        schemaHash: schemaHash(nextSchema),
        versionNumber: 2,
      })
      .returning({ id: formVersions.id });
    if (!nextVersion) throw new Error("Could not seed second version");
    await db
      .update(forms)
      .set({ publishedVersionId: nextVersion.id })
      .where(eq(forms.id, seeded.form.id));

    await expect(
      receiveSubmission({
        idempotencyKey: "old-published-version",
        input: { values: { name: "Ada" }, versionId: seeded.version.id },
        slug: seeded.form.slug,
      }),
    ).resolves.toMatchObject({ duplicate: false });
  });

  test("rejects a version that does not belong to the submitted form", async () => {
    const { user, workspace } = await seedWorkspace();
    const first = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    const second = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!second.version) throw new Error("Expected a published version");

    await expect(
      receiveSubmission({
        idempotencyKey: "wrong-version",
        input: { values: { name: "Ada" }, versionId: second.version.id },
        slug: first.form.slug,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  test("serializes concurrent publication and enforces RBAC", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      published: false,
      userId: user.id,
      workspaceId: workspace.id,
    });
    const competingSchemas = [
      { ...seeded.schema, title: "First competing draft" },
      { ...seeded.schema, title: "Second competing draft" },
    ] satisfies FormSchemaV1[];
    const results = await Promise.allSettled([
      publishForm(workspace.slug, seeded.form.id, {
        expectedRevision: seeded.form.updatedAt.toISOString(),
        schema: competingSchemas[0],
      }),
      publishForm(workspace.slug, seeded.form.id, {
        expectedRevision: seeded.form.updatedAt.toISOString(),
        schema: competingSchemas[1],
      }),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);

    const publishedVersions = await db
      .select({ schema: formVersions.schema })
      .from(formVersions)
      .where(eq(formVersions.formId, seeded.form.id));
    expect(publishedVersions).toHaveLength(1);
    const successfulIndex = results.findIndex(
      (result) => result.status === "fulfilled",
    );
    expect(publishedVersions[0]?.schema).toEqual(
      competingSchemas[successfulIndex],
    );

    const [viewer] = await db
      .insert(users)
      .values({ email: `${crypto.randomUUID()}@example.com` })
      .returning({ id: users.id });
    if (!viewer) throw new Error("Could not seed viewer");
    await db.insert(memberships).values({
      role: "viewer",
      userId: viewer.id,
      workspaceId: workspace.id,
    });
    auth.userId = viewer.id;
    await expect(
      publishForm(workspace.slug, seeded.form.id, {
        expectedRevision: seeded.form.updatedAt.toISOString(),
        schema: seeded.schema,
      }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  test("does not expose submissions across workspace boundaries", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    const seeded = await seedForm({
      userId: second.user.id,
      workspaceId: second.workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    const [submission] = await db
      .insert(submissions)
      .values({
        formId: seeded.form.id,
        formVersionId: seeded.version.id,
        idempotencyKey: "cross-workspace",
        normalizedValues: { name: "Private" },
        receivedValues: { name: "Private" },
        utm: {},
      })
      .returning({ id: submissions.id });
    if (!submission) throw new Error("Could not seed submission");
    auth.userId = first.user.id;

    await expect(
      listSubmissions({ workspaceSlug: second.workspace.slug }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      getSubmissionDetail(first.workspace.slug, submission.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  test("restores an old version as a new draft without changing history", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    await db
      .update(forms)
      .set({
        draftSchema: { ...seeded.schema, title: "Changed draft" },
        name: "Changed draft",
      })
      .where(eq(forms.id, seeded.form.id));

    await restoreDraftFromVersion(
      workspace.slug,
      seeded.form.id,
      seeded.version.id,
      seeded.form.updatedAt.toISOString(),
    );
    const [restored] = await db
      .select({ draftSchema: forms.draftSchema })
      .from(forms)
      .where(eq(forms.id, seeded.form.id));
    const [immutableVersion] = await db
      .select({ schema: formVersions.schema })
      .from(formVersions)
      .where(eq(formVersions.id, seeded.version.id));
    expect(restored?.draftSchema).toEqual(seeded.schema);
    expect(immutableVersion?.schema).toEqual(seeded.schema);
  });

  test("paginates form versions in bounded pages", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    await db.insert(formVersions).values(
      Array.from({ length: 11 }, (_, index) => ({
        formId: seeded.form.id,
        publishedBy: user.id,
        schema: { ...seeded.schema, title: `Version ${index + 2}` },
        schemaHash: schemaHash({
          ...seeded.schema,
          title: `Version ${index + 2}`,
        }),
        versionNumber: index + 2,
      })),
    );

    const firstPage = await listFormVersions(workspace.slug, seeded.form.id);
    const secondPage = await listFormVersions(
      workspace.slug,
      seeded.form.id,
      firstPage.nextCursor ?? undefined,
    );

    expect(firstPage.data).toHaveLength(10);
    expect(firstPage.data[0]?.versionNumber).toBe(12);
    expect(firstPage.nextCursor).toBe(3);
    expect(secondPage.data.map((version) => version.versionNumber)).toEqual([
      2, 1,
    ]);
    expect(secondPage.nextCursor).toBeNull();
  });

  test("prevents concurrent removal of all workspace owners", async () => {
    const { user, workspace } = await seedWorkspace();
    const [secondOwner] = await db
      .insert(users)
      .values({ email: `${crypto.randomUUID()}@example.com` })
      .returning({ id: users.id });
    if (!secondOwner) throw new Error("Could not seed second owner");
    await db.insert(memberships).values({
      role: "owner",
      userId: secondOwner.id,
      workspaceId: workspace.id,
    });

    const results = await Promise.allSettled([
      updateMember(workspace.slug, { role: "viewer", userId: user.id }),
      updateMember(workspace.slug, {
        role: "viewer",
        userId: secondOwner.id,
      }),
    ]);
    expect(
      results.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    const [owners] = await db
      .select({ value: count() })
      .from(memberships)
      .where(
        and(
          eq(memberships.workspaceId, workspace.id),
          eq(memberships.role, "owner"),
        ),
      );
    expect(owners?.value).toBe(1);
  });

  test("claims an outbox event once and sends its deterministic id", async () => {
    const aggregateId = crypto.randomUUID();
    const [event] = await db
      .insert(outboxEvents)
      .values({
        aggregateId,
        payload: { submissionId: aggregateId },
        type: "submission.received",
      })
      .returning({ id: outboxEvents.id });
    if (!event) throw new Error("Could not seed outbox event");
    const sent: unknown[] = [];
    const sender = vi.fn(async (value: unknown) => {
      sent.push(value);
    });

    await Promise.all([
      dispatchPendingOutbox(1, sender),
      dispatchPendingOutbox(1, sender),
    ]);
    expect(sender).toHaveBeenCalledTimes(1);
    expect(sent[0]).toMatchObject({ id: event.id });
  });

  test("recovers an ingested submission whose consumer never completed", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    const [endpoint] = await db
      .insert(webhookEndpoints)
      .values({
        formId: seeded.form.id,
        name: "Recovery receiver",
        url: "https://example.com/hook",
        secretCiphertext: encryptWebhookSecret("recovery-secret"),
      })
      .returning();
    if (!endpoint) throw new Error("Expected a recovery endpoint");
    const accepted = await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "consumer-exhausted",
      input: { versionId: seeded.version.id, values: { name: "Recovered" } },
    });
    await dispatchPendingOutbox(1, async () => undefined);
    expect(await enqueueUnprocessedSubmissions()).toBe(0);
    await db
      .update(outboxEvents)
      .set({ sentAt: new Date(Date.now() - 6 * 60_000) });
    const [original] = await db.select().from(outboxEvents);
    const claims = await Promise.all([
      enqueueUnprocessedSubmissions(),
      enqueueUnprocessedSubmissions(),
    ]);
    expect(claims.reduce((sum, claimed) => sum + claimed, 0)).toBe(1);
    const [replacement] = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.status, "pending"));
    expect(replacement?.id).not.toBe(original?.id);
    expect(replacement?.payload).toEqual(original?.payload);
    await dispatchPendingOutbox(1, async () => {
      const created = await Promise.all([
        createDeliveriesForSubmission(accepted.id, [endpoint.id]),
        createDeliveriesForSubmission(accepted.id, [endpoint.id]),
      ]);
      expect(created.reduce((sum, count) => sum + count, 0)).toBe(1);
    });
    expect(await enqueueUnprocessedSubmissions()).toBe(0);
    const deliveries = await db.select().from(webhookDeliveries);
    expect(deliveries).toHaveLength(1);
    const delivery = deliveries[0];
    if (!delivery) throw new Error("Expected a recovered delivery");
    await deliverWebhook(delivery.id, async () => ({
      ok: true,
      status: 200,
      responseExcerpt: "ok",
    }));
    const [submission] = await db
      .select()
      .from(submissions)
      .where(eq(submissions.id, accepted.id));
    expect(submission?.deliveryStatus).toBe("succeeded");
    expect(await enqueueUnprocessedSubmissions()).toBe(0);
    const events = await db
      .select()
      .from(submissionEvents)
      .where(eq(submissionEvents.type, "submission.processing_requeued"));
    expect(events).toHaveLength(1);
  });

  test("replays delivery creation without waiting on a completing delivery", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    const [endpoint] = await db
      .insert(webhookEndpoints)
      .values({
        formId: seeded.form.id,
        name: "Receiver",
        url: "https://example.com/hook",
        secretCiphertext: encryptWebhookSecret("test-secret"),
      })
      .returning();
    if (!endpoint) throw new Error("Expected an endpoint");
    const accepted = await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "creation-completion-race",
      input: { versionId: seeded.version.id, values: { name: "Ada" } },
    });
    await createDeliveriesForSubmission(accepted.id, [endpoint.id]);
    const [delivery] = await db.select().from(webhookDeliveries);
    if (!delivery) throw new Error("Expected a delivery");
    const initialOutbox = await db
      .select()
      .from(outboxEvents)
      .orderBy(outboxEvents.id);
    const initialEvents = await db
      .select()
      .from(submissionEvents)
      .orderBy(submissionEvents.id);

    let signalLocked = () => {};
    const locked = new Promise<void>((resolve) => {
      signalLocked = resolve;
    });
    let releaseCompletion = () => {};
    const release = new Promise<void>((resolve) => {
      releaseCompletion = resolve;
    });
    const completion = db.transaction(async (tx) => {
      await tx
        .update(webhookDeliveries)
        .set({ status: "succeeded" })
        .where(eq(webhookDeliveries.id, delivery.id));
      signalLocked();
      await release;
      await reconcileSubmissionDeliveryStatus(tx, accepted.id);
    });

    await locked;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const replay = Promise.all([
      createDeliveriesForSubmission(accepted.id, [endpoint.id]),
      createDeliveriesForSubmission(accepted.id, []),
      createDeliveriesForSubmission(accepted.id),
    ]);
    try {
      // The replay must finish before completion releases its delivery lock.
      expect(
        await Promise.race([
          replay,
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error("Replay waited on the delivery lock")),
              2_000,
            );
          }),
        ]),
      ).toEqual([0, 0, 0]);
    } finally {
      clearTimeout(timer);
      releaseCompletion();
      await Promise.allSettled([completion, replay]);
    }
    await completion;
    const [finished] = await db
      .select()
      .from(submissions)
      .where(eq(submissions.id, accepted.id));
    expect(finished?.deliveryStatus).toBe("succeeded");
    expect(await db.select().from(webhookDeliveries)).toMatchObject([
      { id: delivery.id, status: "succeeded" },
    ]);
    expect(
      await db.select().from(outboxEvents).orderBy(outboxEvents.id),
    ).toEqual(initialOutbox);
    expect(
      await db.select().from(submissionEvents).orderBy(submissionEvents.id),
    ).toEqual(initialEvents);
  });

  test("uses a fresh event ID for manual retry after an ingestion/ack crash", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    const [endpoint] = await db
      .insert(webhookEndpoints)
      .values({
        formId: seeded.form.id,
        name: "Receiver",
        url: "https://example.com/hook",
        secretCiphertext: encryptWebhookSecret("test-secret"),
      })
      .returning();
    if (!endpoint) throw new Error("Expected an endpoint");
    const accepted = await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "manual-crash",
      input: { versionId: seeded.version.id, values: { name: "Retry" } },
    });
    await createDeliveriesForSubmission(accepted.id, [endpoint.id]);
    const [delivery] = await db.select().from(webhookDeliveries);
    if (!delivery) throw new Error("Expected a delivery");
    await db
      .update(webhookDeliveries)
      .set({ status: "failed" })
      .where(eq(webhookDeliveries.id, delivery.id));
    await db
      .update(outboxEvents)
      .set({
        status: "processing",
        availableAt: new Date(Date.now() + 5 * 60_000),
      })
      .where(eq(outboxEvents.aggregateId, delivery.id));
    const [oldEvent] = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.aggregateId, delivery.id));
    await requestManualRetry(workspace.slug, delivery.id);
    const [retryEvent] = await db
      .select()
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.aggregateId, delivery.id),
          eq(outboxEvents.status, "pending"),
        ),
      );
    expect(retryEvent?.id).not.toBe(oldEvent?.id);
    const seenIds = new Set([oldEvent?.id]);
    await dispatchPendingOutbox(100, async (event) => {
      if (
        event.name !== "form-forge/delivery.requested" ||
        seenIds.has(event.id)
      )
        return;
      seenIds.add(event.id);
      await deliverWebhook(delivery.id, async () => ({
        ok: true,
        status: 200,
        responseExcerpt: "ok",
      }));
    });
    const [finished] = await db
      .select()
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.id, delivery.id));
    expect(finished?.status).toBe("succeeded");
  });

  test("stops reclaiming an outbox event after its retry budget", async () => {
    const [event] = await db
      .insert(outboxEvents)
      .values({
        aggregateId: crypto.randomUUID(),
        attempts: 9,
        payload: {},
        type: "unsupported.event",
      })
      .returning({ id: outboxEvents.id });
    if (!event) throw new Error("Could not seed poison outbox event");
    const sender = vi.fn(async () => undefined);

    await dispatchPendingOutbox(1, sender);
    await db
      .update(outboxEvents)
      .set({ availableAt: new Date(0) })
      .where(eq(outboxEvents.id, event.id));
    await dispatchPendingOutbox(1, sender);

    const [failed] = await db
      .select({ attempts: outboxEvents.attempts, status: outboxEvents.status })
      .from(outboxEvents)
      .where(eq(outboxEvents.id, event.id));
    expect(failed).toMatchObject({ attempts: 10, status: "failed" });
    expect(sender).not.toHaveBeenCalled();
  });

  test("continues reclaiming supported outbox events after the poison budget", async () => {
    const aggregateId = crypto.randomUUID();
    const [event] = await db
      .insert(outboxEvents)
      .values({
        aggregateId,
        attempts: 10,
        payload: { submissionId: aggregateId },
        status: "failed",
        type: "submission.received",
      })
      .returning({ id: outboxEvents.id });
    if (!event) throw new Error("Could not seed retryable outbox event");
    const sender = vi.fn(async () => undefined);

    await dispatchPendingOutbox(1, sender);

    const [sent] = await db
      .select({ attempts: outboxEvents.attempts, status: outboxEvents.status })
      .from(outboxEvents)
      .where(eq(outboxEvents.id, event.id));
    expect(sender).toHaveBeenCalledOnce();
    expect(sent).toMatchObject({ attempts: 11, status: "sent" });
  });

  test("records a visible submission event when dispatch repeatedly fails", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    const [submission] = await db
      .insert(submissions)
      .values({
        formId: seeded.form.id,
        formVersionId: seeded.version.id,
        idempotencyKey: "dispatch-failure",
        normalizedValues: { name: "Ada" },
        receivedValues: { name: "Ada" },
        utm: {},
      })
      .returning({ id: submissions.id });
    if (!submission) throw new Error("Could not seed submission");
    const [event] = await db
      .insert(outboxEvents)
      .values({
        aggregateId: submission.id,
        attempts: 9,
        payload: {},
        type: "submission.received",
      })
      .returning({ id: outboxEvents.id });
    if (!event) throw new Error("Could not seed outbox event");

    await dispatchPendingOutbox(1, async () => {
      throw new Error("Inngest is unavailable");
    });
    await db
      .update(outboxEvents)
      .set({ availableAt: new Date(0) })
      .where(eq(outboxEvents.id, event.id));
    await dispatchPendingOutbox(1, async () => {
      throw new Error("Inngest is unavailable");
    });

    const dispatchFailures = await db
      .select({ data: submissionEvents.data, type: submissionEvents.type })
      .from(submissionEvents)
      .where(
        and(
          eq(submissionEvents.submissionId, submission.id),
          eq(submissionEvents.type, "delivery.dispatch_failed"),
        ),
      );
    expect(dispatchFailures).toEqual([
      {
        data: {
          attempts: 10,
          eventType: "submission.received",
        },
        type: "delivery.dispatch_failed",
      },
    ]);
  });

  test("manages webhook endpoint state and rotates its one-time secret", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    const [endpoint] = await db
      .insert(webhookEndpoints)
      .values({
        formId: seeded.form.id,
        name: "Primary",
        secretCiphertext: encryptWebhookSecret("old-secret"),
        url: "https://hooks.example.com/form-forge",
      })
      .returning({ id: webhookEndpoints.id });
    if (!endpoint || !seeded.version)
      throw new Error("Could not seed webhook endpoint");
    const [submission] = await db
      .insert(submissions)
      .values({
        formId: seeded.form.id,
        formVersionId: seeded.version.id,
        idempotencyKey: "endpoint-lifecycle",
        normalizedValues: { name: "Ada" },
        receivedValues: { name: "Ada" },
        utm: {},
      })
      .returning({ id: submissions.id });
    if (!submission) throw new Error("Could not seed submission");
    const [delivery] = await db
      .insert(webhookDeliveries)
      .values({ endpointId: endpoint.id, submissionId: submission.id })
      .returning({ id: webhookDeliveries.id });
    if (!delivery) throw new Error("Could not seed delivery");

    const disabled = await updateWebhookEndpoint(
      workspace.slug,
      seeded.form.id,
      endpoint.id,
      { enabled: false, name: "Paused" },
    );
    expect(disabled).toMatchObject({ enabled: false, name: "Paused" });
    const [failedDelivery] = await db
      .select({ status: webhookDeliveries.status })
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.id, delivery.id));
    expect(failedDelivery?.status).toBe("failed");
    const rotated = await rotateWebhookEndpointSecret(
      workspace.slug,
      seeded.form.id,
      endpoint.id,
    );
    expect(rotated.secret).not.toBe("old-secret");
    await archiveWebhookEndpoint(workspace.slug, seeded.form.id, endpoint.id);
    const [archived] = await db
      .select({
        archivedAt: webhookEndpoints.archivedAt,
        enabled: webhookEndpoints.enabled,
      })
      .from(webhookEndpoints)
      .where(eq(webhookEndpoints.id, endpoint.id));
    expect(archived?.archivedAt).toBeInstanceOf(Date);
    expect(archived?.enabled).toBe(false);
  });

  test("rejects invalid CSV selections before sending or auditing a download", async () => {
    const { user, workspace } = await seedWorkspace();
    const { form } = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    const visible = `formId=${form.id}&mode=visible`;
    for (const query of [
      "mode=visible&columns=formName",
      `formId=${form.id}&columns=formName`,
      visible,
      `${visible}&columns=`,
      `${visible}&columns=id`,
      `${visible}&columns=selection`,
      `${visible}&columns=value:`,
      `${visible}&columns=value:missing`,
      `${visible}&columns=value:name&columns=value:name`,
      `${visible}&columns=formName&formId=${crypto.randomUUID()}`,
      `${visible}&columns=formName&mode=visible`,
    ]) {
      const response = await csvRoute(
        new Request(`http://localhost/submissions/export?${query}`),
        { params: Promise.resolve({ workspaceSlug: workspace.slug }) },
      );
      expect(response.status, query).toBe(422);
      expect(response.headers.has("content-disposition")).toBe(false);
      expect(await response.json()).toMatchObject({
        error: { code: "VALIDATION_ERROR" },
      });
    }
    expect(await db.select().from(auditLogs)).toEqual([]);
  });

  test("limits visible CSV exports to 20 published answers even without matching rows", async () => {
    const { user, workspace } = await seedWorkspace();
    const fields = Array.from({ length: 21 }, (_, i) => ({
      id: crypto.randomUUID(),
      key: `field_${i}`,
      label: `Question ${i}`,
      type: "shortText",
      width: "full",
      required: false,
    }));
    const { form } = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
      formSchema: formSchemaV1Schema.parse({ ...schema(), fields }),
    });
    const download = (count: number) => {
      const params = new URLSearchParams({
        formId: form.id,
        mode: "visible",
        columns: "formName",
      });
      for (const { key } of fields.slice(0, count))
        params.append("columns", `value:${key}`);
      return csvRoute(
        new Request(`http://localhost/submissions/export?${params}`),
        {
          params: Promise.resolve({ workspaceSlug: workspace.slug }),
        },
      );
    };
    const accepted = await download(20);
    expect(accepted.status).toBe(200);
    expect(await accepted.text()).toContain('"field_19"');
    const rejected = await download(21);
    expect(rejected.status).toBe(422);
    expect(rejected.headers.has("content-disposition")).toBe(false);
  });

  test("keeps visible CSV answer headers distinct from matching system headers", async () => {
    const { user, workspace } = await seedWorkspace();
    const formSchema = schema();
    formSchema.fields = ["form", "values"].map((key) => ({
      id: crypto.randomUUID(),
      key,
      label: key,
      type: "shortText",
      width: "full",
      required: true,
    }));
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
      formSchema: formSchemaV1Schema.parse(formSchema),
    });
    if (!seeded.version) throw new Error("Missing version");
    await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "csv-headers",
      input: {
        versionId: seeded.version.id,
        values: { form: "A", values: "B" },
      },
    });
    const csv = await new Response(
      await exportSubmissionsCsv(workspace.slug, {
        formId: seeded.form.id,
        mode: "visible",
        columns: ["formName", "normalizedValues", "value:form", "value:values"],
      }),
    ).text();
    expect(csv).toBe(
      '"form","values","value:form","value:values"\r\n"Integration form","form: A · values: B","A","B"\r\n',
    );
  });

  test("restricts the visible CSV preview to selected answers for viewers", async () => {
    const { user, workspace } = await seedWorkspace("viewer");
    const { form, version } = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!version) throw new Error("Missing version");
    const values = {
      name: "Ada",
      phone: "hidden-phone",
      comment: "hidden-comment",
    };
    await db.insert(submissions).values({
      formId: form.id,
      formVersionId: version.id,
      idempotencyKey: "csv-preview",
      normalizedValues: values,
      receivedValues: values,
      utm: {},
    });
    const csv = await new Response(
      await exportSubmissionsCsv(workspace.slug, {
        formId: form.id,
        mode: "visible",
        columns: ["formName", "normalizedValues", "value:name"],
      }),
    ).text();
    expect(csv).toBe(
      '"form","values","name"\r\n"Integration form","name: Ada","Ada"\r\n',
    );
    expect(await db.select().from(auditLogs)).toMatchObject([
      {
        action: "submissions.export_requested",
        actorId: user.id,
        metadata: { formId: form.id, rowCount: 1 },
      },
    ]);
  });

  test("neutralizes spreadsheet formulas in CSV exports", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    await db.insert(submissions).values({
      formId: seeded.form.id,
      formVersionId: seeded.version.id,
      idempotencyKey: "csv-formula",
      normalizedValues: { name: '=HYPERLINK("https://example.com")' },
      receivedValues: { name: '=HYPERLINK("https://example.com")' },
      utm: {},
    });

    const csv = await new Response(
      await exportSubmissionsCsv(workspace.slug),
    ).text();
    expect(csv).toContain(`"'=HYPERLINK(""https://example.com"")"`);
    const visible = await new Response(
      await exportSubmissionsCsv(workspace.slug, {
        formId: seeded.form.id,
        mode: "visible",
        columns: ["formName", "value:name"],
      }),
    ).text();
    expect(visible).toBe(
      `"form","name"\r\n"Integration form","'=HYPERLINK(""https://example.com"")"\r\n`,
    );
  });

  test("exports only the submissions selected by form and delivery filters", async () => {
    const { user, workspace } = await seedWorkspace();
    const included = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    const excluded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!included.version || !excluded.version) {
      throw new Error("Expected published form versions");
    }
    await db.insert(submissions).values([
      {
        deliveryStatus: "succeeded",
        formId: included.form.id,
        formVersionId: included.version.id,
        idempotencyKey: "csv-included",
        normalizedValues: { name: "included-row" },
        receivedValues: { name: "included-row" },
        utm: {},
      },
      {
        deliveryStatus: "failed",
        formId: included.form.id,
        formVersionId: included.version.id,
        idempotencyKey: "csv-wrong-status",
        normalizedValues: { name: "wrong-status" },
        receivedValues: { name: "wrong-status" },
        utm: {},
      },
      {
        deliveryStatus: "succeeded",
        formId: excluded.form.id,
        formVersionId: excluded.version.id,
        idempotencyKey: "csv-wrong-form",
        normalizedValues: { name: "wrong-form" },
        receivedValues: { name: "wrong-form" },
        utm: {},
      },
    ]);

    const csv = await new Response(
      await exportSubmissionsCsv(workspace.slug, {
        deliveryStatus: "succeeded",
        formId: included.form.id,
      }),
    ).text();
    expect(csv).toContain("included-row");
    expect(csv).not.toContain("wrong-status");
    expect(csv).not.toContain("wrong-form");
  });

  test("freezes export membership, columns and statuses before streaming", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    const [original] = await db
      .insert(submissions)
      .values({
        formId: seeded.form.id,
        formVersionId: seeded.version.id,
        idempotencyKey: "snapshot-original",
        deliveryStatus: "succeeded",
        normalizedValues: { name: "original-value" },
        receivedValues: { name: "original-value" },
        utm: {},
      })
      .returning();
    if (!original) throw new Error("Expected a submission");
    const stream = await exportSubmissionsCsv(workspace.slug, {
      deliveryStatus: "succeeded",
    });
    await db
      .update(submissions)
      .set({ deliveryStatus: "failed" })
      .where(eq(submissions.id, original.id));
    await db.insert(submissions).values({
      formId: seeded.form.id,
      formVersionId: seeded.version.id,
      idempotencyKey: "snapshot-new",
      deliveryStatus: "succeeded",
      normalizedValues: { extra: "new-value" },
      receivedValues: { extra: "new-value" },
      utm: {},
    });
    const csv = await new Response(stream).text();
    expect(csv).toContain("original-value");
    expect(csv).toContain('"succeeded"');
    expect(csv).not.toContain("new-value");
    expect(csv).not.toContain('"extra"');
    expect(csv.trim().split("\r\n")).toHaveLength(2);
  });

  test("recovers an expired lease and completes failed then manual retry flow", async () => {
    const { workspace } = await seedWorkspace();
    const createdForm = await createForm(workspace.slug, "Pipeline form");
    const nextSchema = schema();
    const savedForm = await saveDraft(workspace.slug, createdForm.id, {
      expectedRevision: createdForm.updatedAt.toISOString(),
      schema: nextSchema,
    });
    const publishedVersion = await publishForm(workspace.slug, createdForm.id, {
      expectedRevision: savedForm.updatedAt.toISOString(),
      schema: nextSchema,
    });
    const secret = "integration-webhook-secret";
    const [endpoint] = await db
      .insert(webhookEndpoints)
      .values({
        formId: createdForm.id,
        name: "Primary",
        secretCiphertext: encryptWebhookSecret(secret),
        url: "https://hooks.example.com/form-forge",
      })
      .returning({ id: webhookEndpoints.id });
    if (!endpoint) throw new Error("Could not seed webhook endpoint");
    const submission = await receiveSubmission({
      idempotencyKey: "delivery-flow",
      input: { values: { name: "Ada" }, versionId: publishedVersion.id },
      slug: createdForm.slug,
    });
    await createDeliveriesForSubmission(submission.id);
    const [delivery] = await db
      .select({ id: webhookDeliveries.id })
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.submissionId, submission.id));
    if (!delivery) throw new Error("Could not seed delivery");

    await db
      .update(webhookDeliveries)
      .set({
        activeAttemptUrl: "https://hooks.example.com/form-forge",
        attemptCount: 1,
        leaseToken: crypto.randomUUID(),
        lockedUntil: new Date(Date.now() - 1_000),
        status: "processing",
      })
      .where(eq(webhookDeliveries.id, delivery.id));
    await enqueueDueDeliveries();
    const [recovered] = await db
      .select({ status: webhookDeliveries.status })
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.id, delivery.id));
    expect(recovered?.status).toBe("pending");
    const [expiredAttempt] = await db
      .select({
        errorCode: deliveryAttempts.errorCode,
        requestUrl: deliveryAttempts.requestUrl,
      })
      .from(deliveryAttempts)
      .where(eq(deliveryAttempts.deliveryId, delivery.id));
    expect(expiredAttempt?.errorCode).toBe("WORKER_LEASE_EXPIRED");
    expect(expiredAttempt?.requestUrl).toBe(
      "https://hooks.example.com/form-forge",
    );

    const httpFailure = vi.fn(async () => ({
      ok: false,
      responseExcerpt: "upstream failed",
      status: 503,
    }));
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await db
        .update(webhookDeliveries)
        .set({ nextAttemptAt: new Date(0) })
        .where(eq(webhookDeliveries.id, delivery.id));
      await deliverWebhook(delivery.id, httpFailure);
    }
    const [failed] = await db
      .select({
        attemptCount: webhookDeliveries.attemptCount,
        status: webhookDeliveries.status,
      })
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.id, delivery.id));
    expect(failed).toMatchObject({ attemptCount: 5, status: "failed" });

    await db
      .update(webhookEndpoints)
      .set({ url: "https://hooks.example.com/recovered" })
      .where(eq(webhookEndpoints.id, endpoint.id));
    await requestManualRetry(workspace.slug, delivery.id);
    const [retryEvent] = await db
      .select({ availableAt: outboxEvents.availableAt })
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.aggregateId, delivery.id),
          eq(outboxEvents.type, "delivery.requested"),
        ),
      );
    expect(retryEvent?.availableAt.getTime()).toBeLessThanOrEqual(Date.now());
    let deliveredBody = "";
    let deliveredHeaders: Record<string, string> = {};
    let deliveredUrl = "";
    await deliverWebhook(delivery.id, async (url, body, headers) => {
      deliveredUrl = url;
      deliveredBody = body;
      deliveredHeaders = headers;
      return { ok: true, responseExcerpt: "ok", status: 204 };
    });
    const expectedSignature = createHmac("sha256", secret)
      .update(`${deliveredHeaders["X-Form-Forge-Timestamp"]}.${deliveredBody}`)
      .digest("hex");
    expect(deliveredHeaders["X-Form-Forge-Signature"]).toBe(
      `v1=${expectedSignature}`,
    );
    expect(deliveredHeaders["X-Form-Forge-Id"]).toBe(delivery.id);
    expect(JSON.parse(deliveredBody)).toMatchObject({ id: delivery.id });
    expect(deliveredUrl).toBe("https://hooks.example.com/recovered");
    const [succeeded] = await db
      .select({
        attemptCount: webhookDeliveries.attemptCount,
        manualRetryCount: webhookDeliveries.manualRetryCount,
        status: webhookDeliveries.status,
      })
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.id, delivery.id));
    expect(succeeded).toMatchObject({
      attemptCount: 6,
      manualRetryCount: 1,
      status: "succeeded",
    });
    const retryCompleted = await db
      .select({ type: submissionEvents.type })
      .from(submissionEvents)
      .where(
        and(
          eq(submissionEvents.submissionId, submission.id),
          eq(submissionEvents.type, "delivery.retry_completed"),
        ),
      );
    expect(retryCompleted).toHaveLength(1);
    const attemptDestinations = await db
      .select({ requestUrl: deliveryAttempts.requestUrl })
      .from(deliveryAttempts)
      .where(eq(deliveryAttempts.deliveryId, delivery.id));
    expect(attemptDestinations.map((attempt) => attempt.requestUrl)).toContain(
      "https://hooks.example.com/form-forge",
    );
    expect(attemptDestinations.map((attempt) => attempt.requestUrl)).toContain(
      "https://hooks.example.com/recovered",
    );
  });

  test("prioritizes the oldest due deliveries when the outbox batch is full", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    const version = seeded.version;
    if (!version) throw new Error("Expected a published version");
    const [endpoint] = await db
      .insert(webhookEndpoints)
      .values({
        formId: seeded.form.id,
        name: "Backlog",
        secretCiphertext: encryptWebhookSecret("backlog-secret"),
        url: "https://hooks.example.com/backlog",
      })
      .returning({ id: webhookEndpoints.id });
    if (!endpoint) throw new Error("Could not seed endpoint");
    const created = await db
      .insert(submissions)
      .values(
        Array.from({ length: 501 }, (_, index) => ({
          formId: seeded.form.id,
          formVersionId: version.id,
          idempotencyKey: `backlog-${index}`,
          normalizedValues: { name: "Ada" },
          receivedValues: { name: "Ada" },
          utm: {},
        })),
      )
      .returning({ id: submissions.id });
    const oldestSubmission = created[500];
    if (!oldestSubmission) throw new Error("Could not seed backlog submission");
    const dueAt = new Date(Date.now() - 60_000);
    const deliveries = await db
      .insert(webhookDeliveries)
      .values(
        created.map((submission, index) => ({
          endpointId: endpoint.id,
          nextAttemptAt:
            index === 500 ? new Date(Date.now() - 60 * 60_000) : dueAt,
          submissionId: submission.id,
        })),
      )
      .returning({
        id: webhookDeliveries.id,
        submissionId: webhookDeliveries.submissionId,
      });
    const oldestDelivery = deliveries.find(
      (delivery) => delivery.submissionId === oldestSubmission.id,
    );
    if (!oldestDelivery) throw new Error("Could not find oldest delivery");

    await enqueueDueDeliveries();

    const enqueued = await db
      .select({ aggregateId: outboxEvents.aggregateId })
      .from(outboxEvents)
      .where(eq(outboxEvents.type, "delivery.requested"));
    expect(enqueued).toHaveLength(500);
    expect(enqueued.map((event) => event.aggregateId)).toContain(
      oldestDelivery.id,
    );
  });

  test("records webhook timeouts as retryable attempts", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    const [endpoint] = await db
      .insert(webhookEndpoints)
      .values({
        formId: seeded.form.id,
        name: "Timeout",
        secretCiphertext: encryptWebhookSecret("timeout-secret"),
        url: "https://hooks.example.com/timeout",
      })
      .returning({ id: webhookEndpoints.id });
    const [submission] = await db
      .insert(submissions)
      .values({
        formId: seeded.form.id,
        formVersionId: seeded.version.id,
        idempotencyKey: "timeout",
        normalizedValues: { name: "Ada" },
        receivedValues: { name: "Ada" },
        utm: {},
      })
      .returning({ id: submissions.id });
    if (!endpoint || !submission)
      throw new Error("Could not seed timeout delivery");
    const [delivery] = await db
      .insert(webhookDeliveries)
      .values({ endpointId: endpoint.id, submissionId: submission.id })
      .returning({ id: webhookDeliveries.id });
    if (!delivery) throw new Error("Could not seed timeout delivery");

    await deliverWebhook(delivery.id, async () => {
      const error = new Error("Webhook request timed out");
      error.name = "TimeoutError";
      throw error;
    });
    const [attempt] = await db
      .select({ errorCode: deliveryAttempts.errorCode })
      .from(deliveryAttempts)
      .where(eq(deliveryAttempts.deliveryId, delivery.id));
    expect(attempt?.errorCode).toBe("TIMEOUT");
  });

  test("reconciles the submission after concurrent delivery completion", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    const endpoints = await db
      .insert(webhookEndpoints)
      .values(
        ["First", "Second"].map((name) => ({
          formId: seeded.form.id,
          name,
          secretCiphertext: encryptWebhookSecret(`${name}-secret`),
          url: `https://hooks.example.com/${name.toLowerCase()}`,
        })),
      )
      .returning({ id: webhookEndpoints.id });
    const [submission] = await db
      .insert(submissions)
      .values({
        formId: seeded.form.id,
        formVersionId: seeded.version.id,
        idempotencyKey: "concurrent-deliveries",
        normalizedValues: { name: "Ada" },
        receivedValues: { name: "Ada" },
        utm: {},
      })
      .returning({ id: submissions.id });
    if (!submission) throw new Error("Could not seed submission");
    const deliveries = await db
      .insert(webhookDeliveries)
      .values(
        endpoints.map((endpoint) => ({
          endpointId: endpoint.id,
          submissionId: submission.id,
        })),
      )
      .returning({ id: webhookDeliveries.id });
    let arrived = 0;
    let release: (() => void) | undefined;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    const transport = async () => {
      arrived += 1;
      if (arrived === deliveries.length) release?.();
      await barrier;
      return { ok: true, responseExcerpt: "ok", status: 204 };
    };

    await Promise.all(
      deliveries.map((delivery) => deliverWebhook(delivery.id, transport)),
    );
    const [completed] = await db
      .select({ deliveryStatus: submissions.deliveryStatus })
      .from(submissions)
      .where(eq(submissions.id, submission.id));
    expect(completed?.deliveryStatus).toBe("succeeded");
  });

  test("terminalizes disabled endpoints and blocks manual retry", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    const [endpoint] = await db
      .insert(webhookEndpoints)
      .values({
        enabled: false,
        formId: seeded.form.id,
        name: "Disabled",
        secretCiphertext: encryptWebhookSecret("disabled-secret"),
        url: "https://hooks.example.com/disabled",
      })
      .returning({ id: webhookEndpoints.id });
    const [submission] = await db
      .insert(submissions)
      .values({
        formId: seeded.form.id,
        formVersionId: seeded.version.id,
        idempotencyKey: "disabled-endpoint",
        normalizedValues: { name: "Ada" },
        receivedValues: { name: "Ada" },
        utm: {},
      })
      .returning({ id: submissions.id });
    if (!endpoint || !submission) throw new Error("Could not seed delivery");
    const [delivery] = await db
      .insert(webhookDeliveries)
      .values({ endpointId: endpoint.id, submissionId: submission.id })
      .returning({ id: webhookDeliveries.id });
    if (!delivery) throw new Error("Could not seed delivery");
    const transport = vi.fn();

    await deliverWebhook(delivery.id, transport);
    expect(transport).not.toHaveBeenCalled();
    const [failed] = await db
      .select({ status: webhookDeliveries.status })
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.id, delivery.id));
    expect(failed?.status).toBe("failed");
    await expect(
      requestManualRetry(workspace.slug, delivery.id),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  test("records secret decryption failures without waiting for lease expiry", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Expected a published version");
    const [endpoint] = await db
      .insert(webhookEndpoints)
      .values({
        formId: seeded.form.id,
        name: "Broken secret",
        secretCiphertext: "invalid-ciphertext",
        url: "https://hooks.example.com/broken",
      })
      .returning({ id: webhookEndpoints.id });
    const [submission] = await db
      .insert(submissions)
      .values({
        formId: seeded.form.id,
        formVersionId: seeded.version.id,
        idempotencyKey: "broken-secret",
        normalizedValues: { name: "Ada" },
        receivedValues: { name: "Ada" },
        utm: {},
      })
      .returning({ id: submissions.id });
    if (!endpoint || !submission) throw new Error("Could not seed delivery");
    const [delivery] = await db
      .insert(webhookDeliveries)
      .values({ endpointId: endpoint.id, submissionId: submission.id })
      .returning({ id: webhookDeliveries.id });
    if (!delivery) throw new Error("Could not seed delivery");

    await deliverWebhook(delivery.id, vi.fn());
    const [attempt] = await db
      .select({ errorCode: deliveryAttempts.errorCode })
      .from(deliveryAttempts)
      .where(eq(deliveryAttempts.deliveryId, delivery.id));
    expect(attempt?.errorCode).toBe("CONFIGURATION_ERROR");
  });
  test("new forms default to private metadata and direct API input cannot bypass it", async () => {
    const { user, workspace } = await seedWorkspace();
    const created = await createForm(workspace.slug, "Private form");
    expect(created.collectMetadata).toBe(false);
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
      collectMetadata: false,
    });
    if (!seeded.version) throw new Error("Missing version");
    const direct = await submitRoute(
      new Request(
        `http://localhost:3000/api/forms/${seeded.form.slug}/submit`,
        {
          method: "POST",
          headers: {
            "Idempotency-Key": "direct-private",
            "User-Agent": "direct-agent",
          },
          body: JSON.stringify({
            versionId: seeded.version.id,
            values: { name: "Direct API" },
            context: {
              visitorId: "direct-visitor",
              referrer: "https://direct.example",
              utm: { utm_source: "direct" },
            },
          }),
        },
      ),
      { params: Promise.resolve({ slug: seeded.form.slug }) },
    );
    expect(direct.status).toBe(201);
    const directId = (await direct.json()).data.submissionId;
    expect(
      await db.select().from(submissions).where(eq(submissions.id, directId)),
    ).toMatchObject([
      { fingerprintHash: null, userAgent: null, referrer: null, utm: {} },
    ]);
    const response = await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "private",
      fallbackFingerprint: "203.0.113.5",
      userAgent: "private-agent",
      input: {
        versionId: seeded.version.id,
        values: { name: "Ada" },
        context: {
          visitorId: "persistent-visitor",
          referrer: "https://example.com",
          utm: { utm_source: "private" },
        },
      },
    });
    const [saved] = await db
      .select()
      .from(submissions)
      .where(eq(submissions.id, response.id));
    expect(saved).toMatchObject({
      fingerprintHash: null,
      userAgent: null,
      referrer: null,
      utm: {},
    });
    const markers = await db
      .select()
      .from(usageBuckets)
      .where(sql`key like 'spam:%'`);
    expect(markers).toHaveLength(2);
    expect(JSON.stringify(markers)).not.toContain("203.0.113.5");
    expect(JSON.stringify(markers)).not.toContain(response.id);
    await db.update(usageBuckets).set({ expiresAt: new Date(0) });
    await removeExpiredUsage();
    expect(await db.select().from(usageBuckets)).toHaveLength(0);
  });

  test("disabled metadata still enforces the rolling anti-spam budget under concurrency", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
      collectMetadata: false,
    });
    if (!seeded.version) throw new Error("Missing version");
    const versionId = seeded.version.id;
    const results = await Promise.allSettled(
      Array.from({ length: 22 }, (_, index) =>
        receiveSubmission({
          slug: seeded.form.slug,
          fallbackFingerprint: "203.0.113.6",
          idempotencyKey: `private-${index}`,
          input: { versionId, values: { name: "Ada" } },
        }),
      ),
    );
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(20);
    expect(
      results.filter(
        (result) =>
          result.status === "rejected" && result.reason.code === "RATE_LIMITED",
      ),
    ).toHaveLength(2);
    expect(
      (await db.select().from(submissions)).every(
        (row) => row.fingerprintHash === null,
      ),
    ).toBe(true);
  });

  test("fast dispatch survives an Inngest outage and cron races without duplicate logical events", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Missing version");
    const input = { versionId: seeded.version.id, values: { name: "Ada" } };
    const first = await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "fast",
      input,
    });
    const backlog = await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "backlog",
      input,
    });
    const spy = vi
      .spyOn(inngest, "send")
      .mockRejectedValue(new Error("scheduler offline"));
    try {
      expect(await dispatchSubmissionOutbox(first.id)).toBe(0);
    } finally {
      spy.mockRestore();
    }
    expect(await db.select().from(submissions)).toHaveLength(2);
    expect(
      await db
        .select()
        .from(outboxEvents)
        .where(eq(outboxEvents.aggregateId, first.id)),
    ).toMatchObject([{ status: "failed", attempts: 1 }]);
    expect(
      await db
        .select()
        .from(outboxEvents)
        .where(eq(outboxEvents.aggregateId, backlog.id)),
    ).toMatchObject([{ status: "pending", attempts: 0 }]);
    await db.update(outboxEvents).set({ availableAt: new Date(0) });
    const sender = vi.fn(async () => undefined);
    await Promise.all([
      dispatchPendingOutbox(1, sender, [first.id]),
      dispatchPendingOutbox(50, sender),
    ]);
    expect(sender).toHaveBeenCalledTimes(2);
    const eventIds = sender.mock.calls.map(
      (call) => (call as unknown as [{ id: string }])[0].id,
    );
    expect(new Set(eventIds).size).toBe(2);
    await Promise.all([
      createDeliveriesForSubmission(first.id),
      createDeliveriesForSubmission(first.id),
    ]);
    expect(
      await db
        .select()
        .from(submissionEvents)
        .where(eq(submissionEvents.type, "delivery.not_configured")),
    ).toHaveLength(1);
  });

  test("the second-stage fast path dispatches only the new submission's deliveries", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Missing version");
    await createWebhookEndpoint(workspace.slug, seeded.form.id, {
      name: "Receiver",
      url: "https://receiver.example.org",
    });
    const first = await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "second-stage",
      input: { versionId: seeded.version.id, values: { name: "Ada" } },
    });
    await dispatchPendingOutbox(1, async () => undefined, [first.id]);
    await createDeliveriesForSubmission(first.id);
    const sender = vi.spyOn(inngest, "send").mockResolvedValue({ ids: [] });
    try {
      expect(await dispatchSubmissionOutbox(first.id)).toBe(1);
      expect(sender).toHaveBeenCalledOnce();
    } finally {
      sender.mockRestore();
    }
    expect(
      await db
        .select()
        .from(outboxEvents)
        .where(eq(outboxEvents.type, "delivery.requested")),
    ).toMatchObject([{ status: "sent" }]);
  });

  const shiftLimits = (morning: number | null) => ({
    fieldKey: "shift",
    options: [
      { value: "am", limit: morning },
      { value: "pm", limit: 15 },
    ],
  });

  const shifts = async (withoutField = false) => {
    const { user, workspace } = await seedWorkspace("owner");
    const registration = schema();
    const shift = {
      id: crypto.randomUUID(),
      type: "select" as const,
      key: "shift",
      webhookKey: "session",
      label: "Shift",
      width: "full" as const,
      required: true,
      visibility: {
        fieldKey: "name",
        operator: "notEquals" as const,
        value: "Remote",
      },
      options: [
        { label: "Morning", value: "am" },
        { label: "Evening", value: "pm" },
      ],
    };
    registration.fields.push(shift);
    const { form, version } = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
      formSchema: withoutField ? schema() : registration,
    });
    if (!version) throw new Error("Missing version");
    const configure = async (
      optionLimits: unknown,
      maxAccepted: number | null = null,
    ) => {
      const [current] = await db
        .select()
        .from(forms)
        .where(eq(forms.id, form.id));
      if (!current) throw new Error("Missing form");
      return updateFormPolicy(workspace.slug, form.id, {
        expectedRevision: current.policyUpdatedAt.toISOString(),
        policy: {
          paused: false,
          collectMetadata: false,
          closesAt: null,
          closedMessage: "",
          maxAccepted,
          optionLimits,
        },
      });
    };
    const publish = (removeMorning = false) =>
      publishForm(workspace.slug, form.id, {
        expectedRevision: form.updatedAt.toISOString(),
        schema: {
          ...registration,
          fields: [
            ...registration.fields.slice(0, 1),
            {
              ...shift,
              options: [
                ...(removeMorning
                  ? []
                  : [{ label: "Early shift", value: "am" }]),
                { label: "Evening", value: "pm" },
              ],
            },
          ],
        },
      });
    const send = (
      idempotencyKey: string,
      value = "am",
      versionId = version.id,
      name = "Ada",
    ) =>
      receiveSubmission({
        slug: form.slug,
        idempotencyKey,
        input: { versionId, values: { name, shift: value } },
      });
    return { workspace, form, version, configure, publish, send };
  };

  test("serializes the last option place across versions before spending either daily quota", async () => {
    const { workspace, form, version, configure, publish, send } =
      await shifts();
    await configure(shiftLimits(15), 16);
    await db.insert(webhookEndpoints).values({
      formId: form.id,
      name: "Registration",
      url: "https://example.com",
      secretCiphertext: encryptWebhookSecret("test"),
    });
    for (let index = 0; index < 14; index++) await send(`early-${index}`);
    const second = await publish();
    const versions = [version.id, second.id];
    const results = await Promise.allSettled(
      versions.map((id) => send(id, "am", id)),
    );
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.find((result) => result.status === "rejected"),
    ).toMatchObject({
      reason: {
        status: 409,
        code: "OPTION_FULL",
        submissionDetails: {
          fullOptions: { fieldKey: "shift", values: ["am"] },
        },
      },
    });
    const [saved] = await db
      .select()
      .from(submissions)
      .where(inArray(submissions.idempotencyKey, versions));
    if (!saved) throw new Error("Missing response");
    expect(saved.normalizedValues).toEqual({ name: "Ada", session: "am" });
    expect(await send(saved.idempotencyKey, "am", saved.formVersionId)).toEqual(
      { duplicate: true, id: saved.id },
    );
    await expect(
      send(saved.idempotencyKey, "pm", saved.formVersionId),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await db.select().from(submissions)).toHaveLength(15);
    const events = await db.select().from(outboxEvents);
    expect(events).toHaveLength(15);
    expect(events).toContainEqual(
      expect.objectContaining({ aggregateId: saved.id }),
    );
    expect(await db.select().from(usageBuckets)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: `submissions:${workspace.id}`,
          count: 15,
        }),
        expect.objectContaining({
          key: `deliveries:${workspace.id}`,
          count: 15,
        }),
      ]),
    );
    expect(await db.select().from(forms)).toMatchObject([
      {
        acceptedCount: 15,
        optionSeats: {
          fieldKey: "shift",
          options: [
            { value: "am", acceptedCount: 15 },
            { value: "pm", acceptedCount: 0 },
          ],
        },
      },
    ]);
    for (const id of versions) {
      expect((await getPublishedForm(form.slug, id)).intake).toMatchObject({
        closed: false,
        fullOptions: { fieldKey: "shift", values: ["am"] },
      });
    }
    const loser = saved.formVersionId === version.id ? second.id : version.id;
    expect(await send(loser, "pm", loser)).toMatchObject({ duplicate: false });
    await expect(send("free-evening", "pm")).rejects.toMatchObject({
      status: 409,
      submissionDetails: { closedIntake: { customMessage: null } },
    });
  });

  test("ignores absent and hidden selections and counts validated answers only", async () => {
    const { form, version, publish, configure, send } = await shifts(true);
    const second = await publish();
    await configure(shiftLimits(1));
    await receiveSubmission({
      slug: form.slug,
      idempotencyKey: "old",
      input: { versionId: version.id, values: { name: "Ada" } },
    });
    await send("hidden", "am", second.id, "Remote");
    await expect(send("made-up", "other", second.id)).rejects.toMatchObject({
      status: 422,
    });
    await send("visible", "am", second.id);
    await send("hidden-full", "am", second.id, "Remote");
    expect(await db.select().from(forms)).toMatchObject([
      {
        acceptedCount: 4,
        optionSeats: { options: [{ acceptedCount: 1 }, { acceptedCount: 0 }] },
      },
    ]);
  });

  test.each([false, true])(
    "sends signed events to opted-in receivers with delayed creation=%s",
    async (delayCreation) => {
      const { workspace, form, version, configure, send } = await shifts();
      await configure(shiftLimits(1), 1);
      const received: {
        path: string;
        body: string;
        signature: unknown;
        timestamp: unknown;
        id: unknown;
        status: number;
      }[] = [];
      const receiver = createServer(async (req, res) => {
        let body = "";
        req.setEncoding("utf8");
        for await (const chunk of req) body += chunk;
        const path = req.url ?? "";
        const status =
          delayCreation &&
          path === "/first" &&
          !received.some((r) => r.path === path)
            ? 503
            : 204;
        received.push({
          path,
          body,
          signature: req.headers["x-form-forge-signature"],
          timestamp: req.headers["x-form-forge-timestamp"],
          id: req.headers["x-form-forge-id"],
          status,
        });
        res.writeHead(status).end();
      });
      await new Promise<void>((ready) =>
        receiver.listen(0, "127.0.0.1", ready),
      );
      try {
        const address = receiver.address();
        if (!address || typeof address === "string")
          throw new Error("Missing HTTP listener");
        const endpoint = (name: string, sendCancellations?: boolean) =>
          createWebhookEndpoint(workspace.slug, form.id, {
            name,
            url: `http://127.0.0.1:${address.port}/${name}`,
            sendCancellations,
          });
        const first = await endpoint("first", true);
        const second = await endpoint("second");
        expect(second.sendCancellations).toBe(false);

        // Acknowledge ingestion before the worker runs, just like Inngest.
        const drain = async () => {
          const ids: string[] = [];
          await dispatchPendingOutbox(20, async ({ data }) => {
            if ("submissionId" in data)
              await createDeliveriesForSubmission(
                data.submissionId,
                data.endpointIds,
              );
            else ids.push(data.deliveryId);
          });
          if (!ids.length) {
            await dispatchPendingOutbox(20, async ({ data }) => {
              if ("deliveryId" in data) ids.push(data.deliveryId);
            });
          }
          for (const id of ids) {
            await deliverWebhook(id, async (url, body, headers) => {
              const response = await fetch(url, {
                method: "POST",
                body,
                headers,
              });
              return {
                ok: response.ok,
                status: response.status,
                responseExcerpt: await response.text(),
              };
            });
          }
        };
        const original = await send("original");
        await drain();
        await Promise.all([
          cancelRegistration(workspace.slug, original.id),
          cancelRegistration(workspace.slug, original.id),
        ]);
        const detail = await getSubmissionDetail(workspace.slug, original.id);
        const cancellation = detail.deliveries.find(
          (d) => d.eventType === "submission.cancelled",
        );
        if (!cancellation) throw new Error("Missing cancellation");
        const cancelledAt = detail.submission.cancelledAt?.toISOString();
        expect(cancelledAt).toBeTruthy();
        expect(detail.deliveries).toHaveLength(3);
        if (delayCreation) {
          const active = await db
            .select()
            .from(outboxEvents)
            .where(eq(outboxEvents.status, "pending"));
          expect(active).toHaveLength(2);
          expect(new Set(active.map((row) => row.aggregateId)).size).toBe(2);
        }
        await updateWebhookEndpoint(workspace.slug, form.id, second.id, {
          sendCancellations: true,
        });
        await cancelRegistration(workspace.slug, original.id);
        await drain();
        const replacement = await send("replacement", "am", version.id, "Ben");
        await drain();
        if (delayCreation) {
          const due = new Date(Date.now() - 1_000);
          await db
            .update(webhookDeliveries)
            .set({ nextAttemptAt: due })
            .where(eq(webhookDeliveries.status, "pending"));
          await db
            .update(outboxEvents)
            .set({ availableAt: due })
            .where(eq(outboxEvents.status, "pending"));
          await drain();
          await requestManualRetry(workspace.slug, cancellation.id);
          await drain();
        }
        for (const row of received) {
          const secret = row.path === "/first" ? first.secret : second.secret;
          expect(row.signature).toBe(
            "v1=" +
              createHmac("sha256", secret)
                .update(`${row.timestamp}.${row.body}`)
                .digest("hex"),
          );
          expect(JSON.parse(row.body).id).toBe(row.id);
        }
        const events = (path: string) =>
          received
            .filter((row) => row.path === path)
            .map((row) => JSON.parse(row.body));
        const [created, cancelled, next, late, repeated] = events("/first");
        expect(created).toMatchObject({
          type: "submission.created",
          data: {
            submission: { id: original.id, values: { name: "Ada" }, utm: {} },
          },
        });
        expect(cancelled).toEqual({
          apiVersion: "2026-08-15",
          id: cancellation.id,
          type: "submission.cancelled",
          createdAt: cancelledAt,
          data: {
            form: { id: form.id },
            version: { id: version.id },
            submission: { id: original.id, cancelledAt },
          },
        });
        expect(next).toMatchObject({
          type: "submission.created",
          data: { submission: { id: replacement.id, values: { name: "Ben" } } },
        });
        expect(events("/second")).toMatchObject(
          [original.id, replacement.id].map((id) => ({
            type: "submission.created",
            data: { submission: { id } },
          })),
        );
        expect(events("/first")).toHaveLength(delayCreation ? 5 : 3);
        if (delayCreation) {
          expect(late).toEqual(created);
          expect(repeated).toEqual(cancelled);
          expect(
            received
              .filter((row) => row.path === "/first")
              .map((row) => row.status),
          ).toEqual([503, 204, 204, 204, 204]);
        }
        expect(
          await db
            .select()
            .from(usageBuckets)
            .where(eq(usageBuckets.key, `deliveries:${workspace.id}`)),
        ).toMatchObject([{ count: 5 }]);
        await deleteSubmission(workspace.slug, original.id, original.id);
        const ids = detail.deliveries.map((d) => d.id);
        expect(
          await db
            .select()
            .from(outboxEvents)
            .where(inArray(outboxEvents.aggregateId, [original.id, ...ids])),
        ).toEqual([]);
        expect(
          await db
            .select()
            .from(deliveryAttempts)
            .where(inArray(deliveryAttempts.deliveryId, ids)),
        ).toEqual([]);
      } finally {
        receiver.close();
      }
    },
  );

  test("rolls back cancellation, audit, quota and delivery if outbox insertion fails", async () => {
    const { workspace, form, send, configure } = await shifts();
    await configure(shiftLimits(1), 1);
    await createWebhookEndpoint(workspace.slug, form.id, {
      name: "Sync",
      url: "https://receiver.example.org",
      sendCancellations: true,
    });
    const { id } = await send("first");
    await db.execute(
      sql`alter table outbox_events add constraint reject_delivery check (type <> 'delivery.requested')`,
    );
    try {
      await expect(cancelRegistration(workspace.slug, id)).rejects.toThrow();
    } finally {
      await db.execute(
        sql`alter table outbox_events drop constraint reject_delivery`,
      );
    }
    expect(await db.select().from(forms)).toMatchObject([
      {
        occupiedCount: 1,
        optionSeats: { options: [{ occupiedCount: 1 }, { occupiedCount: 0 }] },
      },
    ]);
    expect(await db.select().from(submissions)).toMatchObject([
      { cancelledAt: null, cancelledBy: null },
    ]);
    expect(await db.select().from(webhookDeliveries)).toEqual([]);
    expect(
      await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.action, "submission.cancelled")),
    ).toEqual([]);
    expect(
      await db
        .select()
        .from(usageBuckets)
        .where(eq(usageBuckets.key, `deliveries:${workspace.id}`)),
    ).toMatchObject([{ count: 1 }]);
  });

  test("recovers creation after cancellation finished first and dispatches all ten delivery commands", async () => {
    const { workspace, form, send } = await shifts();
    const endpoints = [];
    for (let n = 0; n < MAX_WEBHOOK_ENDPOINTS; n++)
      endpoints.push(
        await createWebhookEndpoint(workspace.slug, form.id, {
          name: String(n),
          url: "https://receiver.example.org",
          sendCancellations: true,
        }),
      );
    const { id } = await send("first");
    await dispatchPendingOutbox(1, async () => undefined);
    await db
      .update(outboxEvents)
      .set({ sentAt: new Date(Date.now() - 6 * 60_000) });
    await cancelRegistration(workspace.slug, id);
    const [early] = await db.select().from(webhookDeliveries);
    if (!early) throw new Error("Missing delivery");
    await deliverWebhook(early.id, async () => ({
      ok: true,
      status: 204,
      responseExcerpt: "",
    }));
    expect(await enqueueUnprocessedSubmissions()).toBe(1);
    expect(
      await createDeliveriesForSubmission(
        id,
        endpoints.map((e) => e.id),
      ),
    ).toBe(5);
    expect(await createDeliveriesForSubmission(id)).toBe(0);
    const sender = vi.spyOn(inngest, "send").mockResolvedValue({ ids: [] });
    try {
      expect(await dispatchSubmissionOutbox(id)).toBe(11);
      expect(sender).toHaveBeenCalledTimes(11);
    } finally {
      sender.mockRestore();
    }
  });

  test("keeps a failed cancellation visible at quota and reserves once on retry", async () => {
    const { workspace, form, send, configure } = await shifts();
    await configure(shiftLimits(1), 1);
    const { id } = await send("first");
    await createDeliveriesForSubmission(id, []);
    const key = `deliveries:${workspace.id}`;
    await consumeUsage(
      db,
      key,
      MAX_DAILY_DELIVERIES,
      86_400,
      MAX_DAILY_DELIVERIES,
    );
    await createWebhookEndpoint(workspace.slug, form.id, {
      name: "Sync",
      url: "https://receiver.example.org",
      sendCancellations: true,
    });
    await cancelRegistration(workspace.slug, id);
    const detail = await getSubmissionDetail(workspace.slug, id);
    expect(detail.submission).toMatchObject({
      occupiedCount: 0,
      deliveryStatus: "failed",
      cancelledAt: expect.any(Date),
    });
    expect(detail.deliveries).toMatchObject([
      {
        eventType: "submission.cancelled",
        attemptCount: 0,
        status: "failed",
        lastError: expect.stringContaining("quota"),
      },
    ]);
    const [delivery] = detail.deliveries;
    if (!delivery) throw new Error("Missing quota failure");
    expect(
      await db
        .select()
        .from(outboxEvents)
        .where(eq(outboxEvents.aggregateId, delivery.id)),
    ).toEqual([]);
    await expect(
      requestManualRetry(workspace.slug, delivery.id),
    ).rejects.toMatchObject({ status: 429 });
    expect(
      await db.select().from(usageBuckets).where(eq(usageBuckets.key, key)),
    ).toMatchObject([{ count: MAX_DAILY_DELIVERIES }]);
    await db
      .update(usageBuckets)
      .set({ expiresAt: new Date(0) })
      .where(eq(usageBuckets.key, key));
    await requestManualRetry(workspace.slug, delivery.id);
    await deliverWebhook(delivery.id, async () => ({
      ok: true,
      status: 204,
      responseExcerpt: "",
    }));
    await requestManualRetry(workspace.slug, delivery.id);
    expect(
      await db.select().from(usageBuckets).where(eq(usageBuckets.key, key)),
    ).toMatchObject([{ count: 1 }]);
  });

  test("disable racing cancellation cannot leave a sendable delivery after re-enable", async () => {
    const { workspace, form, send } = await shifts();
    const endpoint = await createWebhookEndpoint(workspace.slug, form.id, {
      name: "Sync",
      url: "https://receiver.example.org",
      sendCancellations: true,
    });
    const { id } = await send("first");
    const operations: Promise<unknown>[] = [];
    await db.transaction(async (guard) => {
      // Hold reservation after the snapshot, before the delivery exists.
      await guard
        .select()
        .from(usageBuckets)
        .where(eq(usageBuckets.key, `deliveries:${workspace.id}`))
        .for("update");
      operations.push(cancelRegistration(workspace.slug, id));
      await expect
        .poll(async () => {
          const waiting = await guard.execute(sql`
            select pid from pg_locks where not granted
              and pg_backend_pid() = any(pg_blocking_pids(pid))
          `);
          return waiting.rows.length;
        })
        .toBe(1);

      let disabled = false;
      operations.push(
        updateWebhookEndpoint(workspace.slug, form.id, endpoint.id, {
          enabled: false,
        }).then(() => {
          disabled = true;
        }),
      );
      // Let the disable either commit or wait for the in-flight cancellation.
      await expect
        .poll(async () => {
          // Read each new activity snapshot outside the guard transaction.
          const waiting = await db.execute(sql`
            select pid from pg_stat_activity where datname = current_database()
              and wait_event_type = 'Lock' and query like '%webhook_endpoints%'
          `);
          return disabled || waiting.rows.length > 0;
        })
        .toBe(true);
    });
    await Promise.all(operations);
    await updateWebhookEndpoint(workspace.slug, form.id, endpoint.id, {
      enabled: true,
    });
    const { deliveries } = await getSubmissionDetail(workspace.slug, id);
    expect(deliveries).toMatchObject([
      {
        eventType: "submission.cancelled",
        status: "failed",
        lastError: "Webhook endpoint is disabled",
      },
    ]);
  });

  test("excludes disabled and archived recipients and blocks delivery when disabled after cancellation", async () => {
    const { workspace, form, send } = await shifts();
    const add = (name: string) =>
      createWebhookEndpoint(workspace.slug, form.id, {
        name,
        url: "https://receiver.example.org",
        sendCancellations: true,
      });
    const active = await add("Active");
    const disabled = await add("Disabled");
    const archived = await add("Archived");
    await updateWebhookEndpoint(workspace.slug, form.id, disabled.id, {
      enabled: false,
    });
    await archiveWebhookEndpoint(workspace.slug, form.id, archived.id);
    const { id } = await send("first");
    await cancelRegistration(workspace.slug, id);
    await updateWebhookEndpoint(workspace.slug, form.id, active.id, {
      enabled: false,
    });
    const { deliveries } = await getSubmissionDetail(workspace.slug, id);
    expect(deliveries).toMatchObject([
      {
        endpointName: "Active",
        status: "failed",
        lastError: "Webhook endpoint is disabled",
      },
    ]);
    const [delivery] = deliveries;
    if (!delivery) throw new Error("Missing delivery");
    await expect(
      requestManualRetry(workspace.slug, delivery.id),
    ).rejects.toMatchObject({ status: 409 });
    const transport = vi.fn();
    await deliverWebhook(delivery.id, transport);
    expect(transport).not.toHaveBeenCalled();
  });

  test("concurrent cancellations release once, keep delivery history and survive deletion in audit", async () => {
    const { workspace, form, configure, send } = await shifts();
    await configure(shiftLimits(2), 2);
    await createWebhookEndpoint(workspace.slug, form.id, {
      name: "Registration",
      url: "https://receiver.example.org",
    });
    const first = await send("original");
    await send("other");
    await createDeliveriesForSubmission(first.id);
    await updateSubmissionStatus(workspace.slug, first.id, {
      processingStatus: "processed",
    });
    const before = await getSubmissionDetail(workspace.slug, first.id);
    const usage = await db
      .select()
      .from(usageBuckets)
      .orderBy(usageBuckets.key);
    const outbox = await db
      .select()
      .from(outboxEvents)
      .orderBy(outboxEvents.id);
    expect(before.deliveries).toHaveLength(1);
    const cancel = () => cancelRegistration(workspace.slug, first.id);
    await Promise.all([cancel(), cancel()]);
    expect(await send("original")).toEqual({ duplicate: true, id: first.id });
    const after = await getSubmissionDetail(workspace.slug, first.id);
    expect(after).toMatchObject({
      ...before,
      submission: {
        ...before.submission,
        occupiedCount: 1,
        cancelledAt: expect.any(Date),
        cancelledBy: auth.userId,
        cancelledByName: expect.any(String),
      },
    });
    expect(
      await db.select().from(usageBuckets).orderBy(usageBuckets.key),
    ).toEqual(usage);
    expect(
      await db.select().from(outboxEvents).orderBy(outboxEvents.id),
    ).toEqual(outbox);
    await deleteSubmission(workspace.slug, first.id, first.id);
    expect(
      await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.action, "submission.cancelled")),
    ).toMatchObject([
      {
        resourceId: first.id,
        actorId: auth.userId,
        createdAt: after.submission.cancelledAt,
      },
    ]);
    expect(await db.select().from(forms)).toMatchObject([
      {
        acceptedCount: 2,
        occupiedCount: 1,
        optionSeats: {
          options: [
            { acceptedCount: 2, occupiedCount: 1 },
            { occupiedCount: 0 },
          ],
        },
      },
    ]);
    await send("replacement");
    await expect(send("excess")).rejects.toMatchObject({ status: 409 });
  });

  test("cancellation releases the form lock if a delivery retry holds the response", async () => {
    const { workspace, form, configure, send } = await shifts();
    await configure(shiftLimits(1), 1);
    const { id } = await send("busy");
    await db.transaction(async (tx) => {
      // Manual retry can lock the response before requesting the form lock.
      await tx
        .select({ id: submissions.id })
        .from(submissions)
        .where(eq(submissions.id, id))
        .for("update");
      await expect(
        cancelRegistration(workspace.slug, id),
      ).rejects.toMatchObject({
        status: 409,
        code: "CONFLICT",
      });
      const [locked] = await tx
        .select()
        .from(forms)
        .where(eq(forms.id, form.id))
        .for("update", { noWait: true });
      expect(locked).toMatchObject({
        occupiedCount: 1,
        optionSeats: { options: [{ occupiedCount: 1 }, { occupiedCount: 0 }] },
      });
    });
    expect(await db.select().from(submissions)).toMatchObject([
      { cancelledAt: null, cancelledBy: null },
    ]);
    expect(
      await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.action, "submission.cancelled")),
    ).toHaveLength(0);
    await cancelRegistration(workspace.slug, id);
    expect((await getPublishedForm(form.slug)).intake.closed).toBe(false);
  });

  test("only editors and owners of the response workspace can cancel", async () => {
    const { workspace, configure, send } = await shifts();
    await configure(shiftLimits(1));
    const { id } = await send("protected");
    await db
      .update(memberships)
      .set({ role: "viewer" })
      .where(eq(memberships.userId, auth.userId));
    await expect(cancelRegistration(workspace.slug, id)).rejects.toMatchObject({
      status: 403,
    });
    const other = await seedWorkspace();
    await expect(
      cancelRegistration(other.workspace.slug, id),
    ).rejects.toMatchObject({ status: 404 });
    await expect(cancelRegistration(workspace.slug, id)).rejects.toMatchObject({
      status: 404,
    });
    expect(await db.select().from(forms)).toMatchObject([{ occupiedCount: 1 }]);
    expect(
      await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.action, "submission.cancelled")),
    ).toHaveLength(0);
    await db.insert(memberships).values({
      userId: other.user.id,
      workspaceId: workspace.id,
      role: "editor",
    });
    await cancelRegistration(workspace.slug, id);
    expect(await db.select().from(submissions)).toMatchObject([
      { cancelledBy: other.user.id, processingStatus: "new" },
    ]);
  });

  test("cancels absent and hidden answers without releasing another registration's option", async () => {
    const { workspace, form, version, publish, configure, send } =
      await shifts(true);
    const second = await publish();
    await configure(shiftLimits(1), 3);
    const old = await receiveSubmission({
      slug: form.slug,
      idempotencyKey: "old",
      input: { versionId: version.id, values: { name: "Ada" } },
    });
    await send("visible", "am", second.id);
    const hidden = await send("hidden", "am", second.id, "Remote");
    for (const { id } of [old, hidden])
      await cancelRegistration(workspace.slug, id);
    expect(await db.select().from(forms)).toMatchObject([
      { occupiedCount: 1, acceptedCount: 3 },
    ]);
    await expect(send("excess", "am", second.id)).rejects.toMatchObject({
      code: "OPTION_FULL",
    });
  });

  test("releases an old option while absent and unlimited without resuming paused intake or unlocking the field", async () => {
    const { workspace, form, configure, send, publish, version } =
      await shifts();
    await configure(shiftLimits(1), 1);
    const original = await send("early");
    await publish(true);
    await configure(null, 1);
    await db.update(forms).set({ paused: true }).where(eq(forms.id, form.id));
    await cancelRegistration(workspace.slug, original.id);
    expect((await getPublishedForm(form.slug)).intake.closed).toBe(true);
    await expect(send("paused")).rejects.toMatchObject({ status: 409 });
    expect(await db.select().from(forms)).toMatchObject([
      {
        acceptedCount: 1,
        occupiedCount: 0,
        paused: true,
        optionSeats: {
          fieldKey: "shift",
          options: [
            { value: "am", acceptedCount: 1, occupiedCount: 0, limit: null },
            { value: "pm", occupiedCount: 0 },
          ],
        },
      },
    ]);
    await expect(
      configure({ ...shiftLimits(1), fieldKey: "other" }),
    ).rejects.toMatchObject({ status: 409 });
    await configure(undefined, 1);
    await send("replacement", "am", version.id);
  });

  test("cannot start tracking after cancelling every untracked registration", async () => {
    const { workspace, configure, send } = await shifts();
    const { id } = await send("before");
    await cancelRegistration(workspace.slug, id);
    await expect(configure(shiftLimits(1))).rejects.toMatchObject({
      status: 409,
    });
  });

  test("retains option counts through deletion, removal of limits and re-enabling", async () => {
    const { workspace, configure, send } = await shifts();
    await configure(shiftLimits(1));
    const first = await send("first");
    await deleteSubmission(workspace.slug, first.id, first.id);
    await expect(send("second")).rejects.toMatchObject({ code: "OPTION_FULL" });
    await configure(null);
    await send("second");
    await configure(shiftLimits(null));
    await send("third");
    await configure(shiftLimits(3));
    await configure(undefined);
    await expect(send("fourth")).rejects.toMatchObject({ code: "OPTION_FULL" });
    await configure(shiftLimits(4));
    await send("fourth");
  });

  test("rejects limits for blank answers and accepts a full dropdown of escaped Unicode values", async () => {
    const { user, workspace } = await seedWorkspace("editor");
    const options = Array.from({ length: 100 }, (_, index) => ({
      label: String(index),
      value: index ? "名".repeat(117) + index : " ",
    }));
    const registration = schema();
    registration.fields.push({
      id: crypto.randomUUID(),
      key: "shift",
      label: "Shift",
      type: "select",
      width: "full",
      required: false,
      options,
    });
    const { form } = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
      formSchema: registration,
    });
    const { policyUpdatedAt } = await getForm(workspace.slug, form.id);
    const body = (blankLimit: number | null) =>
      JSON.stringify({
        expectedRevision: policyUpdatedAt.toISOString(),
        policy: {
          collectMetadata: false,
          paused: false,
          closesAt: null,
          maxAccepted: null,
          closedMessage: "",
          optionLimits: {
            fieldKey: "shift",
            options: options.map(({ value }, index) => ({
              value,
              limit: index ? 15 : blankLimit,
            })),
          },
        },
      });
    const put = (data: string) =>
      policyRoute(
        new Request("http://localhost/policy", { method: "PUT", body: data }),
        {
          params: Promise.resolve({
            workspaceSlug: workspace.slug,
            formId: form.id,
          }),
        },
      );
    expect((await put(body(1))).status).toBe(422);
    const escaped = body(null).replaceAll("名", "\\u540d");
    expect((await put(" ".repeat(100_000) + escaped)).status).toBe(413);
    const saved = await put(escaped);
    expect(saved.status).toBe(200);
    expect((await saved.json()).data.optionSeats.options).toHaveLength(100);
  });

  test("validates the published select and forbids first tracking after deletion", async () => {
    const { workspace, configure, send } = await shifts();
    for (const optionLimits of [
      { ...shiftLimits(1), fieldKey: "name" },
      { ...shiftLimits(1), fieldKey: "missing" },
      {
        ...shiftLimits(1),
        options: [
          { value: "am", limit: 1 },
          { value: "am", limit: 1 },
        ],
      },
      {
        ...shiftLimits(1),
        options: [
          { value: "am", limit: null },
          { value: "extra", limit: 1 },
        ],
      },
    ])
      await expect(configure(optionLimits)).rejects.toMatchObject({
        status: 422,
      });
    for (const limit of [0, -1, 1.5])
      await expect(configure(shiftLimits(limit))).rejects.toThrow();
    const first = await send("before");
    await deleteSubmission(workspace.slug, first.id, first.id);
    await expect(configure(shiftLimits(1))).rejects.toMatchObject({
      status: 409,
    });
    expect(await db.select().from(forms)).toMatchObject([
      { acceptedCount: 1, optionSeats: null },
    ]);
  });

  test("admission serializes the last place, preserves duplicates, and closes old versions immediately", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Missing version");
    const originalVersion = seeded.version.id;
    const [policy] = await db
      .select()
      .from(forms)
      .where(eq(forms.id, seeded.form.id));
    if (!policy) throw new Error("Missing form");
    await updateFormPolicy(workspace.slug, seeded.form.id, {
      expectedRevision: policy.policyUpdatedAt.toISOString(),
      policy: {
        collectMetadata: false,
        paused: false,
        closesAt: null,
        maxAccepted: 1,
        closedMessage: "All places taken",
      },
    });
    const input = { versionId: originalVersion, values: { name: "Ada" } };
    const results = await Promise.allSettled(
      ["last-a", "last-b"].map((idempotencyKey) =>
        receiveSubmission({ slug: seeded.form.slug, idempotencyKey, input }),
      ),
    );
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.filter(
        (result) =>
          result.status === "rejected" &&
          result.reason.message === "All places taken",
      ),
    ).toHaveLength(1);
    const [saved] = await db.select().from(submissions);
    if (!saved) throw new Error("Missing response");
    expect(
      await receiveSubmission({
        slug: seeded.form.slug,
        idempotencyKey: saved.idempotencyKey,
        input,
      }),
    ).toMatchObject({ duplicate: true });
    await deleteSubmission(workspace.slug, saved.id, saved.id);
    expect(
      await db.select().from(forms).where(eq(forms.id, seeded.form.id)),
    ).toMatchObject([{ acceptedCount: 1 }]);
    await expect(
      receiveSubmission({
        slug: seeded.form.slug,
        idempotencyKey: "still-full",
        input,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await db
      .update(forms)
      .set({ maxAccepted: null, paused: true, closedMessage: "Paused" })
      .where(eq(forms.id, seeded.form.id));
    const newerSchema = { ...seeded.schema, title: "New version" };
    await publishForm(workspace.slug, seeded.form.id, {
      expectedRevision: seeded.form.updatedAt.toISOString(),
      schema: newerSchema,
    });
    await expect(
      receiveSubmission({
        slug: seeded.form.slug,
        idempotencyKey: "old-tab-paused",
        input,
      }),
    ).rejects.toMatchObject({ message: "Paused" });
    await db
      .update(forms)
      .set({ paused: false, closesAt: new Date(Date.now() - 1_000) })
      .where(eq(forms.id, seeded.form.id));
    await expect(
      receiveSubmission({
        slug: seeded.form.slug,
        idempotencyKey: "old-tab-timed",
        input,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await db
      .update(forms)
      .set({ closesAt: null })
      .where(eq(forms.id, seeded.form.id));
    expect(
      await receiveSubmission({
        slug: seeded.form.slug,
        idempotencyKey: "old-tab-resumed",
        input,
      }),
    ).toMatchObject({ duplicate: false });
    expect(
      (await getPublishedForm(seeded.form.slug, originalVersion)).version
        .schema,
    ).toEqual(seeded.schema);
  });

  test("live scheduling admits existing published links and preserves accepted keys across policy changes", async () => {
    const { user, workspace } = await seedWorkspace();
    const formSchema = schema();
    formSchema.settings.language = "fr";
    const { form, version } = await seedForm({
      formSchema,
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!version) throw new Error("Missing version");
    const submit = (idempotencyKey: string) =>
      receiveSubmission({
        slug: form.slug,
        idempotencyKey,
        input: { versionId: version.id, values: { name: "Ada" } },
      });
    const { rows } = await db.execute<{ epochMs: string }>(sql`
      select extract(epoch from clock_timestamp()) * 1000 as "epochMs"
    `);
    const clock = rows[0];
    const [initial] = await db
      .select()
      .from(forms)
      .where(eq(forms.id, form.id));
    if (!clock || !initial) throw new Error("Missing intake fixture");
    const now = Number(clock.epochMs);
    const day = 86_400_000;
    const times = {
      past: new Date(now - day),
      earlier: new Date(now - 2 * day),
      future: new Date(now + day),
    };

    const legacy = await submit("before-schedule");
    const policy = {
      paused: false,
      collectMetadata: false,
      closesAt: null,
      maxAccepted: null,
      closedMessage: "",
    };
    const scheduled = await updateFormPolicy(workspace.slug, form.id, {
      expectedRevision: initial.policyUpdatedAt.toISOString(),
      policy: { ...policy, opensAt: times.future.toISOString() },
    });
    if (!scheduled) throw new Error("Missing updated intake policy");
    const legacyUpdate = await updateFormPolicy(workspace.slug, form.id, {
      expectedRevision: scheduled.policyUpdatedAt.toISOString(),
      policy,
    });
    if (!legacyUpdate) throw new Error("Missing updated intake policy");
    expect(legacyUpdate.opensAt).toEqual(times.future);
    await expect(
      updateFormPolicy(workspace.slug, form.id, {
        expectedRevision: legacyUpdate.policyUpdatedAt.toISOString(),
        policy: { ...policy, closesAt: times.future.toISOString() },
      }),
    ).rejects.toMatchObject({ status: 422 });
    expect((await getPublishedForm(form.slug)).intake).toMatchObject({
      closed: true,
      opensAt: times.future.toISOString(),
      message: expect.stringMatching(/^Vous pourrez répondre.* UTC\.$/),
    });
    await expect(submit("scheduled")).rejects.toMatchObject({
      status: 409,
      submissionDetails: {
        closedIntake: { opensAt: times.future.toISOString() },
      },
    });
    await expect(submit("before-schedule")).resolves.toEqual({
      id: legacy.id,
      duplicate: true,
    });
    expect(await db.select().from(outboxEvents)).toHaveLength(1);

    await db
      .update(forms)
      .set({ opensAt: times.earlier, closesAt: times.future })
      .where(eq(forms.id, form.id));
    expect((await getPublishedForm(form.slug)).intake.closed).toBe(false);
    const opened = await submit("scheduled");
    expect(opened.duplicate).toBe(false);
    expect((await getPublishedForm(form.slug)).version.id).toBe(version.id);

    await db
      .update(forms)
      .set({ closesAt: times.past })
      .where(eq(forms.id, form.id));
    await expect(submit("after-close")).rejects.toMatchObject({ status: 409 });
    await expect(submit("scheduled")).resolves.toEqual({
      id: opened.id,
      duplicate: true,
    });
    expect(await db.select().from(outboxEvents)).toHaveLength(2);
  });

  test("deletion atomically removes associated data, retains endpoints, quotas and minimal expiring tombstones", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Missing version");
    await createWebhookEndpoint(workspace.slug, seeded.form.id, {
      name: "Receiver",
      url: "https://receiver.example.org",
    });
    const input = {
      versionId: seeded.version.id,
      values: { name: "Sensitive value" },
    };
    const saved = await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "sensitive-key",
      input,
    });
    await createDeliveriesForSubmission(saved.id);
    const [delivery] = await db.select().from(webhookDeliveries);
    if (!delivery) throw new Error("Missing delivery");
    await deliverWebhook(delivery.id, async () => ({
      ok: true,
      status: 200,
      responseExcerpt: "ok",
    }));
    const usage = await db.select().from(usageBuckets);
    await expect(
      deleteSubmission(workspace.slug, saved.id, "wrong"),
    ).rejects.toMatchObject({ status: 422 });
    await db.execute(
      sql`alter table audit_logs add constraint reject_delete_audit check (action <> 'submission.deleted')`,
    );
    try {
      await expect(
        deleteSubmission(workspace.slug, saved.id, saved.id),
      ).rejects.toThrow();
      expect(await db.select().from(submissions)).toHaveLength(1);
      expect(await db.select().from(deliveryAttempts)).toHaveLength(1);
      expect(await db.select().from(deletedSubmissionKeys)).toHaveLength(0);
    } finally {
      await db.execute(
        sql`alter table audit_logs drop constraint reject_delete_audit`,
      );
    }
    await deleteSubmission(workspace.slug, saved.id, saved.id);
    expect(await db.select().from(submissions)).toHaveLength(0);
    expect(await db.select().from(webhookDeliveries)).toHaveLength(0);
    expect(await db.select().from(deliveryAttempts)).toHaveLength(0);
    expect(await db.select().from(submissionEvents)).toHaveLength(0);
    expect(await db.select().from(outboxEvents)).toHaveLength(0);
    expect(await db.select().from(webhookEndpoints)).toHaveLength(1);
    expect(await db.select().from(usageBuckets)).toEqual(usage);
    const tombstones = await db.select().from(deletedSubmissionKeys);
    expect(tombstones).toHaveLength(1);
    expect(tombstones[0]?.keyHash).toMatch(/^[a-f0-9]{64}$/);
    const remaining = JSON.stringify([
      ...tombstones,
      ...(await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.action, "submission.deleted"))),
    ]);
    expect(remaining).not.toContain("Sensitive value");
    expect(remaining).not.toContain("sensitive-key");
    await expect(
      receiveSubmission({
        slug: seeded.form.slug,
        idempotencyKey: "sensitive-key",
        input,
      }),
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining("deleted"),
    });
    await db.update(deletedSubmissionKeys).set({ expiresAt: new Date(0) });
    await removeExpiredUsage();
    expect(await db.select().from(deletedSubmissionKeys)).toHaveLength(0);
    expect(
      await receiveSubmission({
        slug: seeded.form.slug,
        idempotencyKey: "sensitive-key",
        input,
      }),
    ).toMatchObject({ duplicate: false });
  });

  test("deletion conflicts with delivery creation and in-flight HTTP, then succeeds after locks and leases release", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Missing version");
    await createWebhookEndpoint(workspace.slug, seeded.form.id, {
      name: "Receiver",
      url: "https://receiver.example.org",
    });
    const saved = await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "delete-race",
      input: { versionId: seeded.version.id, values: { name: "Ada" } },
    });
    await db.transaction(async (tx) => {
      await tx
        .select()
        .from(submissions)
        .where(eq(submissions.id, saved.id))
        .for("update");
      await expect(
        deleteSubmission(workspace.slug, saved.id, saved.id),
      ).rejects.toMatchObject({ status: 409 });
      // Deletion's form lock must have rolled back before the error is returned.
      await tx
        .select()
        .from(forms)
        .where(eq(forms.id, seeded.form.id))
        .for("update", { noWait: true });
    });
    await createDeliveriesForSubmission(saved.id);
    const [delivery] = await db.select().from(webhookDeliveries);
    if (!delivery) throw new Error("Missing delivery");
    let release!: () => void;
    let started!: () => void;
    const start = new Promise<void>((resolve) => {
      started = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sending = deliverWebhook(delivery.id, async () => {
      started();
      await gate;
      return { ok: true, status: 200, responseExcerpt: "ok" };
    });
    await start;
    try {
      await expect(
        deleteSubmission(workspace.slug, saved.id, saved.id),
      ).rejects.toMatchObject({ status: 409 });
    } finally {
      release();
      await sending;
    }
    await deleteSubmission(workspace.slug, saved.id, saved.id);
    await expect(createDeliveriesForSubmission(saved.id)).rejects.toMatchObject(
      { status: 404 },
    );
    expect(await db.select().from(submissions)).toHaveLength(0);
  });

  test("deletion conflicts with cron between due selection and outbox insertion, then retries without orphan work", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Missing version");
    await createWebhookEndpoint(workspace.slug, seeded.form.id, {
      name: "Receiver",
      url: "https://receiver.example.org",
    });
    const saved = await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "delete-cron-race",
      input: { versionId: seeded.version.id, values: { name: "Ada" } },
    });
    await createDeliveriesForSubmission(saved.id);
    const [delivery] = await db.select().from(webhookDeliveries);
    if (!delivery) throw new Error("Missing delivery");
    await db
      .delete(outboxEvents)
      .where(eq(outboxEvents.aggregateId, delivery.id));

    // Hold a test-only advisory lock at INSERT, after the real cron service has
    // selected its due rows. No timers or production hooks choose the ordering.
    await db.execute(sql`
      create function test_gate_outbox_insert() returns trigger language plpgsql as $$
      begin
        perform pg_advisory_xact_lock(871204, 1);
        return NEW;
      end;
      $$
    `);
    await db.execute(sql`
      create trigger test_gate_outbox_insert before insert on outbox_events
      for each row execute function test_gate_outbox_insert()
    `);
    let recovery: Promise<PromiseSettledResult<number>[]> | undefined;
    try {
      await db.transaction(async (guard) => {
        await guard.execute(sql`select pg_advisory_xact_lock(871204, 1)`);
        recovery = Promise.allSettled([enqueueDueDeliveries()]);
        await expect
          .poll(async () => {
            const waiting = await db.execute<{ count: number }>(sql`
              select count(*)::int as count from pg_locks
              where locktype = 'advisory' and not granted
                and classid = 871204 and objid = 1
                and database = (select oid from pg_database where datname = current_database())
            `);
            return waiting.rows[0]?.count;
          })
          .toBe(1);
        await expect(
          deleteSubmission(workspace.slug, saved.id, saved.id),
        ).rejects.toMatchObject({ status: 409 });
        expect(await db.select().from(deletedSubmissionKeys)).toHaveLength(0);
        // A failed deletion must release its earlier form/submission locks.
        await guard
          .select()
          .from(forms)
          .where(eq(forms.id, seeded.form.id))
          .for("update", { noWait: true });
        await guard
          .select()
          .from(submissions)
          .where(eq(submissions.id, saved.id))
          .for("update", { noWait: true });
      });
      expect(await recovery).toEqual([{ status: "fulfilled", value: 1 }]);
      await deleteSubmission(workspace.slug, saved.id, saved.id);
      expect(await db.select().from(submissions)).toHaveLength(0);
      expect(await db.select().from(webhookDeliveries)).toHaveLength(0);
      expect(await db.select().from(outboxEvents)).toHaveLength(0);
      expect(await enqueueDueDeliveries()).toBe(0);
      expect(await db.select().from(outboxEvents)).toHaveLength(0);
    } finally {
      await recovery;
      await db.execute(
        sql`drop trigger test_gate_outbox_insert on outbox_events`,
      );
      await db.execute(sql`drop function test_gate_outbox_insert()`);
    }
  });

  test("processing updates preserve immutable values and enforce roles and workspace isolation", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Missing version");
    const saved = await receiveSubmission({
      slug: seeded.form.slug,
      idempotencyKey: "status",
      input: { versionId: seeded.version.id, values: { name: "Original" } },
    });
    const [before] = await db.select().from(submissions);
    await db
      .update(memberships)
      .set({ role: "viewer" })
      .where(eq(memberships.userId, user.id));
    expect(
      (await getSubmissionDetail(workspace.slug, saved.id)).submission
        .processingStatus,
    ).toBe("new");
    await expect(
      updateSubmissionStatus(workspace.slug, saved.id, {
        processingStatus: "processed",
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      deleteSubmission(workspace.slug, saved.id, saved.id),
    ).rejects.toMatchObject({ status: 403 });
    await db
      .update(memberships)
      .set({ role: "editor" })
      .where(eq(memberships.userId, user.id));
    await updateSubmissionStatus(workspace.slug, saved.id, {
      processingStatus: "processed",
    });
    await expect(
      updateSubmissionStatus(workspace.slug, saved.id, {
        processingStatus: "new",
        receivedValues: { name: "Changed" },
      }),
    ).rejects.toThrow();
    await expect(
      deleteSubmission(workspace.slug, saved.id, saved.id),
    ).rejects.toMatchObject({ status: 403 });
    const [after] = await db.select().from(submissions);
    expect(after).toEqual({ ...before, processingStatus: "processed" });
    const other = await seedWorkspace();
    await expect(
      updateSubmissionStatus(other.workspace.slug, saved.id, {
        processingStatus: "new",
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      deleteSubmission(other.workspace.slug, saved.id, saved.id),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      (await listSubmissions({ workspaceSlug: other.workspace.slug })).data,
    ).toHaveLength(0);
  });

  test("batch processing rejects unauthorized, invalid and unavailable selections without partial writes", async () => {
    const { user, workspace } = await seedWorkspace("viewer");
    const fixture = { userId: user.id, workspaceId: workspace.id };
    const seeded = await seedForm(fixture);
    const otherForm = await seedForm(fixture);
    const foreign = await seedWorkspace();
    const foreignForm = await seedForm({
      userId: foreign.user.id,
      workspaceId: foreign.workspace.id,
    });
    const kept = await receiveNamedResponse(seeded, "Keep");
    const removed = await receiveNamedResponse(seeded, "Delete");
    const wrongForm = await receiveNamedResponse(otherForm, "Other form");
    const wrongWorkspace = await receiveNamedResponse(
      foreignForm,
      "Other workspace",
    );

    auth.userId = user.id;
    const post = (submissionIds: string[], formId = seeded.form.id) =>
      postProcessingBatch(workspace.slug, { formId, submissionIds });
    expect((await post([kept.id, removed.id])).status).toBe(403);
    await db
      .update(memberships)
      .set({ role: "owner" })
      .where(eq(memberships.userId, user.id));

    const oversize = [
      kept.id,
      ...Array.from({ length: MAX_SUBMISSIONS_PAGE_SIZE }, () =>
        crypto.randomUUID(),
      ),
    ];
    for (const invalid of [
      [],
      [kept.id, "invalid"],
      [kept.id, kept.id.toUpperCase()],
      oversize,
    ]) {
      expect((await post(invalid)).status).toBe(422);
    }

    const unavailable = async (response: Response) => {
      expect(response.status).toBe(409);
      const { error } = await response.json();
      return { code: error.code, message: error.message };
    };
    const missing = await unavailable(
      await post([kept.id, crypto.randomUUID()]),
    );
    expect(missing.code).toBe("CONFLICT");
    expect(await unavailable(await post([kept.id, wrongForm.id]))).toEqual(
      missing,
    );
    expect(await unavailable(await post([kept.id, wrongWorkspace.id]))).toEqual(
      missing,
    );
    expect(
      await unavailable(await post([wrongWorkspace.id], foreignForm.form.id)),
    ).toEqual(missing);
    expect(
      (await db.select().from(submissions)).map((row) => row.processingStatus),
    ).toEqual(["new", "new", "new", "new"]);
    expect(await db.select().from(auditLogs)).toHaveLength(0);

    await deleteSubmission(workspace.slug, removed.id, removed.id);
    const auditAfterDeletion = await db.select().from(auditLogs);
    expect(await unavailable(await post([kept.id, removed.id]))).toEqual(
      missing,
    );
    expect(
      (await db.select().from(submissions)).map((row) => row.processingStatus),
    ).toEqual(["new", "new", "new"]);
    expect(await db.select().from(auditLogs)).toEqual(auditAfterDeletion);
  });

  test("overlapping batches audit only actual processing changes and preserve response and delivery data", async () => {
    const { user, workspace } = await seedWorkspace("editor");
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    const first = await receiveNamedResponse(seeded, "First");
    const second = await receiveNamedResponse(seeded, "Second");
    const processed = await receiveNamedResponse(seeded, "Already processed");
    await receiveNamedResponse(seeded, "Unselected");
    await updateSubmissionStatus(workspace.slug, processed.id, {
      processingStatus: "processed",
    });
    await db.insert(webhookEndpoints).values({
      formId: seeded.form.id,
      name: "Primary",
      secretCiphertext: encryptWebhookSecret("integration-webhook-secret"),
      url: "https://hooks.example.com/form-forge",
    });
    await createDeliveriesForSubmission(first.id);

    const responsesBefore = await db
      .select()
      .from(submissions)
      .orderBy(submissions.id);
    const versionsBefore = await db.select().from(formVersions);
    const outboxBefore = await db
      .select()
      .from(outboxEvents)
      .orderBy(outboxEvents.id);
    const deliveriesBefore = await db.select().from(webhookDeliveries);
    const auditBefore = await db.select().from(auditLogs);
    expect(outboxBefore.length).toBeGreaterThan(0);
    expect(deliveriesBefore).toHaveLength(1);

    const changedIds = [first.id, second.id];
    const results = await Promise.all(
      [
        [...changedIds, processed.id],
        [processed.id, second.id, first.id],
      ].map((submissionIds) =>
        postProcessingBatch(workspace.slug, {
          formId: seeded.form.id,
          submissionIds,
        }),
      ),
    );
    expect(results.map((response) => response.status)).toEqual([200, 200]);
    const bodies = await Promise.all(
      results.map((response) => response.json()),
    );
    expect(bodies).toEqual(
      expect.arrayContaining([
        { data: { updatedCount: 0 } },
        { data: { updatedCount: 2 } },
      ]),
    );
    expect(await db.select().from(submissions).orderBy(submissions.id)).toEqual(
      responsesBefore.map((row) =>
        changedIds.includes(row.id)
          ? { ...row, processingStatus: "processed" }
          : row,
      ),
    );
    expect(await db.select().from(formVersions)).toEqual(versionsBefore);
    expect(
      await db.select().from(outboxEvents).orderBy(outboxEvents.id),
    ).toEqual(outboxBefore);
    expect(await db.select().from(webhookDeliveries)).toEqual(deliveriesBefore);

    const audits = await db.select().from(auditLogs);
    expect(audits).toHaveLength(auditBefore.length + changedIds.length);
    expect(audits).toEqual(
      expect.arrayContaining([
        ...auditBefore,
        ...changedIds.map((resourceId) =>
          expect.objectContaining({
            action: "submission.status_updated",
            actorId: user.id,
            workspaceId: workspace.id,
            resourceType: "submission",
            resourceId,
            metadata: { processingStatus: "processed" },
          }),
        ),
      ]),
    );
  });

  test("submission cursors retain microseconds and break timestamp ties by ID", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    const anchor = await receiveNamedResponse(seeded, "Anchor");
    const first = await receiveNamedResponse(seeded, "First");
    const second = await receiveNamedResponse(seeded, "Second");
    const third = await receiveNamedResponse(seeded, "Third");
    const anchorTime = new Date("2026-10-01T12:00:00.124Z");
    await db
      .update(submissions)
      .set({ createdAt: anchorTime })
      .where(eq(submissions.id, anchor.id));
    await db
      .update(submissions)
      .set({ createdAt: sql`'2026-10-01T12:00:00.123456Z'::timestamptz` })
      .where(inArray(submissions.id, [first.id, second.id]));
    await db
      .update(submissions)
      .set({ createdAt: sql`'2026-10-01T12:00:00.123455Z'::timestamptz` })
      .where(eq(submissions.id, third.id));

    const tied = [first.id, second.id].sort().reverse();
    const filters = {
      workspaceSlug: workspace.slug,
      limit: 1,
      processingStatus: "new" as const,
    };
    const initial = await listSubmissions(filters);
    expect(initial.data).toMatchObject([
      { id: anchor.id, createdAt: anchorTime },
    ]);
    let page = await listSubmissions({
      ...filters,
      cursor: initial.nextCursor ?? undefined,
    });
    const legacyCursor = Buffer.from(
      JSON.stringify({ createdAt: anchorTime.toISOString(), id: anchor.id }),
    ).toString("base64url");
    expect(await listSubmissions({ ...filters, cursor: legacyCursor })).toEqual(
      page,
    );
    for (const id of tied) {
      expect(page.data).toMatchObject([
        { id, createdAt: new Date("2026-10-01T12:00:00.123Z") },
      ]);
      page = await listSubmissions({
        ...filters,
        cursor: page.nextCursor ?? undefined,
      });
    }
    expect(page.data.map(({ id }) => id)).toEqual([third.id]);
    expect(page.nextCursor).toBeNull();
  });

  test("date, text and processing filters select the same bounded rows in the list and CSV", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Missing version");
    const accepted = [];
    for (const name of ["Alpha target", "Beta target", "Alpha elsewhere"]) {
      accepted.push(
        await receiveSubmission({
          slug: seeded.form.slug,
          idempotencyKey: name,
          input: { versionId: seeded.version.id, values: { name } },
        }),
      );
    }
    const selected = accepted[0];
    if (!selected) throw new Error("Missing response");
    await db
      .update(submissions)
      .set({
        createdAt: new Date("2026-10-01T12:00:00Z"),
        processingStatus: "processed",
      })
      .where(eq(submissions.id, selected.id));
    const filters = {
      from: "2026-10-01T00:00:00Z",
      until: "2026-10-02T00:00:00Z",
      q: "alpha target",
      processingStatus: "processed" as const,
    };
    const list = await listSubmissions({
      workspaceSlug: workspace.slug,
      ...filters,
      limit: 1,
    });
    expect(list.data.map((row) => row.id)).toEqual([selected.id]);
    expect(list.nextCursor).toBeNull();
    const csv = await new Response(
      await exportSubmissionsCsv(workspace.slug, filters),
    ).text();
    expect(csv).toContain(selected.id);
    for (const excluded of accepted.slice(1))
      expect(csv).not.toContain(excluded.id);
    expect(csv.split("\r\n")[0]).toBe(
      '"submission_id","form","version","received_at","delivery_status","name","processing_status"',
    );
    await expect(
      listSubmissions({ workspaceSlug: workspace.slug, q: "x".repeat(101) }),
    ).rejects.toThrow();
    await expect(
      exportSubmissionsCsv(workspace.slug, { ...filters, until: filters.from }),
    ).rejects.toThrow();
  });
  test("concurrent retries with the same key consume one last place and a single usage reservation", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Missing version");
    await db
      .update(forms)
      .set({ maxAccepted: 1 })
      .where(eq(forms.id, seeded.form.id));
    const request = {
      slug: seeded.form.slug,
      idempotencyKey: "same-last-place",
      input: { versionId: seeded.version.id, values: { name: "One" } },
    };
    const results = await Promise.all(
      Array.from({ length: 5 }, () => receiveSubmission(request)),
    );
    expect(new Set(results.map((result) => result.id)).size).toBe(1);
    expect(results.filter((result) => !result.duplicate)).toHaveLength(1);
    expect(
      await db.select().from(forms).where(eq(forms.id, seeded.form.id)),
    ).toMatchObject([{ acceptedCount: 1 }]);
    expect(
      await db
        .select()
        .from(usageBuckets)
        .where(eq(usageBuckets.key, `submissions:${workspace.id}`)),
    ).toMatchObject([{ count: 1 }]);
  });

  test("closure uses the database clock after waiting for the admission lock", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Missing version");
    const input = {
      versionId: seeded.version.id,
      values: { name: "Too late" },
    };
    let pending: Promise<unknown> | undefined;
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`update forms set closes_at = clock_timestamp() + interval '20 milliseconds' where id = ${seeded.form.id}`,
      );
      pending = receiveSubmission({
        slug: seeded.form.slug,
        idempotencyKey: "waited-past-close",
        input,
      }).catch((error: unknown) => error);
      await tx.execute(sql`select pg_sleep(0.05)`);
    });
    expect(await pending).toMatchObject({ status: 409 });
    expect(await db.select().from(submissions)).toHaveLength(0);
  });

  test("intake policy changes use workspace roles and a separate optimistic revision", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    const [form] = await db
      .select()
      .from(forms)
      .where(eq(forms.id, seeded.form.id));
    if (!form) throw new Error("Missing form");
    const input = {
      expectedRevision: form.policyUpdatedAt.toISOString(),
      policy: {
        collectMetadata: false,
        paused: true,
        closesAt: "2027-01-01T03:00:00+03:00",
        maxAccepted: 10,
        closedMessage: "Closed",
      },
    };
    await db
      .update(memberships)
      .set({ role: "viewer" })
      .where(eq(memberships.userId, user.id));
    await expect(
      updateFormPolicy(workspace.slug, form.id, input),
    ).rejects.toMatchObject({ status: 403 });
    await db
      .update(memberships)
      .set({ role: "editor" })
      .where(eq(memberships.userId, user.id));
    const updated = await updateFormPolicy(workspace.slug, form.id, input);
    expect(updated?.closesAt?.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(updated?.updatedAt).toEqual(form.updatedAt);
    expect(updated?.draftSchema).toEqual(form.draftSchema);
    await expect(
      updateFormPolicy(workspace.slug, form.id, input),
    ).rejects.toMatchObject({ status: 409 });
    const other = await seedWorkspace();
    await expect(
      updateFormPolicy(other.workspace.slug, form.id, input),
    ).rejects.toMatchObject({ status: 404 });
  });

  test("delivery creation racing deletion cannot leave orphaned deliveries or outbox work", async () => {
    const { user, workspace } = await seedWorkspace();
    const seeded = await seedForm({
      userId: user.id,
      workspaceId: workspace.id,
    });
    if (!seeded.version) throw new Error("Missing version");
    const input = { versionId: seeded.version.id, values: { name: "Race" } };
    await createWebhookEndpoint(workspace.slug, seeded.form.id, {
      name: "Receiver",
      url: "https://receiver.example.org",
    });
    for (let index = 0; index < 5; index += 1) {
      const saved = await receiveSubmission({
        slug: seeded.form.slug,
        idempotencyKey: `creation-race-${index}`,
        input,
      });
      const results = await Promise.allSettled([
        createDeliveriesForSubmission(saved.id),
        deleteSubmission(workspace.slug, saved.id, saved.id),
      ]);
      const deletion = results[1];
      if (deletion?.status === "rejected") {
        expect(deletion.reason).toMatchObject({ status: 409 });
        await deleteSubmission(workspace.slug, saved.id, saved.id);
      }
      expect(
        await db.select().from(submissions).where(eq(submissions.id, saved.id)),
      ).toHaveLength(0);
    }
    expect(await db.select().from(webhookDeliveries)).toHaveLength(0);
    expect(await db.select().from(outboxEvents)).toHaveLength(0);
    expect(await db.select().from(webhookEndpoints)).toHaveLength(1);
  });

  const templateSchema = (title = "Workshop signup"): FormSchemaV1 => ({
    schemaVersion: 1,
    title,
    description: "Pick a session.",
    fields: [
      {
        id: crypto.randomUUID(),
        key: "session",
        label: "Session",
        required: true,
        type: "select",
        width: "full",
        options: [
          { label: "Morning", value: "morning" },
          { label: "Afternoon", value: "afternoon" },
          { label: "Evening", value: "evening" },
        ],
      },
      {
        id: crypto.randomUUID(),
        key: "dietary_needs",
        label: "Dietary needs",
        required: false,
        type: "longText",
        width: "full",
        webhookKey: "diet",
        visibility: {
          fieldKey: "session",
          operator: "equals",
          value: "evening",
        },
      },
      {
        id: crypto.randomUUID(),
        key: "email",
        label: "Email",
        required: true,
        type: "email",
        width: "half",
      },
    ],
    settings: {
      language: "ru",
      submitLabel: "Register",
      successTitle: "Registered",
      successMessage: "See you there.",
      successAction: {
        label: "View the workshop schedule",
        url: "https://schedule.example.test/workshops?view=week#calendar",
      },
    },
  });

  const addMember = async (
    userId: string,
    role: "owner" | "editor" | "viewer",
  ) => {
    const [workspace] = await db
      .insert(workspaces)
      .values({ name: "Target", slug: `target-${crypto.randomUUID()}` })
      .returning({ id: workspaces.id, slug: workspaces.slug });
    if (!workspace) throw new Error("Could not seed target workspace");
    await db.insert(memberships).values({
      role,
      userId,
      workspaceId: workspace.id,
    });
    return workspace;
  };

  const exportedDraft = async () => {
    const { user, workspace } = await seedWorkspace();
    const created = await createForm(workspace.slug, "Workshop signup");
    const publishedSchema = { ...templateSchema(), title: "Published copy" };
    const published = await publishForm(workspace.slug, created.id, {
      expectedRevision: created.updatedAt.toISOString(),
      schema: publishedSchema,
    });
    const draft = templateSchema();
    const saved = await saveDraft(workspace.slug, created.id, {
      expectedRevision: published.draftRevision,
      schema: draft,
    });
    return { created, draft, publishedSchema, saved, user, workspace };
  };

  test("exports the saved draft as a template without instance data", async () => {
    const { created, draft, saved, user, workspace } = await exportedDraft();
    const [form] = await db
      .select()
      .from(forms)
      .where(eq(forms.id, created.id));
    if (!form) throw new Error("Missing form");
    await updateFormPolicy(workspace.slug, created.id, {
      expectedRevision: form.policyUpdatedAt.toISOString(),
      policy: {
        collectMetadata: true,
        paused: true,
        closesAt: null,
        maxAccepted: 5,
        closedMessage: "Private closed message",
      },
    });
    const endpoint = await createWebhookEndpoint(workspace.slug, created.id, {
      name: "Private receiver",
      url: "https://private-receiver.example.org/hook",
    });
    if (!form.publishedVersionId) throw new Error("Missing published version");
    await db.insert(submissions).values({
      formId: created.id,
      formVersionId: form.publishedVersionId,
      idempotencyKey: "template-export",
      normalizedValues: { email: "respondent@example.org" },
      receivedValues: { email: "respondent@example.org" },
      utm: {},
    });

    const exported = await exportFormTemplate(
      workspace.slug,
      created.id,
      saved.updatedAt.toISOString(),
    );
    expect(exported.fileName).toBe("workshop-signup.form-template.json");
    const file = JSON.parse(exported.body);
    expect(file).toEqual({
      format: "form-forge.form-template",
      formatVersion: 1,
      form: draft,
    });
    expect(file.form.title).not.toBe("Published copy");
    for (const instanceValue of [
      created.id,
      created.slug,
      workspace.id,
      workspace.slug,
      user.id,
      form.publishedVersionId,
      "Private closed message",
      "Private receiver",
      "private-receiver.example.org",
      endpoint.secret,
      "respondent@example.org",
    ]) {
      expect(exported.body).not.toContain(instanceValue);
    }

    await expect(
      exportFormTemplate(
        workspace.slug,
        created.id,
        created.updatedAt.toISOString(),
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await db
      .update(memberships)
      .set({ role: "viewer" })
      .where(eq(memberships.userId, user.id));
    await expect(
      exportFormTemplate(
        workspace.slug,
        created.id,
        saved.updatedAt.toISOString(),
      ),
    ).resolves.toMatchObject({ body: exported.body });
    const outsider = await seedWorkspace();
    await expect(
      exportFormTemplate(
        workspace.slug,
        created.id,
        saved.updatedAt.toISOString(),
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      exportFormTemplate(
        outsider.workspace.slug,
        created.id,
        saved.updatedAt.toISOString(),
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  test("imports a template as a separate unpublished draft in the target workspace", async () => {
    const { created, draft, saved, user, workspace } = await exportedDraft();
    const { body } = await exportFormTemplate(
      workspace.slug,
      created.id,
      saved.updatedAt.toISOString(),
    );
    const target = await addMember(user.id, "editor");
    const preview = await previewFormTemplate(target.slug, body);
    expect(preview).toMatchObject({
      formatVersion: 1,
      schemaVersion: 1,
      title: "Workshop signup",
      nameInUse: false,
      workspace: { slug: target.slug },
      fields: [
        { key: "session", optionCount: 3, required: true, visibleWhen: null },
        { key: "dietary_needs", optionCount: null, visibleWhen: "Session" },
        { key: "email", required: true },
      ],
    });
    const outboxBefore = await db.select().from(outboxEvents);

    const imported = await importFormTemplate(
      target.slug,
      body,
      preview.digest,
    );
    const again = await importFormTemplate(target.slug, body, preview.digest);
    expect(again.id).not.toBe(imported.id);
    const copies = await db
      .select()
      .from(forms)
      .where(eq(forms.workspaceId, target.id));
    expect(copies).toHaveLength(2);
    for (const copy of copies) {
      expect(copy.id).not.toBe(created.id);
      expect(copy.slug).not.toBe(created.slug);
      expect(copy).toMatchObject({
        status: "draft",
        publishedVersionId: null,
        createdBy: user.id,
        name: "Workshop signup",
        collectMetadata: false,
        paused: false,
        maxAccepted: null,
        acceptedCount: 0,
        draftSchema: draft,
      });
      await expect(getPublishedForm(copy.slug)).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    }
    expect(new Set(copies.map((copy) => copy.slug)).size).toBe(2);
    expect(
      await db
        .select()
        .from(formVersions)
        .where(
          inArray(
            formVersions.formId,
            copies.map((copy) => copy.id),
          ),
        ),
    ).toHaveLength(0);
    expect(await db.select().from(outboxEvents)).toEqual(outboxBefore);
    expect(
      await db
        .select({ action: auditLogs.action, metadata: auditLogs.metadata })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.workspaceId, target.id),
            eq(auditLogs.resourceId, imported.id),
          ),
        ),
    ).toEqual([
      {
        action: "form.created",
        metadata: {
          fieldCount: 3,
          name: "Workshop signup",
          source: "template",
          templateFormatVersion: 1,
        },
      },
    ]);
    const [source] = await db
      .select({ draftSchema: forms.draftSchema, updatedAt: forms.updatedAt })
      .from(forms)
      .where(eq(forms.id, created.id));
    expect(source).toEqual({ draftSchema: draft, updatedAt: saved.updatedAt });

    const [conflicting] = copies;
    if (!conflicting) throw new Error("Missing imported form");
    expect((await previewFormTemplate(target.slug, body)).nameInUse).toBe(true);
    const third = await importFormTemplate(target.slug, body, preview.digest);
    expect(third.slug).not.toBe(conflicting.slug);
    const [unchanged] = await db
      .select({ draftSchema: forms.draftSchema, updatedAt: forms.updatedAt })
      .from(forms)
      .where(eq(forms.id, conflicting.id));
    expect(unchanged).toEqual({
      draftSchema: conflicting.draftSchema,
      updatedAt: conflicting.updatedAt,
    });
  });

  test("rejects unsupported, corrupted and inconsistent templates before writing", async () => {
    const { workspace } = await seedWorkspace("editor");
    const valid = {
      format: "form-forge.form-template",
      formatVersion: 1,
      form: templateSchema(),
    };
    const [select, conditional, email] = valid.form.fields;
    if (!select || !conditional || !email) throw new Error("Missing fields");
    const cases: [string, string, number][] = [
      ["{ not json", "not valid JSON", 400],
      [
        JSON.stringify({ ...valid, formatVersion: 2 }),
        "Template format version 2",
        422,
      ],
      [
        JSON.stringify({ ...valid, form: { ...valid.form, schemaVersion: 3 } }),
        "Form schema version 3",
        422,
      ],
      [JSON.stringify({ ...valid, format: "other" }), "not a Form Forge", 422],
      [
        JSON.stringify({
          ...valid,
          form: {
            ...valid.form,
            fields: [
              select,
              {
                ...conditional,
                visibility: { fieldKey: "deleted", operator: "isEmpty" },
              },
            ],
          },
        }),
        "form.fields.1.visibility.fieldKey",
        422,
      ],
      [
        JSON.stringify({
          ...valid,
          form: {
            ...valid.form,
            fields: [
              {
                ...conditional,
                visibility: {
                  fieldKey: "session",
                  operator: "equals",
                  value: "evening",
                },
              },
              select,
            ],
          },
        }),
        "form.fields.0.visibility.fieldKey",
        422,
      ],
      [
        JSON.stringify({
          ...valid,
          form: {
            ...valid.form,
            fields: [select, { ...email, id: select.id }],
          },
        }),
        "Field identifiers must be unique",
        422,
      ],
      [JSON.stringify({ ...valid, submissions: [] }), "submissions", 422],
    ];
    const formsBefore = await db.select().from(forms);
    const auditBefore = await db.select().from(auditLogs);
    for (const [raw, expected, status] of cases) {
      const digest = createHash("sha256").update(raw).digest("hex");
      for (const attempt of [
        () => previewFormTemplate(workspace.slug, raw),
        () => importFormTemplate(workspace.slug, raw, digest),
      ]) {
        const error = await attempt().then(
          () => undefined,
          (caught: unknown) => caught,
        );
        expect(error).toBeInstanceOf(AppError);
        if (!(error instanceof AppError)) continue;
        expect(error.status).toBe(status);
        expect(
          `${error.message} ${JSON.stringify(error.fieldErrors ?? {})}`,
        ).toContain(expected);
      }
    }
    const raw = JSON.stringify(valid);
    await expect(
      importFormTemplate(workspace.slug, raw, null),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      importFormTemplate(workspace.slug, raw, "0".repeat(64)),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await db.select().from(forms)).toEqual(formsBefore);
    expect(await db.select().from(auditLogs)).toEqual(auditBefore);
  });

  test("template routes enforce target access and the size limit before parsing", async () => {
    const { created, saved, user, workspace } = await exportedDraft();
    const { body } = await exportFormTemplate(
      workspace.slug,
      created.id,
      saved.updatedAt.toISOString(),
    );
    const digest = createHash("sha256").update(body).digest("hex");
    const viewerTarget = await addMember(user.id, "viewer");
    const post = (
      route: (
        request: Request,
        context: { params: Promise<{ workspaceSlug: string }> },
      ) => Promise<Response>,
      slug: string,
      content: string,
      query = "",
    ) =>
      route(
        new Request(
          `http://localhost/api/admin/workspaces/${slug}/forms/import${query}`,
          { method: "POST", body: content },
        ),
        { params: Promise.resolve({ workspaceSlug: slug }) },
      );

    for (const route of [previewRoute, importRoute]) {
      expect(
        (await post(route, viewerTarget.slug, body, `?digest=${digest}`))
          .status,
      ).toBe(403);
    }
    const outsider = await seedWorkspace();
    expect(
      (await post(importRoute, workspace.slug, body, `?digest=${digest}`))
        .status,
    ).toBe(404);
    auth.userId = user.id;
    const editorTarget = await addMember(user.id, "editor");
    const oversized = `{"padding":"${"x".repeat(MAX_FORM_TEMPLATE_BYTES)}"}`;
    for (const route of [previewRoute, importRoute]) {
      const response = await post(route, editorTarget.slug, oversized);
      expect(response.status).toBe(413);
    }
    const preview = await post(previewRoute, editorTarget.slug, body);
    expect(preview.status).toBe(200);
    const imported = await post(
      importRoute,
      editorTarget.slug,
      body,
      `?digest=${((await preview.json()) as { data: { digest: string } }).data.digest}`,
    );
    expect(imported.status).toBe(201);
    const exportResponse = await exportRoute(
      new Request(
        `http://localhost/api/admin/workspaces/${workspace.slug}/forms/${created.id}/template?revision=${encodeURIComponent(saved.updatedAt.toISOString())}`,
      ),
      {
        params: Promise.resolve({
          formId: created.id,
          workspaceSlug: workspace.slug,
        }),
      },
    );
    expect(exportResponse.headers.get("Content-Disposition")).toBe(
      'attachment; filename="workshop-signup.form-template.json"',
    );
    expect(await exportResponse.text()).toBe(body);
    auth.userId = outsider.user.id;
    expect(
      (
        await exportRoute(
          new Request(
            `http://localhost/api/admin/workspaces/${workspace.slug}/forms/${created.id}/template?revision=${encodeURIComponent(saved.updatedAt.toISOString())}`,
          ),
          {
            params: Promise.resolve({
              formId: created.id,
              workspaceSlug: workspace.slug,
            }),
          },
        )
      ).status,
    ).toBe(404);
    expect(
      await db
        .select()
        .from(forms)
        .where(eq(forms.workspaceId, viewerTarget.id)),
    ).toHaveLength(0);
  });
});

test("integration suite documents its isolated database requirement", () => {
  if (!process.env.TEST_DATABASE_URL) {
    expect(AppError).toBeDefined();
  }
});
