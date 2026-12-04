"use client";

import { fieldTypeLabels } from "@/lib/i18n/labels";
import type { Translate } from "@/lib/i18n/locale";
import { useUiTranslation } from "@/lib/i18n/client";
import {
  FIELD_TYPES,
  type FieldType,
  type FormField,
  type FormSchemaV1,
} from "@form-forge/form-schema";
import {
  Button,
  Card,
  CardContent,
  Input,
  Label,
  Select,
} from "@form-forge/ui";
import { Fragment } from "react";
import { SelectOptionsEditor } from "./select-options-editor";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import {
  useFieldArray,
  useWatch,
  type FieldPath,
  type UseFormReturn,
} from "react-hook-form";

import { FieldValidation } from "./field-validation";
import { VisibilityRules } from "./visibility-rules";

const makeField = (
  t: Translate,
  type: FieldType,
  existing?: FormField,
): FormField => {
  const base = {
    id: existing?.id ?? crypto.randomUUID(),
    key: existing?.key ?? `field_${crypto.randomUUID().slice(0, 6)}`,
    label: existing?.label ?? t("New field"),
    required: existing?.required ?? false,
    width: existing?.width ?? ("full" as const),
    ...(existing?.description === undefined
      ? {}
      : { description: existing.description }),
    ...(existing?.visibility === undefined
      ? {}
      : { visibility: existing.visibility }),
    ...(existing?.webhookKey === undefined
      ? {}
      : { webhookKey: existing.webhookKey }),
  };

  switch (type) {
    case "select":
      return {
        ...base,
        type,
        options: [
          { label: t("Option {number}", { number: 1 }), value: "option_1" },
        ],
      };
    case "checkbox":
    case "date":
      return { ...base, type };
    case "number":
      return { ...base, type, placeholder: "" };
    case "email":
      return { ...base, type, placeholder: "name@example.com" };
    case "longText":
    case "shortText":
      return { ...base, type, placeholder: "" };
  }
};

const path = (value: string) => value as FieldPath<FormSchemaV1>;

