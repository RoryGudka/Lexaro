/** UI locales. `en` is the reference: every locale file has exactly its keys (see scripts/check-i18n.mjs). */
export const LOCALES = [
  "en",
  "es",
  "fr",
  "de",
  "it",
  "pt",
  "ru",
  "tr",
  "ja",
  "ko",
  "zh-Hans",
  "zh-Hant",
  "vi",
  "id",
] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

/** Explanations-language name (profile.nativeLanguage) -> UI locale. Keys are lower case. */
const LANGUAGE_LOCALES: Record<string, Locale> = {
  english: "en",
  spanish: "es",
  french: "fr",
  german: "de",
  italian: "it",
  portuguese: "pt",
  russian: "ru",
  turkish: "tr",
  japanese: "ja",
  korean: "ko",
  chinese: "zh-Hans",
  "chinese (mandarin)": "zh-Hans",
  "chinese (cantonese)": "zh-Hant",
  cantonese: "zh-Hant",
  vietnamese: "vi",
  indonesian: "id",
};

/** The UI locale for an explanations language; unsupported languages get English copy. */
export function localeForLanguage(language: string | null | undefined): Locale {
  if (!language) return DEFAULT_LOCALE;
  return LANGUAGE_LOCALES[language.trim().toLowerCase()] ?? DEFAULT_LOCALE;
}
