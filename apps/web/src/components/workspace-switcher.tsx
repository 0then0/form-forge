"use client";

import { useUiTranslation } from "@/lib/i18n/client";
import { Select } from "@form-forge/ui";
import { useRouter } from "next/navigation";

import { confirmClientNavigation } from "./editor/use-unsaved-changes-warning";

type Workspace = { name: string; slug: string };

export const WorkspaceSwitcher = ({
  currentSlug,
  workspaces,
}: {
  currentSlug: string;
  workspaces: Workspace[];
}) => {
  const { t } = useUiTranslation();
  const router = useRouter();

  return (
    <Select
      aria-label={t("Workspace")}
      className="h-9 min-w-0 py-1"
      value={currentSlug}
      onChange={(event) => {
        if (confirmClientNavigation()) {
          router.push(`/app/${event.target.value}/forms`);
        }
      }}
    >
      {workspaces.map((workspace) => (
        <option key={workspace.slug} value={workspace.slug}>
          {workspace.name}
        </option>
      ))}
    </Select>
  );
};
