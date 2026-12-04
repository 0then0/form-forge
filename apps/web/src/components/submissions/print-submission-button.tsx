"use client";

import { useUiTranslation } from "@/lib/i18n/client";
import { Button } from "@form-forge/ui";

export const PrintSubmissionButton = () => {
  const { t } = useUiTranslation();
  return (
    <Button size="sm" variant="secondary" onClick={() => window.print()}>
      {t("Print / Save as PDF")}
    </Button>
  );
};
