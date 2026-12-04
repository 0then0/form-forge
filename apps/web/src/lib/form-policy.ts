import { z } from "zod";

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
    maxAccepted: z.number().int().min(1).max(2_147_483_647).nullable(),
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
    acceptedCount: number;
  },
  now: Date,
) => {
  if (
    policy.paused ||
    (policy.closesAt !== null && policy.closesAt <= now) ||
    (policy.maxAccepted !== null && policy.acceptedCount >= policy.maxAccepted)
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
