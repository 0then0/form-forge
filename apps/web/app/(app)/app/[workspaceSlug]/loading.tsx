import { getUiTranslation } from "@/lib/i18n/server";
import { Skeleton } from "@form-forge/ui";

export default async function WorkspaceLoading() {
  const { t } = await getUiTranslation();
  return (
    <div
      className="space-y-4"
      aria-label={t("Loading workspace")}
      role="status"
    >
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-16" />
      <Skeleton className="h-16" />
      <Skeleton className="h-16" />
    </div>
  );
}
