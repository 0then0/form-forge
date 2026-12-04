"use client";

import { useUiTranslation } from "@/lib/i18n/client";
import { SectionError } from "@/components/section-error";

export default function FormEditorError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { t } = useUiTranslation();
  return (
    <SectionError
      description={t(
        "The editor or schema preview could not be loaded. Your last saved draft is unchanged.",
      )}
      error={error}
      reset={reset}
      title={t("Form editor unavailable")}
    />
  );
}
