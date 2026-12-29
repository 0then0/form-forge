"use client";

import { useUiTranslation } from "@/lib/i18n/client";
import { Alert, Button, Input, Label } from "@form-forge/ui";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { readApiData } from "@/lib/client-api";

export const CreateWebhookForm = ({
  disabled,
  formId,
  workspaceSlug,
}: {
  disabled: boolean;
  formId: string;
  workspaceSlug: string;
}) => {
  const { t } = useUiTranslation();
  const router = useRouter();
  const [sendCancellations, setSendCancellations] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState<string>();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError(undefined);
    setSecret(undefined);
    try {
      const response = await fetch(
        `/api/admin/workspaces/${workspaceSlug}/forms/${formId}/webhooks`,
        {
          body: JSON.stringify({ name, sendCancellations, url }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        },
      );
      const created = await readApiData<{ secret: string }>(
        response,
        t("Could not create endpoint"),
      );
      setSecret(created.secret);
      setSendCancellations(false);
      setName("");
      setUrl("");
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? t(caught.message)
          : t("Could not create endpoint"),
      );
    } finally {
      setPending(false);
    }
  };

  if (disabled) {
    return (
      <Alert tone="info">
        {t("Only workspace owners can create webhook endpoints.")}
      </Alert>
    );
  }

  return (
    <form className="space-y-4" onSubmit={(event) => void submit(event)}>
      <div className="space-y-2">
        <Label htmlFor="endpoint-name">{t("Endpoint name")}</Label>
        <Input
          id="endpoint-name"
          maxLength={120}
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="endpoint-url">{t("HTTPS URL")}</Label>
        <Input
          id="endpoint-url"
          placeholder="https://example.com/webhooks/form-forge"
          required
          type="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={sendCancellations}
          disabled={pending}
          onChange={(event) => setSendCancellations(event.target.checked)}
        />
        {t("Send registration cancellations")}
      </label>
      {error ? <Alert>{error}</Alert> : null}
      {secret ? (
        <Alert tone="success">
          <p className="font-medium">{t("Copy the signing secret now")}</p>
          <p className="mt-1 font-mono text-xs break-all">{secret}</p>
          <p className="mt-2 text-xs">{t("It will not be shown again.")}</p>
        </Alert>
      ) : null}
      <Button type="submit" disabled={pending || !name.trim() || !url.trim()}>
        {pending ? t("Creating…") : t("Create endpoint")}
      </Button>
    </form>
  );
};
