"use client";

import { useUiTranslation } from "@/lib/i18n/client";
import { SectionError } from "@/components/section-error";

export default function DeliveriesError({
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
        "Delivery state could not be loaded. Active retries continue in the background.",
      )}
      error={error}
      reset={reset}
      title={t("Deliveries unavailable")}
    />
  );
}
