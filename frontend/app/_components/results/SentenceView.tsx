"use client";

import { Box, ButtonBase, Typography } from "@mui/material";

import CopyButton from "@/_components/CopyButton";
import InlineMd from "@/_components/results/InlineMd";
import type { LookupResult } from "@/_lib/contract";
import { SERIF_STACK } from "@/_lib/theme";
import SpeakButton from "@/_components/SpeakButton";
import { languageTag } from "@/_lib/languages";
import { useI18n } from "@/_i18n/I18nContext";

interface Props {
  result: Partial<LookupResult>;
  targetLanguage: string;
  onSearch: (query: string) => void;
}

const label = {
  fontSize: "0.72rem",
  fontWeight: 600,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: "text.secondary",
} as const;

const isPunctuation = (text: string) => /^[\p{P}\p{S}\s]+$/u.test(text);

export default function SentenceView({ result, targetLanguage, onSearch }: Props) {
  const { t, languageName } = useI18n();
  const lang = languageTag(targetLanguage);
  const queryInTarget = result.queryLanguage?.toLowerCase() === targetLanguage.toLowerCase();
  const targetText = result.targetText ?? "";
  const translation = result.translation ?? "";
  const breakdown = (result.breakdown ?? []).filter((t) => t?.text);
  const notes = (result.notes ?? []).filter(Boolean);

  return (
    <Box
      component="article"
      sx={{
        bgcolor: "background.paper",
        border: 1,
        borderColor: "divider",
        borderRadius: "20px",
        p: { xs: 2.5, sm: 4 },
        animation: "ud-fade-up .3s ease both",
      }}
    >
      {queryInTarget ? (
        <>
          <Typography sx={label}>{t("sentence.translation")}</Typography>
          <Box display="flex" alignItems="flex-start" gap={1} mt={1}>
            <Typography
              sx={{ fontFamily: SERIF_STACK, fontSize: { xs: "1.6rem", sm: "1.9rem" }, lineHeight: 1.3, flex: 1 }}
            >
              {translation || " "}
            </Typography>
            <CopyButton text={translation} label={t("copy.translation")} />
          </Box>
        </>
      ) : (
        <>
          <Typography sx={label}>{t("sentence.inLanguage", { language: languageName(targetLanguage) })}</Typography>
          <Box display="flex" alignItems="flex-start" gap={0.5} mt={1}>
            <Box flex={1} minWidth={0}>
              <Typography
                lang={lang}
                sx={{ fontFamily: SERIF_STACK, fontSize: { xs: "1.6rem", sm: "1.9rem" }, lineHeight: 1.35 }}
              >
                {targetText || translation || " "}
              </Typography>
              {result.targetReading && result.targetReading !== targetText && (
                <Typography lang={lang} color="text.secondary" mt={0.5}>
                  {result.targetReading}
                </Typography>
              )}
            </Box>
            <SpeakButton text={targetText} language={targetLanguage} />
            <CopyButton text={targetText} label={t("copy.copy")} />
          </Box>
        </>
      )}

      {breakdown.length > 0 && (
        <Box mt={3.5}>
          <Box display="flex" alignItems="center" gap={1} mb={1.25}>
            <Typography sx={label}>{t("sentence.wordByWord")}</Typography>
            {queryInTarget && <SpeakButton text={targetText} language={targetLanguage} />}
          </Box>
          <Box display="flex" flexWrap="wrap" gap={0.75} alignItems="stretch">
            {breakdown.map((token, i) => {
              const text = token.text ?? "";
              if (isPunctuation(text)) {
                return (
                  <Box key={i} lang={lang} sx={{ alignSelf: "center", fontSize: "1.3rem", px: 0.25, color: "text.secondary" }}>
                    {text}
                  </Box>
                );
              }
              return (
                <ButtonBase
                  key={i}
                  onClick={() => onSearch(text)}
                  title={t("sentence.lookUp", { text })}
                  sx={{
                    flexDirection: "column",
                    alignItems: "flex-start",
                    justifyContent: "flex-start",
                    textAlign: "left",
                    px: 1.25,
                    py: 0.875,
                    borderRadius: "10px",
                    border: 1,
                    borderColor: "divider",
                    maxWidth: 200,
                    transition: "border-color .12s, background-color .12s",
                    "&:hover": { borderColor: "primary.main", bgcolor: "action.selected" },
                  }}
                >
                  <Typography lang={lang} sx={{ fontSize: "0.75rem", color: "text.secondary", minHeight: "1.1em", lineHeight: 1.4 }}>
                    {token.reading && token.reading !== text ? token.reading : " "}
                  </Typography>
                  <Typography lang={lang} sx={{ fontSize: "1.25rem", fontWeight: 500, lineHeight: 1.3 }}>
                    {text}
                  </Typography>
                  <Typography sx={{ fontSize: "0.78rem", color: "primary.main", lineHeight: 1.35, mt: 0.25 }}>
                    {token.gloss}
                  </Typography>
                </ButtonBase>
              );
            })}
          </Box>
        </Box>
      )}

      {notes.length > 0 && (
        <Box mt={3.5}>
          <Typography sx={label} mb={1}>
            {t("sentence.notes")}
          </Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5, display: "grid", gap: 1, "& li::marker": { color: "primary.main" } }}>
            {notes.map((note, i) => (
              <Typography component="li" key={i} sx={{ fontSize: "0.96875rem", lineHeight: 1.6 }}>
                <InlineMd text={note} />
              </Typography>
            ))}
          </Box>
        </Box>
      )}
    </Box>
  );
}
