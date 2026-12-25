import { MAX_FIELD_KEY_LENGTH } from "@form-forge/form-schema";
import { z } from "zod";

export const MAX_SUBMISSIONS_PAGE_SIZE = 100;

export const submissionFilterSchema = z
  .object({
    deliveryStatus: z
      .enum(["pending", "processing", "succeeded", "failed"])
      .optional(),
    processingStatus: z.enum(["new", "processed"]).optional(),
    formId: z.uuid().optional(),
    from: z.iso.datetime({ offset: true }).optional(),
    until: z.iso.datetime({ offset: true }).optional(),
    q: z.string().trim().min(2).max(100).optional(),
  })
  .refine(
    (value) =>
      !value.from ||
      !value.until ||
      new Date(value.from) < new Date(value.until),
    {
      message: "The start must be before the end of the date range",
      path: ["until"],
    },
  );

export const submissionListQuerySchema = submissionFilterSchema.safeExtend({
  cursor: z.string().max(500).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_SUBMISSIONS_PAGE_SIZE)
    .optional(),
});

export const MAX_VISIBLE_ANSWERS = 20;
const systemColumns = z.enum([
  "formName",
  "versionNumber",
  "normalizedValues",
  "processingStatus",
  "deliveryStatus",
  "createdAt",
]);

export const submissionExportQuerySchema = submissionFilterSchema
  .safeExtend({
    mode: z.literal("visible").optional(),
    columns: z
      .array(
        z.union([
          systemColumns,
          z
            .string()
            .regex(/^value:[a-z][a-z0-9_]*$/)
            .max(6 + MAX_FIELD_KEY_LENGTH),
        ]),
      )
      .min(1)
      .max(systemColumns.options.length + MAX_VISIBLE_ANSWERS)
      .refine(
        (columns) => new Set(columns).size === columns.length,
        "Duplicate columns",
      )
      .refine(
        (columns) =>
          columns.filter((column) => column.startsWith("value:")).length <=
          MAX_VISIBLE_ANSWERS,
        "Too many answer columns",
      )
      .meta({ uniqueItems: true })
      .optional(),
  })
  .refine(
    ({ mode, columns, formId }) =>
      (mode === undefined && columns === undefined) ||
      (mode === "visible" && columns !== undefined && formId !== undefined),
    "Visible column export requires one form and a column selection",
  );

export type SubmissionExportQuery = z.infer<typeof submissionExportQuerySchema>;
export type SubmissionFilters = z.infer<typeof submissionFilterSchema>;
