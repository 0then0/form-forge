"use client";

import { FORM_LANGUAGES } from "@form-forge/form-schema";
import { Select } from "@form-forge/ui";
import { useRouter } from "next/navigation";

import { useUiTranslation } from "@/lib/i18n/client";
import { isUiLocale, languageNames, LOCALE_COOKIE } from "@/lib/i18n/locale";

export const LanguageSelect = () => {
  const { locale, t } = useUiTranslation();
  const router = useRouter();

  return (
    <Select
      aria-label={t("Interface language")}
      className="w-auto! max-w-full"
      value={locale}
      onChange={(event) => {
        const value = event.currentTarget.value;
        if (!isUiLocale(value)) return;
        const secure = window.location.protocol === "https:" ? "; Secure" : "";
        // biome-ignore lint/suspicious/noDocumentCookie: The locale is allowlisted and this works in browsers without the Cookie Store API.
        document.cookie = `${LOCALE_COOKIE}=${value}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
        router.refresh();
      }}
    >
      {FORM_LANGUAGES.map((language) => (
        <option key={language} value={language} lang={language}>
          {languageNames[language]}
        </option>
      ))}
    </Select>
  );
};
