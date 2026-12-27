"use client";

import { useUiTranslation } from "@/lib/i18n/client";
import type { SelectField } from "@form-forge/form-schema";
import {
  Alert,
  Button,
  Card,
  CardContent,
  Input,
  Label,
  Select,
  Textarea,
} from "@form-forge/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import {
  invalidIntakeWindow,
  isValidIntakeWindow,
  optionHistoryError,
  type OptionSeats,
  type FormPolicy,
} from "@/lib/form-policy";
import { readApiData } from "@/lib/client-api";

type SeatCounts = {
  acceptedCount: number;
  occupiedCount: number;
  optionSeats: OptionSeats | null;
};

export const OperationalSettings = ({
  canEdit,
  formId,
  workspaceSlug,
  initialPolicy,
  initialRevision,
  acceptedCount: initialCount,
  occupiedCount: initialOccupied,
  optionSeats: initialSeats,
  selectFields,
}: SeatCounts & {
  canEdit: boolean;
  formId: string;
  workspaceSlug: string;
  initialPolicy: FormPolicy;
  initialRevision: string;
  selectFields: SelectField[];
}) => {
  const { t } = useUiTranslation();
  const [policy, setPolicy] = useState(initialPolicy);
  const [revision, setRevision] = useState(initialRevision);
  const [saved, setSaved] = useState(false);
  const [counts, setCounts] = useState<SeatCounts>();
  // Between two admissions only cancellations can change occupancy.
  const { acceptedCount, occupiedCount, optionSeats } =
    counts &&
    (counts.acceptedCount > initialCount ||
      (counts.acceptedCount === initialCount &&
        counts.occupiedCount <= initialOccupied))
      ? counts
      : {
          acceptedCount: initialCount,
          occupiedCount: initialOccupied,
          optionSeats: initialSeats,
        };
  const invalidWindow = !isValidIntakeWindow(policy);
  const change = (patch: Partial<FormPolicy>) => {
    setSaved(false);
    setPolicy((current) => ({ ...current, ...patch }));
  };
  const mutation = useMutation({
    mutationFn: async () =>
      readApiData<SeatCounts & { policyUpdatedAt: string }>(
        await fetch(
          `/api/admin/workspaces/${workspaceSlug}/forms/${formId}/policy`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ policy, expectedRevision: revision }),
          },
        ),
        t("Could not save intake settings"),
      ),
    onSuccess: (result) => {
      setRevision(result.policyUpdatedAt);
      setCounts({
        acceptedCount: result.acceptedCount,
        occupiedCount: result.occupiedCount,
        optionSeats: result.optionSeats,
      });
      setPolicy((current) => ({ ...current, optionLimits: undefined }));
      setSaved(true);
    },
  });
  return (
    <Card className="mb-6">
      <CardContent>
        <h2 className="mb-2 font-semibold">{t("Intake and privacy")}</h2>
        <p className="mb-4 text-sm text-slate-600">
          {t(
            "Applies immediately to every published version, including already-open forms. These settings do not publish a new version.",
          )}
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!invalidWindow) mutation.mutate();
          }}
        >
          <fieldset
            disabled={!canEdit || mutation.isPending}
            className="grid gap-4 sm:grid-cols-2"
          >
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={policy.paused}
                onChange={(event) => change({ paused: event.target.checked })}
              />{" "}
              {t("Pause responses")}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={policy.collectMetadata}
                onChange={(event) =>
                  change({ collectMetadata: event.target.checked })
                }
              />{" "}
              {t("Collect optional source metadata")}
            </label>
            <p className="text-sm text-slate-600 sm:col-span-2">
              {t(
                "Metadata includes a persistent visitor ID fingerprint, UTM, referrer and user agent. Disabled by default for new forms. Existing forms retain their previous setting; changing it does not erase saved data. Short-lived abuse protection continues without this metadata.",
              )}
            </p>
            <div className="space-y-2">
              <Label htmlFor="intake-open">{t("Opening time (UTC)")}</Label>
              <Input
                id="intake-open"
                type="datetime-local"
                step="0.001"
                aria-invalid={invalidWindow || undefined}
                aria-describedby={
                  invalidWindow ? "intake-window-error" : undefined
                }
                value={policy.opensAt?.slice(0, -1) ?? ""}
                onChange={(event) =>
                  change({
                    opensAt: event.target.value
                      ? new Date(`${event.target.value}Z`).toISOString()
                      : null,
                  })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="intake-close">{t("Closing time (UTC)")}</Label>
              <Input
                id="intake-close"
                type="datetime-local"
                step="1"
                value={policy.closesAt?.slice(0, 19) ?? ""}
                onChange={(event) =>
                  change({
                    closesAt: event.target.value
                      ? new Date(`${event.target.value}Z`).toISOString()
                      : null,
                  })
                }
              />
            </div>
            {invalidWindow ? (
              <p
                id="intake-window-error"
                className="text-sm text-red-700 sm:col-span-2"
              >
                {t(invalidIntakeWindow)}
              </p>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="intake-max">{t("Maximum places")}</Label>
              <Input
                id="intake-max"
                type="number"
                min="1"
                max="2147483647"
                value={policy.maxAccepted ?? ""}
                onChange={(event) =>
                  change({
                    maxAccepted: event.target.value
                      ? Number(event.target.value)
                      : null,
                  })
                }
              />
            </div>
            <p className="text-sm text-slate-600 sm:col-span-2">
              {t("Places taken: {count}", { count: occupiedCount })} ·{" "}
              {t("Responses accepted so far: {count}.", {
                count: acceptedCount,
              })}{" "}
              {t(
                "Deletion does not free a place or return daily quota. Leave a time or the maximum blank to omit that limit.",
              )}
            </p>
            <OptionLimits
              fields={selectFields}
              seats={optionSeats}
              locked={acceptedCount > 0}
              edited={policy.optionLimits}
              onChange={(optionLimits) => change({ optionLimits })}
            />
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="intake-message">
                {t("Closed intake message")}
              </Label>
              <Textarea
                id="intake-message"
                maxLength={500}
                aria-describedby="intake-message-help"
                value={policy.closedMessage}
                onChange={(event) =>
                  change({ closedMessage: event.target.value })
                }
              />
              <p id="intake-message-help" className="text-sm text-slate-600">
                {t(
                  "Leave blank to show the default message in the published form's language.",
                )}
              </p>
            </div>
            {canEdit ? (
              <Button type="submit" className="w-fit" disabled={invalidWindow}>
                {mutation.isPending ? t("Saving…") : t("Save intake settings")}
              </Button>
            ) : null}
          </fieldset>
          {mutation.error ? (
            <Alert className="mt-3">{t(mutation.error.message)}</Alert>
          ) : null}
          {saved ? (
            <p role="status" className="mt-3 text-sm">
              {t("Intake settings saved")}
            </p>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
};

const OptionLimits = ({
  fields,
  seats,
  locked,
  edited,
  onChange,
}: {
  fields: SelectField[];
  seats: OptionSeats | null;
  locked: boolean;
  edited: FormPolicy["optionLimits"];
  onChange: (limits: FormPolicy["optionLimits"]) => void;
}) => {
  const { t } = useUiTranslation();
  const current = edited === undefined ? seats : edited;
  const field = fields.find(({ key }) => key === current?.fieldKey);
  const options = field?.options.map(({ value, label }) => ({
    value,
    label,
    limit: current?.options.find((item) => item.value === value)?.limit ?? null,
    occupiedCount:
      seats?.fieldKey === field.key
        ? (seats.options.find((item) => item.value === value)?.occupiedCount ??
          0)
        : 0,
  }));
  return (
    <div className="grid min-w-0 gap-3 sm:col-span-2 sm:grid-cols-2">
      <div className="min-w-0 space-y-2 sm:col-span-2">
        <Label htmlFor="option-field">{t("Limit places by option")}</Label>
        <Select
          id="option-field"
          aria-describedby="option-help"
          disabled={locked || (!fields.length && !current)}
          value={current?.fieldKey ?? ""}
          onChange={(event) => {
            const selected = fields.find(
              ({ key }) => key === event.target.value,
            );
            onChange(
              selected
                ? {
                    fieldKey: selected.key,
                    options: selected.options.map(({ value }) => ({
                      value,
                      limit: null,
                    })),
                  }
                : null,
            );
          }}
        >
          <option value="">{t("No field selected")}</option>
          {current && !field ? (
            <option value={current.fieldKey}>{current.fieldKey}</option>
          ) : null}
          {fields.map(({ key, label }) => (
            <option key={key} value={key}>
              {label} ({key})
            </option>
          ))}
        </Select>
        <p id="option-help" className="text-sm text-slate-600">
          {t(optionHistoryError)}{" "}
          {field
            ? t("Leave a limit blank for unlimited places. Counting continues.")
            : null}
          {!fields.length || (current && !field)
            ? t("Publish a dropdown field to set limits for its options.")
            : null}
        </p>
      </div>
      {field &&
        options?.map((option, index) => (
          <div key={option.value} className="min-w-0 space-y-2 wrap-anywhere">
            <Label htmlFor={`option-limit-${index}`}>
              {option.label} ({option.value})
            </Label>
            <Input
              type="number"
              min="1"
              max="2147483647"
              step="1"
              id={`option-limit-${index}`}
              disabled={!option.value.trim()}
              aria-describedby={`option-count-${index}`}
              value={option.limit ?? ""}
              onChange={(event) => {
                const next = event.target.value
                  ? event.target.valueAsNumber
                  : null;
                onChange({
                  fieldKey: field.key,
                  options: options.map(({ value, limit }) => ({
                    value,
                    limit: value === option.value ? next : limit,
                  })),
                });
              }}
            />
            <p className="text-sm text-slate-600" id={`option-count-${index}`}>
              {option.value.trim()
                ? t("Places taken: {count}", { count: option.occupiedCount })
                : t("Enter a label and value for every option.")}
            </p>
          </div>
        ))}
    </div>
  );
};
