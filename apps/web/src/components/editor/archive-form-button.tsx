"use client";

import { useUiTranslation } from "@/lib/i18n/client";
import { Button } from "@form-forge/ui";
import { Archive } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { readApiData } from "@/lib/client-api";

export const ArchiveFormButton = ({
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
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  const archiveForm = async () => {
    if (
      !window.confirm(
        t(
          "Archive this form? Its hosted page will stop accepting submissions.",
        ),
      )
    ) {
      return;
    }
    setPending(true);
    setError(undefined);
    try {
      const response = await fetch(
        `/api/admin/workspaces/${workspaceSlug}/forms/${formId}`,
        { method: "DELETE" },
      );
      await readApiData(response, t("Form could not be archived"));
      router.push(`/app/${workspaceSlug}/forms`);
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? t(caught.message)
          : t("Form could not be archived"),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <div>
      <Button
        disabled={disabled || pending}
        size="sm"
        variant="danger"
        onClick={() => void archiveForm()}
      >
        <Archive className="size-3.5" />{" "}
        {pending ? t("Archiving…") : t("Archive form")}
      </Button>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
};
