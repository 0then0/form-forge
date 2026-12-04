import { getUiTranslation } from "@/lib/i18n/server";
import { Button } from "@form-forge/ui";
import Link from "next/link";

export default async function NotFoundPage() {
  const { t } = await getUiTranslation();
  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="text-center">
        <p className="text-sm font-medium text-blue-700">404</p>
        <h1 className="mt-2 text-3xl font-semibold">{t("Page not found")}</h1>
        <p className="mt-2 text-slate-600">
          {t("The resource may have moved or been archived.")}
        </p>
        <Button asChild className="mt-6">
          <Link href="/">{t("Return home")}</Link>
        </Button>
      </div>
    </main>
  );
}
