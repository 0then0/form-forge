"use client";

import { useUiTranslation } from "@/lib/i18n/client";
import { FORM_LANGUAGES, type FormSchemaV1 } from "@form-forge/form-schema";
import {
  Button,
  Card,
  CardContent,
  Input,
  Label,
  Select,
  Textarea,
} from "@form-forge/ui";
import { useWatch, type UseFormReturn } from "react-hook-form";

import { languageNames } from "@/lib/i18n/locale";

export const FormSettings = ({
  canEdit,
  form,
}: {
  canEdit: boolean;
  form: UseFormReturn<FormSchemaV1>;
}) => {
  const { t } = useUiTranslation();
  const { control, register, setValue, unregister } = form;
  const hasSuccessAction = useWatch({
    control,
    name: "settings.successAction",
    compute: Boolean,
  });
  return (
    <Card>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="schema-title">{t("Title")}</Label>
          <Input id="schema-title" disabled={!canEdit} {...register("title")} />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="schema-description">{t("Description")}</Label>
          <Textarea
            id="schema-description"
            disabled={!canEdit}
            {...register("description")}
          />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="form-language">{t("Form language")}</Label>
          <Select
            id="form-language"
            disabled={!canEdit}
            aria-describedby="form-language-help"
            {...register("settings.language")}
          >
            {FORM_LANGUAGES.map((language) => (
              <option key={language} value={language} lang={language}>
                {languageNames[language]}
              </option>
            ))}
          </Select>
          <p id="form-language-help" className="text-sm text-slate-600">
            {t(
              "Sets the language of system controls and messages for this version. Edit the questions, hints, submit button and success text separately, including any prefilled text.",
            )}
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="submit-label">{t("Submit button")}</Label>
          <Input
            id="submit-label"
            disabled={!canEdit}
            {...register("settings.submitLabel")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="success-title">{t("Success title")}</Label>
          <Input
            id="success-title"
            disabled={!canEdit}
            {...register("settings.successTitle")}
          />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="success-message">{t("Success message")}</Label>
          <Textarea
            id="success-message"
            disabled={!canEdit}
            {...register("settings.successMessage")}
          />
        </div>
        <fieldset className="space-y-3 sm:col-span-2" disabled={!canEdit}>
          <legend className="text-sm font-medium">
            {t("Next action (optional)")}
          </legend>
          {hasSuccessAction ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="success-action-label">
                    {t("Next action label")}
                  </Label>
                  <Input
                    id="success-action-label"
                    maxLength={120}
                    required
                    {...register("settings.successAction.label")}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="success-action-url">
                    {t("Next action URL")}
                  </Label>
                  <Input
                    id="success-action-url"
                    type="url"
                    maxLength={2048}
                    required
                    aria-describedby="success-action-url-help"
                    {...register("settings.successAction.url")}
                  />
                  <p
                    id="success-action-url-help"
                    className="text-sm text-slate-600"
                  >
                    {t(
                      "Enter a full https:// URL without a username or password.",
                    )}
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => unregister("settings.successAction")}
              >
                {t("Remove next action")}
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setValue(
                  "settings.successAction",
                  { label: "", url: "" },
                  { shouldDirty: true },
                )
              }
            >
              {t("Add next action")}
            </Button>
          )}
        </fieldset>
      </CardContent>
    </Card>
  );
};
