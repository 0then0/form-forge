import { getUiTranslation } from "@/lib/i18n/server";
import { canEdit, requireWorkspace } from "@/auth/permissions";
import { SubmissionsTable } from "@/components/submissions/submissions-table";
import { listActiveForms } from "@/services/forms";

export default async function SubmissionsPage({
  params,
}: {
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { t } = await getUiTranslation();
  const { workspaceSlug } = await params;
  const [workspace, forms] = await Promise.all([
    requireWorkspace(workspaceSlug),
    listActiveForms(workspaceSlug),
  ]);
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("Submissions")}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {t("Version-aware responses and their aggregate delivery status.")}
        </p>
      </div>
      <SubmissionsTable
        key={workspaceSlug}
        canEdit={canEdit(workspace.role)}
        forms={forms.map((form) => ({ id: form.id, name: form.name }))}
        workspaceSlug={workspaceSlug}
      />
    </div>
  );
}
