"use client";

import { Alert, Box, Typography } from "@mui/material";
import { useCallback, useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import AskPanel from "@/_components/results/AskPanel";
import ErrorNotice from "@/_components/results/ErrorNotice";
import Home from "@/_components/Home";
import Onboarding from "@/_components/Onboarding";
import ResultSkeleton from "@/_components/results/ResultSkeleton";
import SearchBox from "@/_components/SearchBox";
import SentenceView from "@/_components/results/SentenceView";
import WordEntry from "@/_components/results/WordEntry";
import { useLookup } from "@/_hooks/useLookup";
import { useI18n } from "@/_i18n/I18nContext";
import { useSettings } from "@/_contexts/SettingsContext";

export default function DictionaryApp() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const query = (params.get("q") ?? "").trim();
  const { profile, ready, onboarded } = useSettings();
  const { t, ready: i18nReady, languageName } = useI18n();
  // A shared link opened by a new visitor runs once they've picked their language.
  const { state, retry, ask } = useLookup(onboarded ? query : "");

  const search = useCallback(
    (q: string) => {
      const next = q.trim();
      if (!next) return;
      router.push(`${pathname}?q=${encodeURIComponent(next)}`);
      window.scrollTo({ top: 0 });
    },
    [router, pathname]
  );

  useEffect(() => {
    document.title = query ? `${query} · Uni-Dictionary` : "Uni-Dictionary";
  }, [query]);

  // Wait for the visitor's settings and UI language so English copy doesn't flash first.
  if (!ready || !i18nReady) return null;
  if (!onboarded) return <Onboarding />;
  if (!query) return <Home onSearch={search} />;

  const result = state?.result ?? null;
  const streaming = state?.status === "streaming";
  const targetLanguage = state?.languages.targetLanguage ?? profile.targetLanguage;
  const entries = result?.kind === "word" ? (result.entries ?? []).filter((e) => e && e.headword) : [];

  return (
    <Box sx={{ maxWidth: 760, mx: "auto", pt: { xs: 2, sm: 3 }, pb: 10 }}>
      <Box
        sx={(theme) => ({
          position: "sticky",
          top: { xs: 56, sm: 64 },
          zIndex: 2,
          pt: 1,
          pb: 2,
          mx: -1,
          px: 1,
          background: `linear-gradient(${theme.vars.palette.background.default} 75%, transparent)`,
        })}
      >
        <SearchBox
          value={query}
          onSubmit={search}
          placeholder={t("search.placeholder", {
            target: languageName(profile.targetLanguage),
            native: languageName(profile.nativeLanguage),
          })}
        />
      </Box>

      <Box display="flex" flexDirection="column" gap={2} aria-live="polite">
        {state?.error && !result && <ErrorNotice error={state.error} onRetry={retry} />}

        {streaming && (!result || !result.kind || (result.kind === "word" && entries.length === 0)) && (
          <ResultSkeleton />
        )}

        {entries.map((entry, i) => (
          <WordEntry
            key={i}
            entry={entry}
            targetLanguage={targetLanguage}
            streaming={streaming && i === entries.length - 1}
            onSearch={search}
          />
        ))}

        {result?.kind === "sentence" && (
          <SentenceView result={result} targetLanguage={targetLanguage} onSearch={search} />
        )}

        {result?.kind === "unknown" && !streaming && (
          <Alert severity="info" variant="outlined" sx={{ borderRadius: "12px", bgcolor: "background.paper" }}>
            {result.message || t("results.noResults")}
          </Alert>
        )}

        {state?.error && result && <ErrorNotice error={state.error} onRetry={retry} />}
      </Box>

      {state?.status === "done" && result && result.kind !== "unknown" && <AskPanel state={state} onAsk={ask} />}

      {streaming && result?.kind && (
        <Typography variant="body2" color="text.disabled" mt={2} textAlign="center">
          {t("results.writing")}
        </Typography>
      )}
    </Box>
  );
}
