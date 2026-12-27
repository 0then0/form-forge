"use client";

import { useUiTranslation } from "@/lib/i18n/client";
import { Alert, Button, Input, Label } from "@form-forge/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { readApiData } from "@/lib/client-api";

export const SubmissionActions = ({
  workspaceSlug,
  submissionId,
  processingStatus,
  cancelled,
  occupiedCount,
  maxAccepted,
  option,
  canEdit,
  canDelete,
}: {
  workspaceSlug: string;
  submissionId: string;
  processingStatus: "new" | "processed";
  cancelled: boolean;
  occupiedCount: number;
  maxAccepted: number | null;
  option: { label: string; value: string } | null;
  canEdit: boolean;
  canDelete: boolean;
}) => {
  const { t } = useUiTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState<"delete" | "cancel" | null>(
    null,
  );
  const [confirmation, setConfirmation] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const pending = saving || refreshing;
  const [error, setError] = useState<string>();
  const mutate = async (action: "delete" | "cancel" | "process") => {
    const path = `/api/admin/workspaces/${workspaceSlug}/submissions/${submissionId}`;
    const failures = {
      cancel: "Could not cancel registration",
      delete: "Could not delete response",
      process: "Could not change processing status",
    };
    setSaving(true);
    setError(undefined);
    try {
      const response =
        action === "cancel"
          ? await fetch(`${path}/cancel`, { method: "POST" })
          : await fetch(path, {
              method: action === "delete" ? "DELETE" : "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(
                action === "delete"
                  ? { confirmation }
                  : {
                      processingStatus:
                        processingStatus === "new" ? "processed" : "new",
                    },
              ),
            });
      await readApiData(response, t(failures[action]));
      setConfirming(null);
      await queryClient.invalidateQueries({
        queryKey: ["submissions", workspaceSlug],
      });
      if (action === "delete") router.push(`/app/${workspaceSlug}/submissions`);
      startTransition(() => router.refresh());
    } catch (caught) {
      setError(
        caught instanceof Error ? t(caught.message) : t("The request failed"),
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="mt-4 space-y-3">
      <p className="text-sm">
        {t("Processing:")}{" "}
        <strong>
          {processingStatus === "new" ? t("New") : t("Processed")}
        </strong>
      </p>
      <div className="flex flex-wrap gap-3">
        {canEdit ? (
          <Button
            disabled={pending}
            variant="secondary"
            onClick={() => void mutate("process")}
          >
            {t(
              processingStatus === "new" ? "Mark as processed" : "Mark as new",
            )}
          </Button>
        ) : null}
        {canEdit && !cancelled ? (
          <Button
            variant="secondary"
            disabled={pending}
            aria-expanded={confirming === "cancel"}
            onClick={() => {
              if (confirming === "cancel") return setConfirming(null);
              setError(undefined);
              // Refresh occupancy and cancellation status together before confirming.
              startTransition(() => {
                router.refresh();
                setConfirming("cancel");
              });
            }}
          >
            {t("Cancel registration")}
          </Button>
        ) : null}
        {canDelete ? (
          <Button
            variant="danger"
            disabled={pending}
            onClick={() =>
              setConfirming(confirming === "delete" ? null : "delete")
            }
          >
            {t("Delete response")}
          </Button>
        ) : null}
      </div>
      {confirming === "cancel" && canEdit && !cancelled && !refreshing ? (
        <div className="max-w-xl space-y-3 rounded border border-slate-200 p-4 text-sm wrap-anywhere">
          <p>
            {option
              ? t("Release one place for {label} ({value}).", option)
              : t("Release one place in the form only.")}
          </p>
          <p className="font-medium">
            {t("Places taken: {count}", { count: occupiedCount })} →{" "}
            {occupiedCount - 1}
            {maxAccepted !== null ? ` / ${maxAccepted}` : null}
          </p>
          <p>
            {t(
              "Answers and delivery history will be kept. This cannot be undone.",
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger"
              disabled={pending}
              onClick={() => void mutate("cancel")}
            >
              {t("Confirm cancellation")}
            </Button>
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => setConfirming(null)}
            >
              {t("Keep registration")}
            </Button>
          </div>
        </div>
      ) : null}
      {confirming === "delete" ? (
        <div className="max-w-xl space-y-3 rounded border border-red-200 p-4">
          <p className="text-sm">
            {t(
              "Permanently deletes this response, delivery history and queued work. Backup copies and data already received by external systems must be deleted separately. Consumed quotas and form places are not returned. The idempotency key stays blocked for 30 days using only a keyed hash.",
            )}
          </p>
          <Label htmlFor="delete-response-confirmation">
            {t("Type submission ID {id} to confirm", { id: submissionId })}
          </Label>
          <Input
            id="delete-response-confirmation"
            value={confirmation}
            disabled={pending}
            onChange={(event) => setConfirmation(event.target.value)}
          />
          <Button
            variant="danger"
            disabled={pending || confirmation !== submissionId}
            onClick={() => void mutate("delete")}
          >
            {pending ? t("Deleting…") : t("Permanently delete response")}
          </Button>
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() => setConfirming(null)}
          >
            {t("Cancel")}
          </Button>
        </div>
      ) : null}
      {error ? <Alert>{error}</Alert> : null}
    </div>
  );
};
