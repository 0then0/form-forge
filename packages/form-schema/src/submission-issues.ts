import { z } from "zod";

import { DEFAULT_FORM_LANGUAGE, type FormLanguage } from "./types";

const simpleCode = z.enum([
  "REQUIRED",
  "EXPECTED_TEXT",
  "INVALID_FORMAT",
  "INVALID_EMAIL",
  "INVALID_NUMBER",
  "INVALID_OPTION",
  "EXPECTED_CHECKBOX",
  "MUST_BE_CHECKED",
  "INVALID_DATE",
  "UNKNOWN_FIELD",
]);
const numericCode = z.enum([
  "MIN_LENGTH",
  "MAX_LENGTH",
  "MIN_NUMBER",
  "MAX_NUMBER",
  "MAX_FIELDS",
  "MAX_TOTAL_LENGTH",
]);
const dateCode = z.enum(["MIN_DATE", "MAX_DATE"]);

const submissionIssueSchema = z.discriminatedUnion("code", [
  z.strictObject({ code: simpleCode }),
  z.strictObject({
    code: numericCode,
    params: z.strictObject({ limit: z.number() }),
  }),
  z.strictObject({
    code: dateCode,
    params: z.strictObject({ date: z.iso.date() }),
  }),
]);

export const submissionFieldIssuesSchema = z.record(
  z.string(),
  z.array(submissionIssueSchema).min(1),
);
export type SubmissionIssue = z.infer<typeof submissionIssueSchema>;

type IssueMessages = Record<z.infer<typeof simpleCode>, string> &
  Record<z.infer<typeof numericCode>, (limit: number) => string> &
  Record<z.infer<typeof dateCode>, (date: string) => string>;

const russianDate = (date: string) => date.split("-").reverse().join(".");

