/** Language name -> BCP-47 tag, used for autocomplete and speech synthesis. */
const LANGUAGE_TAGS: Record<string, string> = {
  English: "en-US",
  Japanese: "ja-JP",
  Chinese: "zh-CN",
  "Chinese (Mandarin)": "zh-CN",
  "Chinese (Cantonese)": "zh-HK",
  Cantonese: "zh-HK",
  Korean: "ko-KR",
  Spanish: "es-ES",
  French: "fr-FR",
  German: "de-DE",
  Italian: "it-IT",
  Portuguese: "pt-BR",
  Russian: "ru-RU",
  Arabic: "ar-SA",
  Hindi: "hi-IN",
  Bengali: "bn-IN",
  Urdu: "ur-PK",
  Turkish: "tr-TR",
  Vietnamese: "vi-VN",
  Thai: "th-TH",
  Indonesian: "id-ID",
  Malay: "ms-MY",
  Tagalog: "fil-PH",
  Dutch: "nl-NL",
  Swedish: "sv-SE",
  Norwegian: "nb-NO",
  Danish: "da-DK",
  Finnish: "fi-FI",
  Polish: "pl-PL",
  Czech: "cs-CZ",
  Slovak: "sk-SK",
  Hungarian: "hu-HU",
  Romanian: "ro-RO",
  Bulgarian: "bg-BG",
  Greek: "el-GR",
  Ukrainian: "uk-UA",
  Hebrew: "he-IL",
  Persian: "fa-IR",
  Swahili: "sw-KE",
  Tamil: "ta-IN",
  Telugu: "te-IN",
  Marathi: "mr-IN",
  Gujarati: "gu-IN",
  Punjabi: "pa-IN",
  Croatian: "hr-HR",
  Serbian: "sr-RS",
  Catalan: "ca-ES",
  Icelandic: "is-IS",
  Irish: "ga-IE",
  Welsh: "cy-GB",
  Latin: "la",
  Esperanto: "eo",
};

export const COMMON_LANGUAGES = Object.keys(LANGUAGE_TAGS).sort((a, b) =>
  a.localeCompare(b)
);

const normalized = new Map(
  Object.entries(LANGUAGE_TAGS).map(([name, tag]) => [name.toLowerCase(), tag])
);

export function languageTag(name: string): string | undefined {
  return normalized.get(name.trim().toLowerCase());
}

/** Short label for compact UI, e.g. "Japanese" -> "JA". */
export function languageShort(name: string): string {
  const tag = languageTag(name);
  if (tag) return tag.split("-")[0].toUpperCase();
  return name.trim().slice(0, 3).toUpperCase();
}

/** Example searches shown on the home screen: a word, an expression, and a sentence. */
const SAMPLES: Record<string, string[]> = {
  Japanese: ["木漏れ日", "to miss someone", "お疲れ様です", "雨が降りそうだから傘を持っていこう"],
  Chinese: ["加油", "to miss someone", "马马虎虎", "我们明天一起去吃火锅吧"],
  Korean: ["눈치", "to miss someone", "수고하셨습니다", "주말에 뭐 할 거예요?"],
  Spanish: ["sobremesa", "to miss someone", "echar de menos", "¿Me podrías recomendar un buen restaurante?"],
  French: ["flâner", "to miss someone", "avoir le cafard", "On se retrouve devant le café à midi ?"],
  German: ["Feierabend", "to miss someone", "Schadenfreude", "Ich hätte gern einen Kaffee zum Mitnehmen."],
  Italian: ["magari", "to miss someone", "in bocca al lupo", "Ci vediamo stasera per un aperitivo?"],
  Portuguese: ["saudade", "to miss someone", "fazer um lanche", "Você sabe onde fica a estação de metrô?"],
};

export function sampleQueries(targetLanguage: string): string[] {
  const key = Object.keys(SAMPLES).find((k) => k.toLowerCase() === targetLanguage.trim().toLowerCase());
  return key ? SAMPLES[key]! : ["hello", "to miss someone", "thank you very much", "Where is the nearest station?"];
}

/** Languages offered as one-tap choices when a new learner picks what they're studying. */
export const POPULAR_TARGETS = [
  "Japanese",
  "Spanish",
  "French",
  "Korean",
  "Chinese",
  "German",
  "Italian",
  "Portuguese",
];

/** The browser's preferred language as an English name we know, e.g. "ja-JP" -> "Japanese". */
export function browserLanguage(): string | undefined {
  if (typeof navigator === "undefined") return undefined;
  for (const tag of navigator.languages ?? [navigator.language]) {
    const prefix = tag?.split("-")[0]?.toLowerCase();
    const match = Object.entries(LANGUAGE_TAGS).find(([, t]) => t.split("-")[0] === prefix);
    if (match) return prefix === "zh" ? "Chinese" : match[0];
  }
  return undefined;
}

/** A language's name in its own language, e.g. "Japanese" -> "日本語". "" when unknown or identical. */
export function endonym(language: string): string {
  const tag = languageTag(language);
  if (!tag) return "";
  try {
    const name = new Intl.DisplayNames([tag], { type: "language" }).of(tag.split("-")[0]!) ?? "";
    if (!name || name.toLowerCase() === language.toLowerCase()) return "";
    return name.charAt(0).toLocaleUpperCase(tag) + name.slice(1);
  } catch {
    return "";
  }
}

/** Codes for Intl.DisplayNames where the speech tag would name a region instead of the language. */
const DISPLAY_CODES: Record<string, string> = {
  cantonese: "yue",
  "chinese (cantonese)": "yue",
  "chinese (mandarin)": "zh",
  chinese: "zh",
};

/**
 * A language name (as stored, in English) in the UI locale, e.g. ("Japanese", "es") -> "japonés".
 * `standalone` capitalizes it for labels ("Japonés"). English UI and unknown names are returned as is.
 */
export function displayLanguage(language: string, locale: string, standalone = false): string {
  if (locale === "en") return language;
  const key = language.trim().toLowerCase();
  const code = DISPLAY_CODES[key] ?? languageTag(language)?.split("-")[0];
  if (!code) return language;
  try {
    const name = new Intl.DisplayNames([locale], { type: "language", fallback: "none" }).of(code);
    if (!name) return language;
    return standalone ? name.charAt(0).toLocaleUpperCase(locale) + name.slice(1) : name;
  } catch {
    return language;
  }
}
