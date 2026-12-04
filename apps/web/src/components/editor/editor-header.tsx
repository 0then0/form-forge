"use client";

import { useUiTranslation } from "@/lib/i18n/client";
import { Badge, Button } from "@form-forge/ui";
import { Eye, Save, Send, Webhook } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export const EditorHeader = ({
  canPublish,
  canSave,
  dirty,
  exportButton,
  formId,
  onPublish,
  onSave,
  publicSlug,
  published,
  publishing,
  saving,
  title,
  workspaceSlug,
}: {
  canPublish: boolean;
  canSave: boolean;
  dirty: boolean;
  exportButton: ReactNode;
  formId: string;
  onPublish: () => void;
  onSave: () => void;
  publicSlug: string;
  published: boolean;
  publishing: boolean;
  saving: boolean;
  title: string;
  workspaceSlug: string;
}) => {
  const { t } = useUiTranslation();
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <Badge tone={published ? "success" : "neutral"}>
            {published ? "published" : "draft"}
          </Badge>
          {dirty ? <Badge tone="warning">{t("unsaved")}</Badge> : null}
        </div>
        <p className="mt-1 text-sm text-slate-600">/f/{publicSlug}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="secondary">
          <Link href={`/app/${workspaceSlug}/forms/${formId}/webhooks`}>
            <Webhook className="size-4" /> {t("Webhooks")}
          </Link>
        </Button>
        {published ? (
          <Button asChild variant="secondary">
            <a href={`/f/${publicSlug}`} target="_blank" rel="noreferrer">
              <Eye className="size-4" /> {t("Open form")}
            </a>
          </Button>
        ) : null}
        {exportButton}
        <Button disabled={!canSave} variant="secondary" onClick={onSave}>
          <Save className="size-4" />
          {saving ? t("Saving…") : t("Save draft")}
        </Button>
        <Button disabled={!canPublish} onClick={onPublish}>
          <Send className="size-4" />
          {publishing ? t("Publishing…") : t("Publish")}
        </Button>
      </div>
    </div>
  );
};
