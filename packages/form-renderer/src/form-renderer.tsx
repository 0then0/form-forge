"use client";

import {
  DEFAULT_FORM_LANGUAGE,
  MAX_EMAIL_LENGTH,
  MAX_LONG_TEXT_LENGTH,
  MAX_SHORT_TEXT_LENGTH,
  formatSubmissionIssue,
  getVisibleFields,
  isSafeHttpUrl,
  normalizeSubmission,
  sanitizePartialAnswers,
  type FormField,
  type FormSchemaV1,
  type NormalizedSubmission,
} from "@form-forge/form-schema";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch, type FieldErrors } from "react-hook-form";

import { defaultRendererComponents } from "./default-components";
import { rendererMessages } from "./messages";
import type { RendererComponents } from "./types";

type FormValues = Record<string, string | number | boolean>;

export type FormRendererProps = {
  schema: FormSchemaV1;
  onSubmit: (values: NormalizedSubmission) => Promise<void> | void;
  components?: Partial<RendererComponents>;
  disabled?: boolean;
  initialSelect?: { fieldKey: string; value: string } | undefined;
  unavailableOptions?:
    | {
        fieldKey: string;
        values: string[];
        label: string;
        message: string;
        rejection?: string;
      }
    | undefined;
  restoreAnswers?: { revision: string; answers: unknown } | undefined;
  onAnswersChange?: ((answers: NormalizedSubmission) => void) | undefined;
  onRestoreResult?: ((result: { droppedKeys: string[] }) => void) | undefined;
};

