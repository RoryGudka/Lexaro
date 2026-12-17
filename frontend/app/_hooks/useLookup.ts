"use client";

import { type ClientErrorCode, isAbortError, toApiError } from "@/_lib/api";
import type { ChatMessage, LookupResult, Profile } from "@/_lib/contract";
import { streamAsk, streamLookup } from "@/_lib/stream";
import { useCallback, useEffect, useRef, useState } from "react";

import { parsePartialJson } from "@/_lib/partialJson";
import { useLibrary } from "@/_hooks/useLibrary";
import { useSettings } from "@/_contexts/SettingsContext";

export interface LookupError {
  code: ClientErrorCode;
  message: string;
}

export interface ThreadMessage extends ChatMessage {
  id: number;
  pending?: boolean;
}

export interface LookupState {
  key: string;
  query: string;
  languages: Profile;
  status: "streaming" | "done" | "error";
  /** Partial while streaming. */
  result: Partial<LookupResult> | null;
  raw: string;
  error: LookupError | null;
  thread: ThreadMessage[];
  asking: boolean;
  askError: LookupError | null;
}

/** Results for this browser session, so back/forward and re-searches are instant. */
const cache = new Map<string, LookupState>();
let messageId = 0;

const keyFor = (query: string, { nativeLanguage, targetLanguage }: Profile) =>
  `${nativeLanguage}|${targetLanguage}|${query}`;

const toLookupError = (error: unknown): LookupError => {
  const { code, message } = toApiError(error);
  return { code, message };
};

const summarize = (result: Partial<LookupResult>, targetLanguage: string): string => {
  if (result.kind === "word") {
    const entry = result.entries?.[0];
    return [entry?.reading, entry?.senses?.[0]?.meaning].filter(Boolean).join(" · ");
  }
  if (result.kind === "sentence") {
    const queryInTarget = result.queryLanguage?.toLowerCase() === targetLanguage.toLowerCase();
    return (queryInTarget ? result.translation : result.targetText) ?? "";
  }
  return "";
};

/** Runs (or restores) the lookup for `query` and manages its follow-up thread. */
export function useLookup(query: string) {
  const { profile, ready, getToken, refreshUsage } = useSettings();
  const { addHistory } = useLibrary();
  const [state, setState] = useState<LookupState | null>(null);
  const stateRef = useRef<LookupState | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  /** Updates the state for `key`, ignoring updates for searches that are no longer shown. */
  const patch = useCallback((key: string, update: (s: LookupState) => LookupState) => {
    const current = cache.get(key);
    if (!current) return;
    const next = update(current);
    cache.set(key, next);
    if (stateRef.current?.key === key) {
      stateRef.current = next;
      setState(next);
    }
  }, []);

  const run = useCallback(
    async (q: string, languages: Profile, force = false) => {
      const key = keyFor(q, languages);
      const cached = cache.get(key);
      if (cached && !force && cached.status !== "error") {
        stateRef.current = cached;
        setState(cached);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const initial: LookupState = {
        key,
        query: q,
        languages,
        status: "streaming",
        result: null,
        raw: "",
        error: null,
        thread: [],
        asking: false,
        askError: null,
      };
      cache.set(key, initial);
      stateRef.current = initial;
      setState(initial);

      let raw = "";
      let frame = 0;
      const flush = () => {
        frame = 0;
        const parsed = parsePartialJson(raw) as Partial<LookupResult> | undefined;
        patch(key, (s) => ({ ...s, raw, result: parsed ?? s.result }));
      };

      try {
        await streamLookup(
          { query: q, ...languages },
          {
            token: await getToken(),
            signal: controller.signal,
            onText: (text) => {
              raw += text;
              frame ||= requestAnimationFrame(flush);
            },
          }
        );
        cancelAnimationFrame(frame);
        const result = (parsePartialJson(raw) as LookupResult | undefined) ?? null;
        patch(key, (s) => ({ ...s, raw, result, status: "done" }));
        if (result && result.kind !== "unknown") {
          addHistory({ query: q, targetLanguage: languages.targetLanguage, summary: summarize(result, languages.targetLanguage) });
        }
      } catch (error) {
        cancelAnimationFrame(frame);
        if (isAbortError(error)) {
          cache.delete(key);
          return;
        }
        patch(key, (s) => ({ ...s, raw, status: "error", error: toLookupError(error) }));
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        void refreshUsage();
      }
    },
    [getToken, patch, addHistory, refreshUsage]
  );

  const { nativeLanguage, targetLanguage } = profile;
  useEffect(() => {
    if (!ready) return;
    const q = query.trim();
    if (!q) {
      abortRef.current?.abort();
      stateRef.current = null;
      setState(null);
      return;
    }
    void run(q, { nativeLanguage, targetLanguage });
  }, [query, ready, nativeLanguage, targetLanguage, run]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const retry = useCallback(() => {
    const current = stateRef.current;
    if (current) void run(current.query, current.languages, true);
  }, [run]);

  const ask = useCallback(
    async (question: string) => {
      const current = stateRef.current;
      const text = question.trim();
      if (!current || current.status !== "done" || current.asking || !text) return;
      const { key } = current;

      const history: ThreadMessage[] = [
        ...current.thread.filter((m) => !m.pending && m.content),
        { id: ++messageId, role: "user", content: text },
      ];
      const reply: ThreadMessage = { id: ++messageId, role: "assistant", content: "", pending: true };
      patch(key, (s) => ({ ...s, thread: [...history, reply], asking: true, askError: null }));

      let content = "";
      const updateReply = (pending: boolean) =>
        patch(key, (s) => ({
          ...s,
          thread: s.thread.map((m) => (m.id === reply.id ? { ...m, content, pending } : m)),
        }));

      try {
        await streamAsk(
          {
            query: current.query,
            ...current.languages,
            result: current.raw,
            messages: history.slice(-12).map(({ role, content }) => ({ role, content })),
          },
          {
            token: await getToken(),
            onText: (chunk) => {
              content += chunk;
              updateReply(true);
            },
          }
        );
        updateReply(false);
        patch(key, (s) => ({ ...s, asking: false }));
      } catch (error) {
        patch(key, (s) => ({
          ...s,
          asking: false,
          askError: toLookupError(error),
          // Keep a partial answer; drop an empty one so the question can be retried.
          thread: content
            ? s.thread.map((m) => (m.id === reply.id ? { ...m, content, pending: false } : m))
            : s.thread.filter((m) => m.id !== reply.id),
        }));
      } finally {
        void refreshUsage();
      }
    },
    [getToken, patch, refreshUsage]
  );

  return { state, retry, ask };
}
