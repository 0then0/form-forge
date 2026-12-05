import type { ZodError } from "zod";
import { createTranslator, type Translate } from "@/lib/i18n/locale";

type Draft = { fields?: Array<{ label?: unknown }> };
const propertyNames: Record<string, string> = {
  title: "form title",
  description: "help text",
  label: "field label",
  key: "field key",
  webhookKey: "webhook key",
  placeholder: "placeholder",
  type: "field type",
  width: "field width",
  submitLabel: "submit button text",
  successTitle: "success title",
  successMessage: "success message",
  "successAction.label": "next action label",
  "successAction.url": "next action URL",
  minLength: "minimum length",
  maxLength: "maximum length",
  min: "minimum value",
  max: "maximum value",
  pattern: "validation pattern",
  fieldKey: "visibility source",
  value: "comparison value",
  operator: "visibility condition",
};
const english = createTranslator({});

export const formatSchemaIssues = (
  error: ZodError,
  draft?: unknown,
  t: Translate = english,
): string[] => {
  const fields =
    typeof draft === "object" && draft !== null
      ? (draft as Draft).fields
      : undefined;
  return [
    ...new Set(
      error.issues.map((issue) => {
        const path = issue.path;
        const index =
          path[0] === "fields" && typeof path[1] === "number"
            ? path[1]
            : undefined;
        const label = index === undefined ? undefined : fields?.[index]?.label;
        const prefix =
          index === undefined
            ? ""
            : typeof label === "string" && label.trim()
              ? t("Field {number} “{label}”: ", {
                  number: index + 1,
                  label: label.trim(),
                })
              : t("Field {number}: ", { number: index + 1 });
        const property = String(path.at(-1) ?? "");
        const propertyName =
          propertyNames[`${String(path.at(-2))}.${property}`] ??
          propertyNames[property] ??
          "form setting";
        const isOption = path.includes("options");
        const optionIndex =
          isOption && typeof path[3] === "number" ? path[3] + 1 : undefined;
        const isLink = path.includes("link");
        const name = isLink
          ? property === "url"
            ? t("link URL")
            : t("link text")
          : isOption && optionIndex !== undefined
            ? t(
                property === "label"
                  ? "label for option {number}"
                  : "value for option {number}",
                { number: optionIndex },
              )
            : t(propertyName);
        let message: string;
        if (isLink && property === "url")
          message = t(
            "Enter a full http:// or https:// link without a username or password.",
          );
        else if (issue.code === "too_small") {
          message =
            issue.origin === "string"
              ? issue.minimum === 1
                ? t("Enter the {name}.", { name })
                : t("The {name} must contain at least {limit} characters.", {
                    name,
                    limit: Number(issue.minimum),
                  })
              : isOption
                ? t("Add at least one option.")
                : t("The {name} must be at least {limit}.", {
                    name,
                    limit: Number(issue.minimum),
                  });
        } else if (issue.code === "too_big") {
          message =
            issue.origin === "string"
              ? t("Use at most {limit} characters for the {name}.", {
                  name,
                  limit: Number(issue.maximum),
                })
              : property === "fields"
                ? t("A form can have at most {limit} fields.", {
                    limit: Number(issue.maximum),
                  })
                : property === "options"
                  ? t("Use at most {limit} options.", {
                      limit: Number(issue.maximum),
                    })
                  : t("The {name} must be at most {limit}.", {
                      name,
                      limit: Number(issue.maximum),
                    });
        } else if (property === "key" || property === "webhookKey") {
          message = t(
            "Use a {name} starting with a lowercase letter, with only lowercase letters, numbers and underscores.",
            { name },
          );
        } else if (issue.code === "custom") message = t(issue.message);
        else if (issue.code === "invalid_type")
          message =
            issue.expected === "number"
              ? t("Enter a valid number for the {name}.", { name })
              : t("Check the {name}.", { name });
        else if (
          issue.code === "invalid_format" &&
          ["min", "max"].includes(property)
        )
          message = t("Enter a valid date in YYYY-MM-DD format.");
        else if (property === "type" || issue.code === "invalid_union")
          message = t("Choose a supported field type.");
        else message = t("Check the {name} and try again.", { name });
        if (
          issue.code === "custom" &&
          message === issue.message &&
          !message.endsWith(".")
        )
          message += ".";
        return prefix + message;
      }),
    ),
  ];
};