export const FieldsEditor = ({
  canEdit,
  form,
}: {
  canEdit: boolean;
  form: UseFormReturn<FormSchemaV1>;
}) => {
  const { t } = useUiTranslation();
  const { control, register, unregister } = form;
  const { insert, fields, move, remove, update } = useFieldArray({
    control,
    name: "fields",
    keyName: "editorKey",
  });
  const currentFields = useWatch({ control, name: "fields" });

  return (
    <>
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-semibold">{t("Fields")}</h2>
          <p className="text-sm text-slate-600">
            {t("Order fields with explicit controls.")}
          </p>
        </div>
        <Button
          disabled={!canEdit}
          size="sm"
          variant="secondary"
          onClick={() => insert(0, makeField(t, "shortText"))}
        >
          <Plus className="size-4" /> {t("Add field")}
        </Button>
      </div>

      {fields.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
          {t("Add the first field to make this draft publishable.")}
        </div>
      ) : null}

      {fields.map((field, index) => {
        const current = currentFields[index] ?? field;
        const earlierFields = currentFields.slice(0, index);
        return (
          <Fragment key={field.editorKey}>
            <Card>
              <CardContent className="space-y-4">
                <div className="flex items-center gap-2">
                  <span className="flex size-7 items-center justify-center rounded bg-slate-100 text-xs font-medium">
                    {index + 1}
                  </span>
                  <div className="ml-auto flex gap-1">
                    <Button
                      aria-label={t("Move field up")}
                      disabled={!canEdit || index === 0}
                      size="icon"
                      variant="ghost"
                      onClick={() => move(index, index - 1)}
                    >
                      <ArrowUp className="size-4" />
                    </Button>
                    <Button
                      aria-label={t("Move field down")}
                      disabled={!canEdit || index === fields.length - 1}
                      size="icon"
                      variant="ghost"
                      onClick={() => move(index, index + 1)}
                    >
                      <ArrowDown className="size-4" />
                    </Button>
                    <Button
                      aria-label={t("Remove field")}
                      disabled={!canEdit}
                      size="icon"
                      variant="ghost"
                      onClick={() => remove(index)}
                    >
                      <Trash2 className="size-4 text-red-600" />
                    </Button>
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor={`field-${index}-type`}>{t("Type")}</Label>
                    <Select
                      id={`field-${index}-type`}
                      disabled={!canEdit}
                      value={current.type}
                      onChange={(event) => {
                        unregister(path(`fields.${index}.placeholder`));
                        update(
                          index,
                          makeField(
                            t,
                            event.target.value as FieldType,
                            current,
                          ),
                        );
                      }}
                    >
                      {FIELD_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {t(fieldTypeLabels[type])}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor={`field-${index}-label`}>{t("Label")}</Label>
                    <Input
                      id={`field-${index}-label`}
                      disabled={!canEdit}
                      {...register(path(`fields.${index}.label`))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor={`field-${index}-key`}>{t("Key")}</Label>
                    <Input
                      id={`field-${index}-key`}
                      disabled={!canEdit}
                      {...register(path(`fields.${index}.key`))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor={`field-${index}-webhook`}>
                      {t("Webhook key")}
                    </Label>
                    <Input
                      id={`field-${index}-webhook`}
                      disabled={!canEdit}
                      placeholder={current.key}
                      {...register(path(`fields.${index}.webhookKey`))}
                    />
                  </div>
                  <div className="space-y-2 sm:col-span-2">
                    <Label htmlFor={`field-${index}-description`}>
                      {t("Help text")}
                    </Label>
                    <Input
                      id={`field-${index}-description`}
                      disabled={!canEdit}
                      {...register(path(`fields.${index}.description`))}
                    />
                  </div>
                  {"placeholder" in current ? (
                    <div className="space-y-2 sm:col-span-2">
                      <Label htmlFor={`field-${index}-placeholder`}>
                        {t("Placeholder")}
                      </Label>
                      <Input
                        id={`field-${index}-placeholder`}
                        disabled={!canEdit}
                        {...register(path(`fields.${index}.placeholder`))}
                      />
                    </div>
                  ) : null}
                  {current.type === "checkbox" ? (
                    <fieldset
                      className="space-y-3 sm:col-span-2"
                      disabled={!canEdit}
                    >
                      <legend className="text-sm font-medium">
                        {t("Agreement link (optional)")}
                      </legend>
                      {current.link ? (
                        <>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-2">
                              <Label htmlFor={`field-${index}-link-label`}>
                                {t("Link text")}
                              </Label>
                              <Input
                                id={`field-${index}-link-label`}
                                maxLength={120}
                                {...register(
                                  path(`fields.${index}.link.label`),
                                )}
                              />
                            </div>
                            <div className="space-y-2">
                              <Label htmlFor={`field-${index}-link-url`}>
                                {t("Link URL")}
                              </Label>
                              <Input
                                id={`field-${index}-link-url`}
                                type="url"
                                placeholder="https://example.com/terms"
                                maxLength={2048}
                                {...register(path(`fields.${index}.link.url`))}
                              />
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={!canEdit}
                            onClick={() => {
                              unregister(path(`fields.${index}.link`));
                              form.setValue(
                                path(`fields.${index}.link`),
                                undefined,
                                { shouldDirty: true },
                              );
                            }}
                          >
                            {t("Remove link")}
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!canEdit}
                          onClick={() =>
                            form.setValue(
                              path(`fields.${index}.link`),
                              { label: t("Terms of service"), url: "" },
                              { shouldDirty: true },
                            )
                          }
                        >
                          <Plus className="size-4" /> {t("Add link")}
                        </Button>
                      )}
                    </fieldset>
                  ) : null}
                  {current.type === "select" ? (
                    <SelectOptionsEditor
                      key={
                        // biome-ignore lint/suspicious/noArrayIndexKey: The nested field array must remount when its registration path changes after reordering.
                        `${field.editorKey}-${index}`
                      }
                      canEdit={canEdit}
                      form={form}
                      index={index}
                    />
                  ) : null}
                  <div className="space-y-2">
                    <Label htmlFor={`field-${index}-width`}>{t("Width")}</Label>
                    <Select
                      id={`field-${index}-width`}
                      disabled={!canEdit}
                      {...register(path(`fields.${index}.width`))}
                    >
                      <option value="full">{t("Full")}</option>
                      <option value="half">{t("Half")}</option>
                    </Select>
                  </div>
                  <label className="flex items-center gap-2 self-end py-2 text-sm font-medium">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      {...register(path(`fields.${index}.required`))}
                    />
                    {t("Required")}
                  </label>
                  <FieldValidation
                    canEdit={canEdit}
                    field={current}
                    index={index}
                    update={(nextField) => update(index, nextField)}
                  />
                </div>

                <VisibilityRules
                  canEdit={canEdit}
                  field={current}
                  sourceFields={earlierFields}
                  update={(nextField) => update(index, nextField)}
                />
              </CardContent>
            </Card>
            <div className="flex justify-center">
              <Button
                disabled={!canEdit}
                size="sm"
                variant="secondary"
                aria-label={t("Add field after field {number}", {
                  number: index + 1,
                })}
                onClick={() => insert(index + 1, makeField(t, "shortText"))}
              >
                <Plus className="size-4" /> {t("Add field")}
              </Button>
            </div>
          </Fragment>
        );
      })}
    </>
  );
};
