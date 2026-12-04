"use client";

import * as Sentry from "@sentry/nextjs";
import type { FormLanguage } from "@form-forge/form-schema";
import { useEffect, useSyncExternalStore } from "react";
import { isUiLocale, LOCALE_COOKIE, preferredLocale } from "@/lib/i18n/locale";

const messages: Record<FormLanguage, readonly [string, string]> = {
  en: [
    "Form Forge could not load",
    "Refresh the page. If the problem continues, contact the workspace owner.",
  ],
  ru: [
    "Не удалось загрузить Form Forge",
    "Обновите страницу. Если ошибка повторится, свяжитесь с владельцем рабочего пространства.",
  ],
  es: [
    "No se pudo cargar Form Forge",
    "Recarga la página. Si el problema continúa, contacta con el propietario del espacio.",
  ],
  de: [
    "Form Forge konnte nicht geladen werden",
    "Laden Sie die Seite neu. Wenn das Problem anhält, wenden Sie sich an den Eigentümer des Arbeitsbereichs.",
  ],
  fr: [
    "Impossible de charger Form Forge",
    "Rechargez la page. Si le problème persiste, contactez le propriétaire de l’espace.",
  ],
  ja: [
    "Form Forgeを読み込めませんでした",
    "ページを再読み込みしてください。問題が続く場合はワークスペースのオーナーに連絡してください。",
  ],
  "pt-BR": [
    "Não foi possível carregar o Form Forge",
    "Recarregue a página. Se o problema persistir, entre em contato com o proprietário do espaço.",
  ],
};

const subscribe = () => () => {};
const browserLocale = (): FormLanguage => {
  const stored = document.cookie
    .split("; ")
    .find((entry) => entry.startsWith(`${LOCALE_COOKIE}=`))
    ?.split("=")[1];
  return stored && isUiLocale(stored)
    ? stored
    : preferredLocale(navigator.languages.join(","));
};

export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  const locale = useSyncExternalStore(
    subscribe,
    browserLocale,
    () => "en" as const,
  );
  const [title, description] = messages[locale];
  return (
    <html lang={locale}>
      <body>
        <main
          style={{
            fontFamily: "system-ui",
            padding: "4rem",
            textAlign: "center",
          }}
        >
          <h1>{title}</h1>
          <p>{description}</p>
        </main>
      </body>
    </html>
  );
}
