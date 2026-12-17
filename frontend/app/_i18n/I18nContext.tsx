"use client";

import { DEFAULT_LOCALE, type Locale, localeForLanguage } from "@/_i18n/locales";
import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  type MessageKey,
  type Messages,
  type Params,
  formatNumber,
  interpolate,
  splitTemplate,
  template,
} from "@/_i18n/translate";
import { browserLanguage, displayLanguage } from "@/_lib/languages";

import en from "@/_i18n/locales/en.json";
import { useSettings } from "@/_contexts/SettingsContext";

type Loader = () => Promise<{ default: Messages }>;

/** English is bundled; other locales are separate chunks, fetched when first needed. */
const LOADERS: Record<Exclude<Locale, "en">, Loader> = {
  es: () => import("@/_i18n/locales/es.json"),
  fr: () => import("@/_i18n/locales/fr.json"),
  de: () => import("@/_i18n/locales/de.json"),
  it: () => import("@/_i18n/locales/it.json"),
  pt: () => import("@/_i18n/locales/pt.json"),
  ru: () => import("@/_i18n/locales/ru.json"),
  tr: () => import("@/_i18n/locales/tr.json"),
  ja: () => import("@/_i18n/locales/ja.json"),
  ko: () => import("@/_i18n/locales/ko.json"),
  "zh-Hans": () => import("@/_i18n/locales/zh-Hans.json"),
  "zh-Hant": () => import("@/_i18n/locales/zh-Hant.json"),
  vi: () => import("@/_i18n/locales/vi.json"),
  id: () => import("@/_i18n/locales/id.json"),
};

const EN: Messages = en;
const loaded = new Map<Locale, Messages>([["en", EN]]);

async function loadMessages(locale: Locale): Promise<Messages> {
  const cached = loaded.get(locale);
  if (cached) return cached;
  const messages = (await LOADERS[locale as Exclude<Locale, "en">]()).default;
  loaded.set(locale, messages);
  return messages;
}

type RichValue = React.ReactNode;

interface I18nContextValue {
  locale: Locale;
  /** True once the first locale for this visitor has been applied (false during SSR and hydration). */
  ready: boolean;
  t: (key: MessageKey, params?: Params) => string;
  /** Like t, but placeholders may be React nodes, e.g. rich("home.title", { em: <em>…</em> }). */
  rich: (key: MessageKey, values: Record<string, RichValue>) => React.ReactNode;
  formatDate: (iso: string, options?: Intl.DateTimeFormatOptions) => string;
  /** "It resets at 9:00 AM." / "…tomorrow at…" / "…on 1 Dec." for a reset timestamp. */
  resetText: (iso: string) => string;
  /** A language name (English, as stored in the profile) in the UI language. */
  languageName: (name: string, standalone?: boolean) => string;
  /** Temporarily drive the UI from an unsaved explanations-language choice (onboarding). */
  setPreviewLanguage: (language: string | null) => void;
}

const I18nContext = createContext<I18nContextValue | undefined>(undefined);

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n must be used within an I18nProvider");
  return context;
}

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * The UI language follows the explanations language (profile.nativeLanguage). Server and first
 * client render always use English (no hydration mismatch); the visitor's locale is applied in an
 * effect, from the browser language until settings are read.
 */
export function I18nProvider({ children }: { children: React.ReactNode }) {
  const { profile, ready: settingsReady } = useSettings();
  const [mounted, setMounted] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [active, setActive] = useState<{ locale: Locale; messages: Messages }>({ locale: DEFAULT_LOCALE, messages: EN });
  const [ready, setReady] = useState(false);

  useEffect(() => setMounted(true), []);

  const desired: Locale | null = mounted
    ? localeForLanguage(preview ?? (settingsReady ? profile.nativeLanguage : browserLanguage()))
    : null;

  useEffect(() => {
    if (!desired) return;
    let cancelled = false;
    const apply = (locale: Locale, messages: Messages) => {
      if (cancelled) return;
      setActive((current) => (current.locale === locale ? current : { locale, messages }));
      setReady(true);
    };
    const cached = loaded.get(desired);
    if (cached) apply(desired, cached);
    else
      loadMessages(desired)
        .then((messages) => apply(desired, messages))
        .catch((error) => {
          console.warn(`Couldn't load the ${desired} translations`, error);
          apply(DEFAULT_LOCALE, EN);
        });
    return () => {
      cancelled = true;
    };
  }, [desired]);

  const { locale, messages } = active;

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const t = useCallback(
    (key: MessageKey, params?: Params) => interpolate(template(messages, EN, locale, key, params), locale, params),
    [messages, locale]
  );

  const rich = useCallback(
    (key: MessageKey, values: Record<string, RichValue>) => {
      const count = typeof values.count === "number" ? { count: values.count } : undefined;
      const render = (name: string) => {
        const value = values[name];
        if (value === undefined) return `{${name}}`;
        return typeof value === "number" ? formatNumber(locale, value) : value;
      };
      return splitTemplate(template(messages, EN, locale, key, count)).map((part, i) => (
        <Fragment key={i}>{typeof part === "string" ? part : render(part.name)}</Fragment>
      ));
    },
    [messages, locale]
  );

  const formatDate = useCallback(
    (iso: string, options: Intl.DateTimeFormatOptions = { dateStyle: "medium" }) => {
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return "";
      return new Intl.DateTimeFormat(locale, options).format(date);
    },
    [locale]
  );

  const resetText = useCallback(
    (iso: string) => {
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return "";
      const now = new Date();
      const tomorrow = new Date(now);
      tomorrow.setDate(now.getDate() + 1);
      const time = formatDate(iso, { hour: "numeric", minute: "2-digit" });
      if (sameDay(date, now)) return t("time.resetsToday", { time });
      if (sameDay(date, tomorrow)) return t("time.resetsTomorrow", { time });
      return t("time.resetsOn", { date: formatDate(iso, { month: "long", day: "numeric" }) });
    },
    [formatDate, t]
  );

  const languageName = useCallback(
    (name: string, standalone = false) => displayLanguage(name, locale, standalone),
    [locale]
  );

  const value = useMemo(
    () => ({ locale, ready, t, rich, formatDate, resetText, languageName, setPreviewLanguage: setPreview }),
    [locale, ready, t, rich, formatDate, resetText, languageName]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
