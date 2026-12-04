import type { FieldType } from "@form-forge/form-schema";

export const fieldTypeLabels = {
  checkbox: "Checkbox",
  date: "Date",
  email: "Email",
  longText: "Long text",
  number: "Number",
  select: "Select",
  shortText: "Short text",
} satisfies Record<FieldType, string>;
