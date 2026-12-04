"use client";

import {
  DEFAULT_FORM_LANGUAGE,
  type FormLanguage,
} from "@form-forge/form-schema";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { createTranslator, type Translate, type Translations } from "./locale";

const UiTranslation = createContext<{ locale: FormLanguage; t: Translate }>({
  locale: DEFAULT_FORM_LANGUAGE,
  t: createTranslator({}),
});

export const UiTranslationProvider = ({
  locale,
  translations,
  children,
}: {
  locale: FormLanguage;
  translations: Translations;
  children: ReactNode;
}) => {
  const value = useMemo(
    () => ({ locale, t: createTranslator(translations) }),
    [locale, translations],
  );
  return (
    <UiTranslation.Provider value={value}>{children}</UiTranslation.Provider>
  );
};

export const useUiTranslation = () => useContext(UiTranslation);
