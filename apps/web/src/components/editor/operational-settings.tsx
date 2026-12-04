"use client";

import { useUiTranslation } from "@/lib/i18n/client";
import {
  Alert,
  Button,
  Card,
  CardContent,
  Input,
  Label,
  Textarea,
} from "@form-forge/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import {
  invalidIntakeWindow,
  isValidIntakeWindow,
  type FormPolicy,
} from "@/lib/form-policy";
import { readApiData } from "@/lib/client-api";

export const OperationalSettings = ({
  canEdit,
  formId,
  workspaceSlug,
  initialPolicy,
  initialRevision,
  acceptedCount,
}: {
  canEdit: boolean;
  formId: string;
  workspaceSlug: string;
  initialPolicy: FormPolicy;
  initialRevision: string;
  acceptedCount: number;
}) => {
  const { t } = useUiTranslation();
  const [policy, setPolicy] = useState(initialPolicy);
  const [revision, setRevision] = useState(initialRevision);
  const [saved, setSaved] = useState(false);
  const invalidWindow = !isValidIntakeWindow(policy);
  const change = (patch: Partial<FormPolicy>) => {
    setSaved(false);
    setPolicy((current) => ({ ...current, ...patch }));
  };
  const mutation = useMutation({
    mutationFn: async () =>
      readApiData<{ policyUpdatedAt: string }>(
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
              <Label htmlFor="intake-max">
                {t("Maximum accepted responses")}
              </Label>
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
              {t("Responses accepted so far: {count}.", {
                count: acceptedCount,
              })}{" "}
              {t(
                "Deletion does not free a place or return daily quota. Leave a time or the maximum blank to omit that limit.",
              )}
            </p>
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
