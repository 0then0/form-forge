import type { Metadata } from "next";
import type { ReactNode } from "react";

import { UiTranslationProvider } from "@/lib/i18n/client";
import { getUiTranslation } from "@/lib/i18n/server";
import { THEME_STORAGE_KEY } from "@/lib/theme";
import "./globals.css";

export const generateMetadata = async (): Promise<Metadata> => {
  const { t } = await getUiTranslation();
  return {
    applicationName: "Form Forge",
    title: { default: "Form Forge", template: "%s · Form Forge" },
    description: t(
      "Create forms, collect responses, and send them to your tools with webhooks.",
    ),
  };
};

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { locale, translations } = await getUiTranslation();
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <script
          async
          blocking="render"
          data-storage-key={THEME_STORAGE_KEY}
          id="theme-initializer"
          src="/theme-initializer.js"
        />
      </head>
      <body>
        <UiTranslationProvider locale={locale} translations={translations}>
          {children}
        </UiTranslationProvider>
      </body>
    </html>
  );
}
