"use client";

import { STORAGE_KEYS, readJson, writeJson } from "@/_lib/storage";
import { useCallback, useSyncExternalStore } from "react";

/** A recent search. */
export interface HistoryItem {
  query: string;
  targetLanguage: string;
  /** Short summary shown under the query, e.g. the first meaning or the translation. */
  summary: string;
  at: number;
}

/** A word the learner starred. */
export interface SavedWord {
  headword: string;
  reading: string;
  meaning: string;
  targetLanguage: string;
  at: number;
}

const MAX_HISTORY = 60;
const MAX_SAVED = 500;

interface Library {
  history: HistoryItem[];
  saved: SavedWord[];
}

const EMPTY: Library = { history: [], saved: [] };
let snapshot: Library | null = null;
const listeners = new Set<() => void>();

const isArray = (value: unknown): value is Record<string, unknown>[] => Array.isArray(value);

const load = (): Library => ({
  history: (isArray(readJson(STORAGE_KEYS.history)) ? (readJson(STORAGE_KEYS.history) as HistoryItem[]) : [])
    .filter((h) => typeof h?.query === "string")
    .slice(0, MAX_HISTORY),
  saved: (isArray(readJson(STORAGE_KEYS.saved)) ? (readJson(STORAGE_KEYS.saved) as SavedWord[]) : [])
    .filter((s) => typeof s?.headword === "string")
    .slice(0, MAX_SAVED),
});

const getSnapshot = () => (snapshot ??= load());
const getServerSnapshot = () => EMPTY;

const update = (next: Partial<Library>) => {
  snapshot = { ...getSnapshot(), ...next };
  if (next.history) writeJson(STORAGE_KEYS.history, snapshot.history);
  if (next.saved) writeJson(STORAGE_KEYS.saved, snapshot.saved);
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEYS.history || event.key === STORAGE_KEYS.saved) {
      snapshot = load();
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
};

const sameWord = (a: { headword: string; targetLanguage: string }, b: typeof a) =>
  a.headword === b.headword && a.targetLanguage.toLowerCase() === b.targetLanguage.toLowerCase();

/** Recent searches and saved words, persisted in localStorage and shared across tabs. */
export function useLibrary() {
  const library = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const addHistory = useCallback((item: Omit<HistoryItem, "at">) => {
    const history = getSnapshot().history.filter(
      (h) => !(h.query === item.query && h.targetLanguage === item.targetLanguage)
    );
    update({ history: [{ ...item, at: Date.now() }, ...history].slice(0, MAX_HISTORY) });
  }, []);

  const removeHistory = useCallback((item: HistoryItem) => {
    update({ history: getSnapshot().history.filter((h) => h !== item) });
  }, []);

  const clearHistory = useCallback(() => update({ history: [] }), []);

  const isSaved = useCallback(
    (headword: string, targetLanguage: string) =>
      library.saved.some((s) => sameWord(s, { headword, targetLanguage })),
    [library.saved]
  );

  const toggleSaved = useCallback((word: Omit<SavedWord, "at">) => {
    const saved = getSnapshot().saved;
    const exists = saved.some((s) => sameWord(s, word));
    update({
      saved: exists
        ? saved.filter((s) => !sameWord(s, word))
        : [{ ...word, at: Date.now() }, ...saved].slice(0, MAX_SAVED),
    });
    return !exists;
  }, []);

  return { ...library, addHistory, removeHistory, clearHistory, isSaved, toggleSaved };
}