const messages: Record<FormLanguage, IssueMessages> = {
  en: {
    REQUIRED: "This field is required",
    EXPECTED_TEXT: "Expected text",
    INVALID_FORMAT: "Invalid format",
    INVALID_EMAIL: "Enter a valid email address",
    INVALID_NUMBER: "Enter a valid number",
    INVALID_OPTION: "Select a valid option",
    EXPECTED_CHECKBOX: "Expected a checkbox value",
    MUST_BE_CHECKED: "This field must be checked",
    INVALID_DATE: "Enter a valid date",
    UNKNOWN_FIELD: "Unknown field",
    MIN_LENGTH: (limit) => `Must contain at least ${limit} characters`,
    MAX_LENGTH: (limit) => `Must contain at most ${limit} characters`,
    MIN_NUMBER: (limit) => `Must be at least ${limit}`,
    MAX_NUMBER: (limit) => `Must be at most ${limit}`,
    MAX_FIELDS: (limit) => `A submission can contain at most ${limit} fields`,
    MAX_TOTAL_LENGTH: (limit) =>
      `Submission text can contain at most ${limit} characters`,
    MIN_DATE: (date) => `Date must be on or after ${date}`,
    MAX_DATE: (date) => `Date must be on or before ${date}`,
  },
  ru: {
    REQUIRED: "Заполните это поле",
    EXPECTED_TEXT: "Введите текст",
    INVALID_FORMAT: "Неверный формат",
    INVALID_EMAIL: "Введите корректный адрес электронной почты",
    INVALID_NUMBER: "Введите корректное число",
    INVALID_OPTION: "Выберите вариант из списка",
    EXPECTED_CHECKBOX: "Укажите, отмечен ли флажок",
    MUST_BE_CHECKED: "Установите флажок",
    INVALID_DATE: "Введите корректную дату",
    UNKNOWN_FIELD: "Форма не содержит такого поля",
    MIN_LENGTH: (limit) => `Минимальное число символов: ${limit}`,
    MAX_LENGTH: (limit) => `Максимальное число символов: ${limit}`,
    MIN_NUMBER: (limit) => `Введите число не меньше ${limit}`,
    MAX_NUMBER: (limit) => `Введите число не больше ${limit}`,
    MAX_FIELDS: (limit) => `Максимальное число полей в ответе: ${limit}`,
    MAX_TOTAL_LENGTH: (limit) =>
      `Максимальное число символов во всём ответе: ${limit}`,
    MIN_DATE: (date) => `Укажите дату не раньше ${russianDate(date)}`,
    MAX_DATE: (date) => `Укажите дату не позже ${russianDate(date)}`,
  },
  es: {
    REQUIRED: "Completa este campo",
    EXPECTED_TEXT: "Introduce texto",
    INVALID_FORMAT: "Formato no válido",
    INVALID_EMAIL: "Introduce una dirección de correo válida",
    INVALID_NUMBER: "Introduce un número válido",
    INVALID_OPTION: "Selecciona una opción de la lista",
    EXPECTED_CHECKBOX: "Indica si la casilla está marcada",
    MUST_BE_CHECKED: "Marca esta casilla",
    INVALID_DATE: "Introduce una fecha válida",
    UNKNOWN_FIELD: "El formulario no contiene este campo",
    MIN_LENGTH: (limit) => `Mínimo de caracteres: ${limit}`,
    MAX_LENGTH: (limit) => `Máximo de caracteres: ${limit}`,
    MIN_NUMBER: (limit) => `Introduce un número mayor o igual que ${limit}`,
    MAX_NUMBER: (limit) => `Introduce un número menor o igual que ${limit}`,
    MAX_FIELDS: (limit) => `Máximo de campos por respuesta: ${limit}`,
    MAX_TOTAL_LENGTH: (limit) => `Máximo de caracteres por respuesta: ${limit}`,
    MIN_DATE: (date) => `Introduce una fecha igual o posterior al ${date}`,
    MAX_DATE: (date) => `Introduce una fecha igual o anterior al ${date}`,
  },
  de: {
    REQUIRED: "Füllen Sie dieses Feld aus",
    EXPECTED_TEXT: "Geben Sie Text ein",
    INVALID_FORMAT: "Ungültiges Format",
    INVALID_EMAIL: "Geben Sie eine gültige E-Mail-Adresse ein",
    INVALID_NUMBER: "Geben Sie eine gültige Zahl ein",
    INVALID_OPTION: "Wählen Sie eine Option aus der Liste",
    EXPECTED_CHECKBOX: "Geben Sie an, ob das Kästchen markiert ist",
    MUST_BE_CHECKED: "Markieren Sie dieses Kästchen",
    INVALID_DATE: "Geben Sie ein gültiges Datum ein",
    UNKNOWN_FIELD: "Dieses Feld gibt es im Formular nicht",
    MIN_LENGTH: (limit) => `Mindestanzahl an Zeichen: ${limit}`,
    MAX_LENGTH: (limit) => `Höchstanzahl an Zeichen: ${limit}`,
    MIN_NUMBER: (limit) => `Geben Sie eine Zahl ab ${limit} ein`,
    MAX_NUMBER: (limit) => `Geben Sie eine Zahl bis ${limit} ein`,
    MAX_FIELDS: (limit) => `Höchstanzahl an Feldern pro Antwort: ${limit}`,
    MAX_TOTAL_LENGTH: (limit) =>
      `Höchstanzahl an Zeichen pro Antwort: ${limit}`,
    MIN_DATE: (date) => `Geben Sie ein Datum ab dem ${date} ein`,
    MAX_DATE: (date) => `Geben Sie ein Datum bis zum ${date} ein`,
  },
  fr: {
    REQUIRED: "Renseignez ce champ",
    EXPECTED_TEXT: "Saisissez du texte",
    INVALID_FORMAT: "Format non valide",
    INVALID_EMAIL: "Saisissez une adresse e-mail valide",
    INVALID_NUMBER: "Saisissez un nombre valide",
    INVALID_OPTION: "Sélectionnez une option dans la liste",
    EXPECTED_CHECKBOX: "Indiquez si la case est cochée",
    MUST_BE_CHECKED: "Cochez cette case",
    INVALID_DATE: "Saisissez une date valide",
    UNKNOWN_FIELD: "Ce champ ne figure pas dans le formulaire",
    MIN_LENGTH: (limit) => `Nombre minimal de caractères : ${limit}`,
    MAX_LENGTH: (limit) => `Nombre maximal de caractères : ${limit}`,
    MIN_NUMBER: (limit) => `Saisissez un nombre supérieur ou égal à ${limit}`,
    MAX_NUMBER: (limit) => `Saisissez un nombre inférieur ou égal à ${limit}`,
    MAX_FIELDS: (limit) => `Nombre maximal de champs par réponse : ${limit}`,
    MAX_TOTAL_LENGTH: (limit) =>
      `Nombre maximal de caractères par réponse : ${limit}`,
    MIN_DATE: (date) => `Saisissez une date à partir du ${date}`,
    MAX_DATE: (date) => `Saisissez une date au plus tard le ${date}`,
  },
  ja: {
    REQUIRED: "この項目を入力してください",
    EXPECTED_TEXT: "文字を入力してください",
    INVALID_FORMAT: "入力形式が正しくありません",
    INVALID_EMAIL: "有効なメールアドレスを入力してください",
    INVALID_NUMBER: "有効な数値を入力してください",
    INVALID_OPTION: "一覧から選択してください",
    EXPECTED_CHECKBOX: "チェックの有無を指定してください",
    MUST_BE_CHECKED: "この項目にチェックを入れてください",
    INVALID_DATE: "有効な日付を入力してください",
    UNKNOWN_FIELD: "フォームに存在しない項目です",
    MIN_LENGTH: (limit) => `${limit}文字以上で入力してください`,
    MAX_LENGTH: (limit) => `${limit}文字以内で入力してください`,
    MIN_NUMBER: (limit) => `${limit}以上の数値を入力してください`,
    MAX_NUMBER: (limit) => `${limit}以下の数値を入力してください`,
    MAX_FIELDS: (limit) => `回答に含められる項目は${limit}件までです`,
    MAX_TOTAL_LENGTH: (limit) => `回答全体で${limit}文字以内にしてください`,
    MIN_DATE: (date) => `${date}以降の日付を入力してください`,
    MAX_DATE: (date) => `${date}以前の日付を入力してください`,
  },
  "pt-BR": {
    REQUIRED: "Preencha este campo",
    EXPECTED_TEXT: "Digite um texto",
    INVALID_FORMAT: "Formato inválido",
    INVALID_EMAIL: "Digite um endereço de e-mail válido",
    INVALID_NUMBER: "Digite um número válido",
    INVALID_OPTION: "Selecione uma opção da lista",
    EXPECTED_CHECKBOX: "Informe se a caixa de seleção está marcada",
    MUST_BE_CHECKED: "Marque esta caixa",
    INVALID_DATE: "Digite uma data válida",
    UNKNOWN_FIELD: "Este campo não pertence ao formulário",
    MIN_LENGTH: (limit) => `Mínimo de caracteres: ${limit}`,
    MAX_LENGTH: (limit) => `Máximo de caracteres: ${limit}`,
    MIN_NUMBER: (limit) => `Digite um número maior ou igual a ${limit}`,
    MAX_NUMBER: (limit) => `Digite um número menor ou igual a ${limit}`,
    MAX_FIELDS: (limit) => `Máximo de campos por resposta: ${limit}`,
    MAX_TOTAL_LENGTH: (limit) => `Máximo de caracteres por resposta: ${limit}`,
    MIN_DATE: (date) => `Digite uma data a partir de ${date}`,
    MAX_DATE: (date) => `Digite uma data até ${date}`,
  },
};

export const formatSubmissionIssue = (
  issue: SubmissionIssue,
  language: FormLanguage = DEFAULT_FORM_LANGUAGE,
): string => {
  const copy = messages[language];
  switch (issue.code) {
    case "MIN_LENGTH":
    case "MAX_LENGTH":
    case "MIN_NUMBER":
    case "MAX_NUMBER":
    case "MAX_FIELDS":
    case "MAX_TOTAL_LENGTH":
      return copy[issue.code](issue.params.limit);
    case "MIN_DATE":
    case "MAX_DATE":
      return copy[issue.code](issue.params.date);
    default:
      return copy[issue.code];
  }
};
