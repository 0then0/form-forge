import {
  type FormSchemaV1,
  type NormalizedSubmission,
  MAX_FIELD_KEY_LENGTH,
  MAX_SELECT_OPTION_VALUE_LENGTH,
} from "@form-forge/form-schema";
import { z } from "zod";

const capacity = z.number().int().min(1).max(2_147_483_647).nullable();
const optionLimit = z
  .strictObject({
    value: z.string().min(1).max(MAX_SELECT_OPTION_VALUE_LENGTH),
    limit: capacity,
  })
  .refine(({ value, limit }) => limit === null || value.trim() !== "", {
    path: ["value"],
    message: "A blank answer cannot have a place limit.",
  });

export type OptionSeats = {
  fieldKey: string;
  options: (z.infer<typeof optionLimit> & {
    acceptedCount: number;
    occupiedCount: number;
  })[];
};

// Only visible, answered fields survive validation in receivedValues.
// Match the submitted version, never the latest label or webhook key.
export const registrationOption = (
  seats: OptionSeats | null,
  schema: FormSchemaV1,
  received: NormalizedSubmission,
) => {
  if (!seats) return;
  const field = schema.fields.find(({ key }) => key === seats.fieldKey);
  if (field?.type !== "select") return;
  return field.options.find(({ value }) => value === received[field.key]);
};

export const optionHistoryError =
  "Choose the field before the first response. Deleted answers cannot be recovered.";
export const invalidOptionsError =
  "The field or options do not match the published form. Reload before saving.";

export const invalidIntakeWindow = "Opening time must be before closing time.";

export const isValidIntakeWindow = ({
  opensAt,
  closesAt,
}: {
  opensAt?: string | null | undefined;
  closesAt: string | null;
}) => !opensAt || !closesAt || Date.parse(opensAt) < Date.parse(closesAt);

const formPolicySchema = z
  .object({
    collectMetadata: z.boolean(),
    paused: z.boolean(),
    opensAt: z.iso
      .datetime({ offset: true })
      .refine(
        (value) => !/\.\d{3}\d*[1-9]/.test(value),
        "Opening time supports millisecond precision.",
      )
      .describe("Opening time with up to millisecond precision.")
      .nullable()
      .optional(),
    closesAt: z.iso.datetime({ offset: true }).nullable(),
    maxAccepted: capacity,
    optionLimits: z
      .strictObject({
        fieldKey: z.string().min(1).max(MAX_FIELD_KEY_LENGTH),
        options: z.array(optionLimit).min(1).max(100),
      })
      .nullable()
      .optional(),
    closedMessage: z
      .string()
      .trim()
      .max(500)
      .describe(
        "Custom closed intake message. An empty string uses the published version's language.",
      ),
  })
  .strict()
  .refine(isValidIntakeWindow, {
    message: invalidIntakeWindow,
    path: ["opensAt"],
  });

export type FormPolicy = z.infer<typeof formPolicySchema>;

export const getIntakeState = (
  policy: {
    paused: boolean;
    opensAt: Date | null;
    closesAt: Date | null;
    maxAccepted: number | null;
    occupiedCount: number;
  },
  now: Date,
) => {
  if (
    policy.paused ||
    (policy.closesAt !== null && policy.closesAt <= now) ||
    (policy.maxAccepted !== null && policy.occupiedCount >= policy.maxAccepted)
  ) {
    return { status: "closed" } as const;
  }
  if (policy.opensAt !== null && now < policy.opensAt) {
    return {
      status: "scheduled",
      opensAt: policy.opensAt.toISOString(),
    } as const;
  }
  return { status: "open" } as const;
};

export const formPolicyMutationSchema = z
  .object({
    expectedRevision: z.iso.datetime(),
    policy: formPolicySchema,
  })
  .strict();
