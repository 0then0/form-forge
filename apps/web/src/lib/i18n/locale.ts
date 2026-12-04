import {
  DEFAULT_FORM_LANGUAGE,
  FORM_LANGUAGES,
  type FormLanguage,
} from "@form-forge/form-schema";

export const LOCALE_COOKIE = "form-forge-locale";

export const languageNames: Record<FormLanguage, string> = {
  en: "English",
  ru: "Русский",
  es: "Español",
  de: "Deutsch",
  fr: "Français",
  ja: "日本語",
  "pt-BR": "Português (Brasil)",
};

export const isUiLocale = (value: string): value is FormLanguage =>
  FORM_LANGUAGES.some((locale) => locale === value);

export const preferredLocale = (header: string | null): FormLanguage => {
  const preferences = (header ?? "")
    .toLowerCase()
    .split(",")
    .map((item) => {
      const [tag, weight] = item.trim().split(/\s*;\s*q=/);
      return { tag: tag?.split("-")[0], quality: Number(weight ?? 1) };
    })
    .filter(({ quality }) => quality > 0 && quality <= 1)
    .sort((left, right) => right.quality - left.quality);

  for (const { tag } of preferences) {
    if (tag === "pt") return "pt-BR";
    if (tag && isUiLocale(tag)) return tag;
  }
  return DEFAULT_FORM_LANGUAGE;
};

type MessageValues = Readonly<Record<string, string | number>>;
export type Translations = Readonly<Record<string, string>>;
export type Translate = (message: string, values?: MessageValues) => string;

export const createTranslator =
  (translations: Translations): Translate =>
  (message, values) => {
    const pattern = Object.hasOwn(translations, message)
      ? (translations[message] ?? message)
      : message;
    return values
      ? pattern.replace(/\{(\w+)\}/g, (match, key: string) =>
          String(values[key] ?? match),
        )
      : pattern;
  };
