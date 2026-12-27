import "server-only";

import {
  formSchemaV1Schema,
  normalizeSubmission,
  submissionRequestSchema,
  type FormSchemaV1,
  type NormalizedSubmission,
  type SubmissionRequest,
} from "@form-forge/form-schema";
import { and, count, eq, gt, isNull, sql } from "drizzle-orm";
import { createHmac } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { db } from "@/db/client";
import {
  deletedSubmissionKeys,
  forms,
  formVersions,
  outboxEvents,
  submissionEvents,
  submissions,
  webhookEndpoints,
} from "@/db/schema";
import { env } from "@/env";
import { AppError, notFoundError } from "@/lib/errors";
import {
  MAX_DAILY_SUBMISSIONS,
  MAX_DAILY_DELIVERIES,
} from "@/lib/usage-policy";
import { consumeUsage, consumeSubmissionRate } from "./usage";
import {
  getIntakeState,
  registrationOption,
  type OptionSeats,
} from "@/lib/form-policy";
import {
  formatIntakeOpening,
  getPublicFormMessages,
} from "@/lib/public-form-messages";
import { hashDeletedSubmissionKey } from "@/lib/deleted-submission-key";

const hashFingerprint = (value: string): string =>
  createHmac("sha256", env.FINGERPRINT_SECRET).update(value).digest("hex");

const getFullOptions = (seats: OptionSeats | null, schema: FormSchemaV1) => {
  if (!seats) return;
  const field = schema.fields.find(({ key }) => key === seats.fieldKey);
  if (field?.type !== "select") return;
  const full = new Set(
    seats.options
      .filter(
        ({ limit, occupiedCount }) => limit !== null && occupiedCount >= limit,
      )
      .map(({ value }) => value),
  );
  return {
    fieldKey: field.key,
    values: field.options
      .map(({ value }) => value)
      .filter((value) => full.has(value)),
  };
};

// Only called with the locked form and the submitted version's validated field keys.
const reserveOption = (
  seats: OptionSeats | null,
  schema: FormSchemaV1,
  received: NormalizedSubmission,
) => {
  if (!seats) return;
  const option = registrationOption(seats, schema, received);
  if (!option) return;
  const { value } = option;
  const fullOptions = getFullOptions(seats, schema);
  if (!fullOptions) return;
  if (fullOptions.values.includes(value)) {
    const message = "This option is full. Choose another option.";
    throw new AppError(
      "OPTION_FULL",
      message,
      409,
      {
        [seats.fieldKey]: [message],
      },
      undefined,
      { fullOptions },
    );
  }
  // New and unlimited values also need a lifetime count for later policy edits.
  const selected = seats.options.find((option) => option.value === value);
  if (selected) {
    selected.acceptedCount++;
    selected.occupiedCount++;
  } else
    seats.options.push({
      value,
      limit: null,
      acceptedCount: 1,
      occupiedCount: 1,
    });
  return seats;
};

export const getPublishedForm = async (slug: string, versionId?: string) => {
  const [form] = await db
    .select({
      paused: forms.paused,
      opensAt: forms.opensAt,
      closesAt: forms.closesAt,
      maxAccepted: forms.maxAccepted,
      occupiedCount: forms.occupiedCount,
      optionSeats: forms.optionSeats,
      closedMessage: forms.closedMessage,
      collectMetadata: forms.collectMetadata,
      id: forms.id,
      name: forms.name,
      publishedVersionId: forms.publishedVersionId,
      slug: forms.slug,
      status: forms.status,
      epochMs: sql`extract(epoch from statement_timestamp()) * 1000`.mapWith(
        Number,
      ),
    })
    .from(forms)
    .where(eq(forms.slug, slug))
    .limit(1);
  if (form?.status !== "published" || !form.publishedVersionId) {
    throw notFoundError("Published form not found");
  }

  const requestedVersionId = versionId ?? form.publishedVersionId;
  const [version] = await db
    .select({
      id: formVersions.id,
      publishedAt: formVersions.publishedAt,
      schema: formVersions.schema,
      versionNumber: formVersions.versionNumber,
    })
    .from(formVersions)
    .where(
      and(
        eq(formVersions.id, requestedVersionId),
        eq(formVersions.formId, form.id),
      ),
    )
    .limit(1);
  if (!version) throw notFoundError("Published form version not found");
  const schema = formSchemaV1Schema.parse(version.schema);
  const intake = getIntakeState(form, new Date(form.epochMs));
  const fullOptions = getFullOptions(form.optionSeats, schema);

  return {
    form: {
      id: form.id,
      name: form.name,
      slug: form.slug,
      collectMetadata: form.collectMetadata,
    },
    intake: {
      ...(fullOptions ? { fullOptions } : {}),
      closed: intake.status !== "open",
      opensAt: form.opensAt?.toISOString() ?? null,
      closesAt: form.closesAt?.toISOString() ?? null,
      message:
        intake.status === "scheduled"
          ? formatIntakeOpening(intake.opensAt, schema.settings.language)
          : form.closedMessage ||
            getPublicFormMessages(schema.settings.language).closed,
    },
    version: { ...version, schema },
  };
};

