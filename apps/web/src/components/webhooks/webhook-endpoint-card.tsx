"use client";

import { useUiTranslation } from "@/lib/i18n/client";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Label,
} from "@form-forge/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { readApiData } from "@/lib/client-api";

type Endpoint = {
  enabled: boolean;
  sendCancellations: boolean;
  id: string;
  name: string;
  url: string;
};

export const WebhookEndpointCard = ({
  canManage,
  endpoint,
  formId,
  workspaceSlug,
}: {
  canManage: boolean;
  endpoint: Endpoint;
  formId: string;
  workspaceSlug: string;
}) => {
  const { t } = useUiTranslation();
  const router = useRouter();
  const [edits, setEdits] = useState<
    Partial<Pick<Endpoint, "name" | "url" | "sendCancellations">>
  >({});
  const { name, url, sendCancellations } = { ...endpoint, ...edits };
  const changes = {
    ...(name === endpoint.name ? {} : { name }),
    ...(url === endpoint.url ? {} : { url }),
    ...(sendCancellations === endpoint.sendCancellations
      ? {}
      : { sendCancellations }),
  };
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const pending = saving || refreshing;
  const [secret, setSecret] = useState<string>();
  const base = `/api/admin/workspaces/${workspaceSlug}/forms/${formId}/webhooks/${endpoint.id}`;

  const request = async (
    path: string,
    init: RequestInit,
    savedEdits = false,
  ) => {
    setSaving(true);
    setError(undefined);
    try {
      const response = await fetch(path, {
        ...init,
        headers: { "Content-Type": "application/json", ...init.headers },
      });
      const updated = await readApiData<{ secret?: string }>(
        response,
        t("Webhook update failed"),
      );
      if (updated.secret) setSecret(updated.secret);
      startTransition(() => {
        if (savedEdits) setEdits({});
        router.refresh();
      });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? t(caught.message)
          : t("Webhook update failed"),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <p className="font-medium">{endpoint.name}</p>
          <Badge tone={endpoint.enabled ? "success" : "neutral"}>
            {t(endpoint.enabled ? "enabled" : "disabled")}
          </Badge>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`endpoint-name-${endpoint.id}`}>{t("Name")}</Label>
          <Input
            id={`endpoint-name-${endpoint.id}`}
            disabled={!canManage || pending}
            value={name}
            onChange={(event) =>
              setEdits({ ...edits, name: event.target.value })
            }
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`endpoint-url-${endpoint.id}`}>
            {t("HTTPS URL")}
          </Label>
          <Input
            id={`endpoint-url-${endpoint.id}`}
            disabled={!canManage || pending}
            type="url"
            value={url}
            onChange={(event) =>
              setEdits({ ...edits, url: event.target.value })
            }
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={sendCancellations}
            disabled={!canManage || pending}
            onChange={(event) =>
              setEdits({ ...edits, sendCancellations: event.target.checked })
            }
          />
          {t("Send registration cancellations")}
        </label>
        {error ? <Alert>{error}</Alert> : null}
        {secret ? (
          <Alert tone="success">
            <p className="font-medium">{t("Copy the new secret now")}</p>
            <p className="mt-1 font-mono text-xs break-all">{secret}</p>
          </Alert>
        ) : null}
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={
                pending ||
                !name.trim() ||
                !url.trim() ||
                !Object.keys(changes).length
              }
              size="sm"
              variant="secondary"
              onClick={() =>
                void request(
                  base,
                  {
                    body: JSON.stringify(changes),
                    method: "PATCH",
                  },
                  true,
                )
              }
            >
              {t("Save")}
            </Button>
            <Button
              disabled={pending}
              size="sm"
              variant="secondary"
              onClick={() =>
                void request(base, {
                  body: JSON.stringify({ enabled: !endpoint.enabled }),
                  method: "PATCH",
                })
              }
            >
              {endpoint.enabled ? t("Disable") : t("Enable")}
            </Button>
            <Button
              disabled={pending}
              size="sm"
              variant="secondary"
              onClick={() =>
                window.confirm(
                  t(
                    "Rotate this signing secret? The old secret will stop working immediately.",
                  ),
                ) && void request(`${base}/rotate-secret`, { method: "POST" })
              }
            >
              {t("Rotate secret")}
            </Button>
            <Button
              disabled={pending}
              size="sm"
              variant="danger"
              onClick={() =>
                window.confirm(
                  t(
                    "Archive this endpoint? New submissions will no longer be sent to it.",
                  ),
                ) && void request(base, { method: "DELETE" })
              }
            >
              {t("Archive")}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
};
