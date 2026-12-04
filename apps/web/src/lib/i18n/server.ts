import { cookies, headers } from "next/headers";
import { cache } from "react";
import {
  createTranslator,
  isUiLocale,
  LOCALE_COOKIE,
  preferredLocale,
} from "./locale";

const catalogs = {
  en: async () => ({}),
  ru: async () => (await import("./messages/ru.json")).default,
  es: async () => (await import("./messages/es.json")).default,
  de: async () => (await import("./messages/de.json")).default,
  fr: async () => (await import("./messages/fr.json")).default,
  ja: async () => (await import("./messages/ja.json")).default,
  "pt-BR": async () => (await import("./messages/pt-BR.json")).default,
};

export const getUiTranslation = cache(async () => {
  const stored = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale =
    stored && isUiLocale(stored)
      ? stored
      : preferredLocale((await headers()).get("accept-language"));
  const translations = await catalogs[locale]();
  return { locale, translations, t: createTranslator(translations) };
});