const enforceSubmissionRate = async (
  executor: Pick<typeof db, "select">,
  formId: string,
  fingerprintHash: string | null,
) => {
  if (!fingerprintHash) return;
  const since = new Date(Date.now() - 10 * 60 * 1_000);
  const [result] = await executor
    .select({ value: count() })
    .from(submissions)
    .where(
      and(
        eq(submissions.formId, formId),
        eq(submissions.fingerprintHash, fingerprintHash),
        gt(submissions.createdAt, since),
      ),
    );
  if ((result?.value ?? 0) >= 20) {
    throw new AppError(
      "RATE_LIMITED",
      "Too many submissions. Please try again later.",
      429,
    );
  }
};

export const receiveSubmission = async ({
  fallbackFingerprint,
  idempotencyKey,
  input,
  slug,
  userAgent,
}: {
  fallbackFingerprint?: string;
  idempotencyKey: string;
  input: SubmissionRequest;
  slug: string;
  userAgent?: string;
}) => {
  const parsedInput = submissionRequestSchema.parse(input);
  const published = await getPublishedForm(slug, parsedInput.versionId);
  const normalized = normalizeSubmission(
    published.version.schema,
    parsedInput.values,
  );
  if (!normalized.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      "One or more fields are invalid",
      422,
      Object.fromEntries(
        normalized.errors.map((error) => [error.field, [error.message]]),
      ),
      undefined,
      {
        fieldIssues: Object.fromEntries(
          normalized.errors.map(({ field, issue }) => [field, [issue]]),
        ),
      },
    );
  }

  // Prefer the proxy-provided address. visitorId is only a fallback because it
  // is controlled by the public client and can be rotated by a caller.
  const fingerprintSource =
    fallbackFingerprint ?? parsedInput.context?.visitorId;
  const fingerprintHash = fingerprintSource
    ? hashFingerprint(fingerprintSource)
    : null;

  const utm = Object.fromEntries(
    Object.entries(parsedInput.context?.utm ?? {}).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );

  return db.transaction(async (tx) => {
    const [activeForm] = await tx
      .select()
      .from(forms)
      .where(eq(forms.id, published.form.id))
      .limit(1)
      .for("update");
    if (activeForm?.status !== "published") {
      throw notFoundError("Published form not found");
    }

    const [deleted] = await tx
      .select({ keyHash: deletedSubmissionKeys.keyHash })
      .from(deletedSubmissionKeys)
      .where(
        and(
          eq(deletedSubmissionKeys.formId, published.form.id),
          eq(
            deletedSubmissionKeys.keyHash,
            hashDeletedSubmissionKey(published.form.id, idempotencyKey),
          ),
          gt(deletedSubmissionKeys.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (deleted)
      throw new AppError(
        "CONFLICT",
        "This submission was deleted. Its idempotency key cannot be reused for 30 days.",
        409,
      );

    const [existingSubmission] = await tx
      .select({
        formVersionId: submissions.formVersionId,
        id: submissions.id,
        receivedValues: submissions.receivedValues,
      })
      .from(submissions)
      .where(
        and(
          eq(submissions.formId, published.form.id),
          eq(submissions.idempotencyKey, idempotencyKey),
        ),
      )
      .limit(1);
    if (existingSubmission) {
      if (
        existingSubmission.formVersionId !== published.version.id ||
        !isDeepStrictEqual(
          existingSubmission.receivedValues,
          normalized.receivedValues,
        )
      ) {
        throw new AppError(
          "CONFLICT",
          "This idempotency key was already used for a different submission",
          409,
        );
      }
      return { id: existingSubmission.id, duplicate: true };
    }

    // The form row lock serializes admission with policy changes and deletion.
    // Idempotent successes above remain successful even when intake has closed.
    const { rows } = await tx.execute<{ epochMs: string }>(
      sql`select extract(epoch from clock_timestamp()) * 1000 as "epochMs"`,
    );
    const clock = rows[0];
    if (!clock) throw new Error("PostgreSQL did not return the admission time");
    const intake = getIntakeState(activeForm, new Date(Number(clock.epochMs)));
    if (intake.status === "scheduled") {
      throw new AppError(
        "CONFLICT",
        formatIntakeOpening(
          intake.opensAt,
          published.version.schema.settings.language,
        ),
        409,
        undefined,
        undefined,
        { closedIntake: { customMessage: null, opensAt: intake.opensAt } },
      );
    }
    if (intake.status === "closed") {
      throw new AppError(
        "CONFLICT",
        activeForm.closedMessage || getPublicFormMessages().closed,
        409,
        undefined,
        undefined,
        { closedIntake: { customMessage: activeForm.closedMessage || null } },
      );
    }

    const optionSeats = reserveOption(
      activeForm.optionSeats,
      published.version.schema,
      normalized.receivedValues,
    );
    if (activeForm.collectMetadata) {
      await enforceSubmissionRate(tx, published.form.id, fingerprintHash);
    }
    if (fingerprintSource)
      await consumeSubmissionRate(tx, published.form.id, fingerprintSource);

    const endpointIds = await tx
      .select({ id: webhookEndpoints.id })
      .from(webhookEndpoints)
      .where(
        and(
          eq(webhookEndpoints.formId, published.form.id),
          eq(webhookEndpoints.enabled, true),
          isNull(webhookEndpoints.archivedAt),
        ),
      );
    await consumeUsage(
      tx,
      `submissions:${activeForm.workspaceId}`,
      MAX_DAILY_SUBMISSIONS,
      86_400,
    );
    await consumeUsage(
      tx,
      `deliveries:${activeForm.workspaceId}`,
      MAX_DAILY_DELIVERIES,
      86_400,
      endpointIds.length,
    );

    const [created] = await tx
      .insert(submissions)
      .values({
        deliveryStatus: "pending",
        fingerprintHash: activeForm.collectMetadata ? fingerprintHash : null,
        formId: published.form.id,
        formVersionId: published.version.id,
        idempotencyKey,
        normalizedValues: normalized.normalizedValues,
        receivedValues: normalized.receivedValues,
        referrer: activeForm.collectMetadata
          ? parsedInput.context?.referrer?.slice(0, 2_000)
          : null,
        userAgent: activeForm.collectMetadata
          ? userAgent?.slice(0, 1_000)
          : null,
        utm: activeForm.collectMetadata ? utm : {},
      })
      .onConflictDoNothing({
        target: [submissions.formId, submissions.idempotencyKey],
      })
      .returning({ id: submissions.id });

    if (!created) {
      const [existing] = await tx
        .select({
          formVersionId: submissions.formVersionId,
          id: submissions.id,
          receivedValues: submissions.receivedValues,
        })
        .from(submissions)
        .where(
          and(
            eq(submissions.formId, published.form.id),
            eq(submissions.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1);
      if (!existing)
        throw new Error("Idempotent submission could not be found");
      if (
        existing.formVersionId !== published.version.id ||
        !isDeepStrictEqual(existing.receivedValues, normalized.receivedValues)
      ) {
        throw new AppError(
          "CONFLICT",
          "This idempotency key was already used for a different submission",
          409,
        );
      }
      return { id: existing.id, duplicate: true };
    }

    await tx
      .update(forms)
      .set({
        acceptedCount: sql`${forms.acceptedCount} + 1`,
        occupiedCount: sql`${forms.occupiedCount} + 1`,
        optionSeats,
      })
      .where(eq(forms.id, published.form.id));
    await tx.insert(submissionEvents).values({
      data: { formVersionId: published.version.id },
      submissionId: created.id,
      type: "submission.received",
    });
    await tx.insert(outboxEvents).values({
      aggregateId: created.id,
      payload: {
        endpointIds: endpointIds.map((endpoint) => endpoint.id),
        submissionId: created.id,
      },
      type: "submission.received",
    });

    return { id: created.id, duplicate: false };
  });
};
