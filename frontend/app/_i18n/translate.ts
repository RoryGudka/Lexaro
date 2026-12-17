import type en from "@/_i18n/locales/en.json";
import type { Locale } from "@/_i18n/locales";

export type Messages = Record<string, string>;

type RawKey = keyof typeof en;
/** "usage.left_one" | "usage.left_other" -> "usage.left". */
type BaseKey<K> = K extends `${infer B}_one` ? B : K extends `${infer B}_other` ? B : K;
/** Every key a component may ask for (plural keys by their base name). */
export type MessageKey = BaseKey<RawKey>;

export type Params = Record<string, string | number>;

const PLACEHOLDER = /\{(\w+)\}/g;

const pluralRules = new Map<Locale, Intl.PluralRules>();
const numberFormats = new Map<Locale, Intl.NumberFormat>();

const pluralRule = (locale: Locale) => {
  let rules = pluralRules.get(locale);
  if (!rules) pluralRules.set(locale, (rules = new Intl.PluralRules(locale)));
  return rules;
};

export const formatNumber = (locale: Locale, value: number) => {
  let format = numberFormats.get(locale);
  if (!format) numberFormats.set(locale, (format = new Intl.NumberFormat(locale)));
  return format.format(value);
};

/**
 * The template for `key`: plural keys pick `_one` / `_other` with Intl.PluralRules from
 * `params.count` (categories other than "one" use `_other`). Falls back to English, then the key.
 */
export function template(messages: Messages, fallback: Messages, locale: Locale, key: string, params?: Params): string {
  const count = params?.count;
  if (typeof count === "number" && (`${key}_other` in fallback || `${key}_other` in messages)) {
    const category = pluralRule(locale).select(count) === "one" ? "one" : "other";
    const pluralKey = `${key}_${category}`;
    return messages[pluralKey] ?? fallback[pluralKey] ?? messages[`${key}_other`] ?? fallback[`${key}_other`] ?? key;
  }
  return messages[key] ?? fallback[key] ?? key;
}

/** Replaces `{name}` placeholders; numbers are formatted for the locale. */
export function interpolate(text: string, locale: Locale, params?: Params): string {
  if (!params) return text;
  return text.replace(PLACEHOLDER, (match, name: string) => {
    const value = params[name];
    if (value === undefined) return match;
    return typeof value === "number" ? formatNumber(locale, value) : value;
  });
}

/** Splits a template into text and placeholder names: "Look up {em}" -> ["Look up ", { name: "em" }]. */
export function splitTemplate(text: string): (string | { name: string })[] {
  const parts: (string | { name: string })[] = [];
  let last = 0;
  for (const match of text.matchAll(PLACEHOLDER)) {
    const index = match.index ?? 0;
    if (index > last) parts.push(text.slice(last, index));
    parts.push({ name: match[1]! });
    last = index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
