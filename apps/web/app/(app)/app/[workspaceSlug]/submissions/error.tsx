"use client";

import { useUiTranslation } from "@/lib/i18n/client";
import { SectionError } from "@/components/section-error";

export default function SubmissionsError({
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
        "Submission data could not be loaded. No records were changed.",
      )}
      error={error}
      reset={reset}
      title={t("Submissions unavailable")}
    />
  );
}
