import type { FormLanguage } from "@form-forge/form-schema";

export const rendererMessages = {
  en: {
    selectOption: "Select an option",
    errorSummary: "Please correct the following:",
    submitting: "Submitting…",
    submissionFailed: "Your response could not be submitted",
  },
  ru: {
    selectOption: "Выберите вариант",
    errorSummary: "Исправьте ошибки:",
    submitting: "Отправка…",
    submissionFailed: "Не удалось отправить ответ. Попробуйте ещё раз.",
  },
  es: {
    selectOption: "Selecciona una opción",
    errorSummary: "Corrige los siguientes errores:",
    submitting: "Enviando…",
    submissionFailed: "No se pudo enviar tu respuesta. Inténtalo de nuevo.",
  },
  de: {
    selectOption: "Option auswählen",
    errorSummary: "Bitte korrigieren Sie folgende Fehler:",
    submitting: "Wird gesendet…",
    submissionFailed:
      "Ihre Antwort konnte nicht gesendet werden. Bitte versuchen Sie es erneut.",
  },
  fr: {
    selectOption: "Sélectionnez une option",
    errorSummary: "Corrigez les erreurs suivantes :",
    submitting: "Envoi en cours…",
    submissionFailed: "Votre réponse n’a pas pu être envoyée. Réessayez.",
  },
  ja: {
    selectOption: "選択してください",
    errorSummary: "以下の項目を修正してください。",
    submitting: "送信中…",
    submissionFailed: "回答を送信できませんでした。もう一度お試しください。",
  },
  "pt-BR": {
    selectOption: "Selecione uma opção",
    errorSummary: "Corrija os erros abaixo:",
    submitting: "Enviando…",
    submissionFailed: "Não foi possível enviar sua resposta. Tente novamente.",
  },
} satisfies Record<FormLanguage, Record<string, string>>;
