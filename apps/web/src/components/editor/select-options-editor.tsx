"use client";

import { useUiTranslation } from "@/lib/i18n/client";
import {
  MAX_SELECT_OPTION_VALUE_LENGTH,
  type FormSchemaV1,
} from "@form-forge/form-schema";
import { Button, Input, Label } from "@form-forge/ui";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useFieldArray, useWatch, type UseFormReturn } from "react-hook-form";

export const SelectOptionsEditor = ({
  canEdit,
  form,
  index,
}: {
  canEdit: boolean;
  form: UseFormReturn<FormSchemaV1>;
  index: number;
}) => {
  const { t } = useUiTranslation();
  const name = `fields.${index}.options` as const;
  const { fields, append, remove, move } = useFieldArray({
    control: form.control,
    name,
  });
  const options = useWatch({ control: form.control, name }) ?? [];
  const prefillName = `fields.${index}.allowPrefill` as const;
  const allowPrefill = useWatch({ control: form.control, name: prefillName });
  const errors = options.map((option) =>
    !option.label.trim() || !option.value.trim()
      ? t("Enter a label and value for every option.")
      : options.filter((item) => item.value === option.value).length > 1
        ? t("Each option must have a unique value.")
        : undefined,
  );
  return (
    <fieldset className="space-y-3 sm:col-span-2" disabled={!canEdit}>
      <legend className="text-sm font-medium">{t("Options")}</legend>
      <p className="text-xs text-slate-500">
        {t(
          "Labels appear in the form. Values are saved in submissions and sent to webhooks.",
        )}
      </p>
      {fields.map((option, optionIndex) => (
        <div key={option.id} className="space-y-1">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-32 flex-1 space-y-1">
              <Label htmlFor={`${name}-${optionIndex}-label`}>
                {t("Option {number} label", { number: optionIndex + 1 })}
              </Label>
              <Input
                id={`${name}-${optionIndex}-label`}
                maxLength={120}
                aria-invalid={!!errors[optionIndex]}
                {...form.register(`${name}.${optionIndex}.label`)}
              />
            </div>
            <div className="min-w-32 flex-1 space-y-1">
              <Label htmlFor={`${name}-${optionIndex}-value`}>
                {t("Option {number} value", { number: optionIndex + 1 })}
              </Label>
              <Input
                id={`${name}-${optionIndex}-value`}
                maxLength={MAX_SELECT_OPTION_VALUE_LENGTH}
                aria-invalid={!!errors[optionIndex]}
                {...form.register(`${name}.${optionIndex}.value`)}
              />
            </div>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t("Move option {number} up", {
                number: optionIndex + 1,
              })}
              disabled={!canEdit || optionIndex === 0}
              onClick={() => move(optionIndex, optionIndex - 1)}
            >
              <ArrowUp className="size-4" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t("Move option {number} down", {
                number: optionIndex + 1,
              })}
              disabled={!canEdit || optionIndex === fields.length - 1}
              onClick={() => move(optionIndex, optionIndex + 1)}
            >
              <ArrowDown className="size-4" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t("Remove option {number}", {
                number: optionIndex + 1,
              })}
              disabled={!canEdit}
              onClick={() => remove(optionIndex)}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
          {errors[optionIndex] ? (
            <p role="alert" className="text-xs text-red-700">
              {errors[optionIndex]}
            </p>
          ) : null}
        </div>
      ))}
      {fields.length === 0 ? (
        <p role="alert" className="text-xs text-red-700">
          {t("Add at least one option.")}
        </p>
      ) : null}
      <Button
        size="sm"
        variant="secondary"
        disabled={!canEdit || fields.length >= 100}
        onClick={() => {
          let next = fields.length + 1;
          while (options.some((option) => option.value === `option_${next}`))
            next++;
          append({
            label: t("Option {number}", { number: next }),
            value: `option_${next}`,
          });
        }}
      >
        <Plus className="size-4" /> {t("Add option")}
      </Button>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm font-medium">
          <Input
            type="checkbox"
            checked={allowPrefill === true}
            aria-describedby={`${name}-prefill-help`}
            onChange={(event) =>
              form.setValue(prefillName, event.currentTarget.checked, {
                shouldDirty: true,
              })
            }
          />
          {t("Allow prefilling from a link")}
        </label>
        <p id={`${name}-prefill-help`} className="text-xs text-slate-500">
          {t(
            "Use public option values such as meeting names. The field must be visible when the form opens.",
          )}
        </p>
      </div>
    </fieldset>
  );
};