// onSubmit can supply text that has already been prepared for respondents.
export class FormSubmissionError extends Error {
  constructor(
    message: string,
    readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

const getFieldError = (
  errors: FieldErrors<FormValues>,
  key: string,
): string | undefined => {
  const message = errors[key]?.message;
  return typeof message === "string" ? message : undefined;
};

const getServerFieldErrors = (
  error: unknown,
): Record<string, string[]> | undefined => {
  if (typeof error !== "object" || error === null || !("fieldErrors" in error))
    return undefined;
  const fieldErrors = error.fieldErrors;
  if (typeof fieldErrors !== "object" || fieldErrors === null) return undefined;
  return Object.fromEntries(
    Object.entries(fieldErrors).filter(
      (entry): entry is [string, string[]] =>
        Array.isArray(entry[1]) &&
        entry[1].length > 0 &&
        entry[1].every((message) => typeof message === "string"),
    ),
  );
};

export const FormRenderer = ({
  components,
  disabled = false,
  initialSelect,
  unavailableOptions,
  onSubmit,
  onAnswersChange,
  onRestoreResult,
  restoreAnswers,
  schema,
}: FormRendererProps) => {
  const language = schema.settings.language ?? DEFAULT_FORM_LANGUAGE;
  const messages = rendererMessages[language];
  const ui = useMemo(
    () => ({ ...defaultRendererComponents, ...components }),
    [components],
  );
  const [prefill] = useState(initialSelect);
  const [serverError, setServerError] = useState<string>();
  const {
    clearErrors,
    control,
    formState: { errors, isSubmitting },
    getValues,
    handleSubmit,
    register,
    reset,
    setError,
    setValue,
  } = useForm<FormValues>({
    defaultValues: prefill ? { [prefill.fieldKey]: prefill.value } : {},
    mode: "all",
    shouldUnregister: true,
    resolver: (values) => {
      const result = normalizeSubmission(schema, values);
      return result.success
        ? { errors: {}, values }
        : {
            errors: Object.fromEntries(
              result.errors.map(({ field, issue }) => [
                field,
                {
                  type: "validate",
                  message: formatSubmissionIssue(issue, language),
                },
              ]),
            ),
            values: {},
          };
    },
  });
  const watched = useWatch({ control });
  const visibleFields = getVisibleFields(schema, watched);
  const restoredRevision = useRef<string | undefined>(undefined);
  const lastObservedAnswers = useRef<string | undefined>(undefined);
  const restoring = useRef(false);

  useEffect(() => {
    // Seed the first render, then keep only the live answer. Resume and
    // conditional unmounts can clear it without reviving a default.
    if (prefill) reset({}, { keepValues: true });
  }, [prefill, reset]);

  useEffect(() => {
    if (
      restoreAnswers &&
      restoredRevision.current !== restoreAnswers.revision
    ) {
      restoredRevision.current = restoreAnswers.revision;
      const result = sanitizePartialAnswers(schema, restoreAnswers.answers);
      // Keep the original empty defaults. Restored values must not become field
      // defaults that reappear after shouldUnregister removes a hidden control.
      reset({}, { keepDefaultValues: true, keepFieldsRef: true });
      for (const [key, value] of Object.entries(result.answers))
        setValue(key, value);
      setServerError(undefined);
      restoring.current = true;
      onRestoreResult?.({ droppedKeys: result.droppedKeys });
    }

    // Read the live selection after restoration, without changing a frozen retry.
    if (!unavailableOptions) return;
    const { fieldKey, values, message } = unavailableOptions;
    const selected = getValues(fieldKey);
    if (typeof selected === "string" && values.includes(selected)) {
      setServerError(undefined);
      setValue(fieldKey, "");
      setError(fieldKey, { type: "server", message });
    } else if (unavailableOptions.rejection) {
      setServerError(unavailableOptions.rejection);
    }
  }, [
    getValues,
    onRestoreResult,
    reset,
    restoreAnswers,
    schema,
    setError,
    setValue,
    unavailableOptions,
  ]);

  useEffect(() => {
    if (restoring.current) {
      restoring.current = false;
      return;
    }
    const { answers } = sanitizePartialAnswers(schema, watched);
    const serialized = JSON.stringify(answers);
    if (serialized === lastObservedAnswers.current) return;
    lastObservedAnswers.current = serialized;
    onAnswersChange?.(answers);
  }, [onAnswersChange, schema, watched]);

  const submit = handleSubmit(async (values) => {
    clearErrors();
    setServerError(undefined);
    const normalized = normalizeSubmission(schema, values);
    if (!normalized.success) {
      for (const error of normalized.errors) {
        setError(error.field, {
          message: formatSubmissionIssue(error.issue, language),
          type: "validate",
        });
      }
      return;
    }

    try {
      await onSubmit(normalized.receivedValues);
    } catch (error) {
      const fieldErrors = getServerFieldErrors(error) ?? {};
      const summary: string[] = [];
      for (const [field, fieldMessages] of Object.entries(fieldErrors)) {
        if (visibleFields.some(({ key }) => key === field)) {
          setError(field, {
            message: fieldMessages.join(". "),
            type: "server",
          });
        } else {
          summary.push(...fieldMessages);
        }
      }
      if (summary.length) {
        setServerError(summary.join(". "));
      } else if (Object.keys(fieldErrors).length === 0) {
        setServerError(
          error instanceof FormSubmissionError
            ? error.message
            : messages.submissionFailed,
        );
      }
    }
  });

  const errorMessages = Object.values(errors)
    .map((error) => error?.message)
    .filter((message): message is string => typeof message === "string");
  if (serverError !== undefined) errorMessages.unshift(serverError);

  return (
    <form lang={language} onSubmit={(event) => void submit(event)} noValidate>
      <ui.ErrorSummary errors={errorMessages} heading={messages.errorSummary} />
      <div data-form-fields>
        {visibleFields.map((field) => {
          const value = watched[field.key];
          return (
            <RenderedField
              key={field.id}
              components={ui}
              defaultSelectValue={
                field.key === prefill?.fieldKey && typeof value === "string"
                  ? value
                  : undefined
              }
              disabled={disabled || isSubmitting}
              error={getFieldError(errors, field.key)}
              field={field}
              unavailable={
                unavailableOptions?.fieldKey === field.key
                  ? unavailableOptions
                  : undefined
              }
              register={register}
              selectOption={messages.selectOption}
            />
          );
        })}
      </div>
      <ui.SubmitButton type="submit" disabled={disabled || isSubmitting}>
        {isSubmitting ? messages.submitting : schema.settings.submitLabel}
      </ui.SubmitButton>
    </form>
  );
};

type RenderedFieldProps = {
  components: RendererComponents;
  defaultSelectValue?: string | undefined;
  disabled: boolean;
  error?: string | undefined;
  field: FormField;
  unavailable: FormRendererProps["unavailableOptions"];
  register: ReturnType<typeof useForm<FormValues>>["register"];
  selectOption: string;
};

const RenderedField = ({
  components,
  defaultSelectValue,
  disabled,
  error,
  field,
  unavailable,
  register,
  selectOption,
}: RenderedFieldProps) => {
  const describedBy = [
    field.description === undefined ? undefined : `${field.id}-description`,
    error === undefined ? undefined : `${field.id}-error`,
    field.type === "checkbox" && field.link && isSafeHttpUrl(field.link.url)
      ? `${field.id}-link`
      : undefined,
  ]
    .filter(Boolean)
    .join(" ");
  const common = {
    "aria-describedby": describedBy || undefined,
    "aria-invalid": error === undefined ? undefined : true,
    "aria-required": field.required,
    disabled,
    id: field.id,
  };

  const registration = register(field.key);
  let control: React.ReactNode;
  switch (field.type) {
    case "longText":
      control = (
        <components.Textarea
          {...common}
          maxLength={Math.min(
            field.validation?.maxLength ?? MAX_LONG_TEXT_LENGTH,
            MAX_LONG_TEXT_LENGTH,
          )}
          placeholder={field.placeholder}
          {...registration}
        />
      );
      break;
    case "select":
      control = (
        <components.Select
          {...common}
          {...registration}
          defaultValue={defaultSelectValue}
        >
          <option value="">{field.placeholder ?? selectOption}</option>
          {field.options.map((option) => {
            const full = unavailable?.values.includes(option.value);
            return (
              <option key={option.value} value={option.value} disabled={full}>
                {option.label}
                {full ? ` (${unavailable?.label})` : ""}
              </option>
            );
          })}
        </components.Select>
      );
      break;
    case "checkbox":
      control = (
        <components.Input {...common} type="checkbox" {...registration} />
      );
      break;
    case "number":
      control = (
        <components.Input
          {...common}
          type="text"
          inputMode="decimal"
          placeholder={field.placeholder}
          {...registration}
        />
      );
      break;
    case "date":
      control = (
        <components.Input
          {...common}
          type="date"
          min={field.validation?.min}
          max={field.validation?.max}
          {...registration}
          onChange={(event) =>
            void registration.onChange({
              type: "change",
              target: {
                name: field.key,
                value: event.currentTarget.validity.badInput
                  ? "invalid-date"
                  : event.currentTarget.value,
              },
            })
          }
        />
      );
      break;
    case "email":
      control = (
        <components.Input
          {...common}
          type="email"
          autoComplete="email"
          maxLength={MAX_EMAIL_LENGTH}
          placeholder={field.placeholder}
          {...registration}
        />
      );
      break;
    case "shortText":
      control = (
        <components.Input
          {...common}
          type="text"
          maxLength={Math.min(
            field.validation?.maxLength ?? MAX_SHORT_TEXT_LENGTH,
            MAX_SHORT_TEXT_LENGTH,
          )}
          placeholder={field.placeholder}
          {...registration}
        />
      );
      break;
  }

  return (
    <components.FieldShell field={field} error={error}>
      {control}
    </components.FieldShell>
  );
};
