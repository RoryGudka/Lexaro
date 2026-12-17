"use client";

import { Box, ButtonBase, IconButton, Tooltip, Typography } from "@mui/material";
import type { Entry, Example } from "@/_lib/contract";
import { LightbulbOutlined, Star, StarBorder } from "@mui/icons-material";

import InlineMd from "@/_components/results/InlineMd";
import { SERIF_STACK } from "@/_lib/theme";
import SpeakButton from "@/_components/SpeakButton";
import { languageTag } from "@/_lib/languages";
import { useI18n } from "@/_i18n/I18nContext";
import { useLibrary } from "@/_hooks/useLibrary";

interface Props {
  entry: Partial<Entry>;
  targetLanguage: string;
  /** This entry is still streaming in. */
  streaming: boolean;
  onSearch: (query: string) => void;
}

const sectionLabel = {
  fontSize: "0.72rem",
  fontWeight: 600,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: "text.secondary",
} as const;

function ExampleLine({ example, lang, language }: { example: Partial<Example>; lang?: string; language: string }) {
  if (!example.text) return null;
  return (
    <Box
      sx={{
        mt: 1,
        pl: 1.75,
        borderLeft: 2,
        borderColor: "divider",
        display: "flex",
        alignItems: "flex-start",
        gap: 0.5,
      }}
    >
      <Box flex={1} minWidth={0}>
        <Typography lang={lang} sx={{ fontSize: "1rem", lineHeight: 1.55 }}>
          {example.text}
        </Typography>
        {example.reading && example.reading !== example.text && (
          <Typography variant="body2" color="text.secondary" lang={lang} sx={{ fontSize: "0.8125rem" }}>
            {example.reading}
          </Typography>
        )}
        {example.translation && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            {example.translation}
          </Typography>
        )}
      </Box>
      <Box sx={{ mt: -0.5, opacity: 0.7, "&:hover": { opacity: 1 } }}>
        <SpeakButton text={example.text} language={language} />
      </Box>
    </Box>
  );
}

export default function WordEntry({ entry, targetLanguage, streaming, onSearch }: Props) {
  const { isSaved, toggleSaved } = useLibrary();
  const { t } = useI18n();
  const lang = languageTag(targetLanguage);
  const headword = entry.headword ?? "";
  const saved = !!headword && isSaved(headword, targetLanguage);
  const senses = entry.senses ?? [];
  const forms = (entry.forms ?? []).filter((f) => f?.label && f?.value);
  const related = (entry.related ?? []).filter(Boolean);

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
      <Box display="flex" alignItems="flex-start" gap={1}>
        <Box flex={1} minWidth={0}>
          <Box display="flex" alignItems="baseline" flexWrap="wrap" columnGap={1.5}>
            <Typography
              component="h2"
              lang={lang}
              sx={{
                fontFamily: SERIF_STACK,
                fontWeight: 500,
                fontSize: { xs: "2.1rem", sm: "2.6rem" },
                lineHeight: 1.15,
                letterSpacing: "-0.01em",
                overflowWrap: "anywhere",
              }}
            >
              {headword || " "}
            </Typography>
            {entry.reading && entry.reading !== headword && (
              <Typography lang={lang} sx={{ fontSize: { xs: "1.05rem", sm: "1.2rem" }, color: "text.secondary" }}>
                {entry.reading}
              </Typography>
            )}
            <Box sx={{ alignSelf: "center" }}>
              <SpeakButton text={headword} language={targetLanguage} />
            </Box>
          </Box>
          {entry.partOfSpeech && (
            <Typography sx={{ ...sectionLabel, color: "primary.main", mt: 0.75 }}>{entry.partOfSpeech}</Typography>
          )}
        </Box>
        {headword && !streaming && (
          <Tooltip title={saved ? t("entry.unsave") : t("entry.save")}>
            <IconButton
              aria-label={saved ? t("entry.unsaveAria", { word: headword }) : t("entry.saveAria", { word: headword })}
              aria-pressed={saved}
              onClick={() =>
                toggleSaved({
                  headword,
                  reading: entry.reading ?? "",
                  meaning: senses[0]?.meaning ?? "",
                  targetLanguage,
                })
              }
            >
              {saved ? <Star sx={{ color: "#e0a526" }} /> : <StarBorder />}
            </IconButton>
          </Tooltip>
        )}
      </Box>

      {senses.length > 0 && (
        <Box component="ol" sx={{ listStyle: "none", p: 0, m: 0, mt: 2.5, display: "grid", gap: 2.25 }}>
          {senses.map((sense, i) => (
            <Box component="li" key={i} sx={{ display: "flex", gap: 1.5 }}>
              <Box
                aria-hidden
                sx={{
                  flexShrink: 0,
                  width: 24,
                  height: 24,
                  mt: "1px",
                  borderRadius: "50%",
                  display: "grid",
                  placeItems: "center",
                  fontSize: "0.75rem",
                  fontWeight: 600,
                  bgcolor: "action.selected",
                  color: "primary.main",
                }}
              >
                {i + 1}
              </Box>
              <Box flex={1} minWidth={0}>
                <Typography sx={{ fontSize: "1.0625rem", fontWeight: 500, lineHeight: 1.5 }}>
                  {sense?.meaning}
                  {sense?.note && (
                    <Box
                      component="span"
                      sx={{
                        ml: 1,
                        px: 0.875,
                        py: 0.125,
                        borderRadius: "4px",
                        fontSize: "0.75rem",
                        fontWeight: 500,
                        color: "text.secondary",
                        bgcolor: "action.hover",
                        verticalAlign: "2px",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {sense.note}
                    </Box>
                  )}
                </Typography>
                {(sense?.examples ?? []).map((example, j) => (
                  <ExampleLine key={j} example={example ?? {}} lang={lang} language={targetLanguage} />
                ))}
              </Box>
            </Box>
          ))}
        </Box>
      )}

      {entry.usage && (
        <Box
          sx={{
            mt: 3,
            p: 2,
            borderRadius: "12px",
            bgcolor: "action.selected",
            display: "flex",
            gap: 1.25,
            alignItems: "flex-start",
          }}
        >
          <LightbulbOutlined sx={{ fontSize: 20, color: "primary.main", mt: "2px" }} />
          <Typography variant="body2" sx={{ fontSize: "0.9375rem", lineHeight: 1.6 }}>
            <InlineMd text={entry.usage} />
          </Typography>
        </Box>
      )}

      {forms.length > 0 && (
        <Box mt={3}>
          <Typography sx={sectionLabel} mb={1}>
            {t("entry.forms")}
          </Typography>
          <Box display="flex" flexWrap="wrap" gap={1}>
            {forms.map((form, i) => (
              <Box
                key={i}
                sx={{
                  display: "inline-flex",
                  alignItems: "baseline",
                  gap: 1,
                  px: 1.5,
                  py: 0.75,
                  border: 1,
                  borderColor: "divider",
                  borderRadius: "10px",
                }}
              >
                <Typography component="span" sx={{ fontSize: "0.78rem", color: "text.secondary" }}>
                  {form.label}
                </Typography>
                <Typography component="span" lang={lang} sx={{ fontSize: "0.98rem", fontWeight: 500 }}>
                  {form.value}
                </Typography>
              </Box>
            ))}
          </Box>
        </Box>
      )}

      {related.length > 0 && (
        <Box mt={3} display="flex" alignItems="center" flexWrap="wrap" gap={1}>
          <Typography sx={{ ...sectionLabel, mr: 0.5 }}>{t("entry.seeAlso")}</Typography>
          {related.map((word) => (
            <ButtonBase
              key={word}
              lang={lang}
              onClick={() => onSearch(word)}
              sx={{
                px: 1.25,
                py: 0.5,
                borderRadius: "8px",
                fontSize: "0.9375rem",
                color: "primary.main",
                bgcolor: "action.selected",
                transition: "filter .12s",
                "&:hover": { filter: "brightness(0.95)", textDecoration: "underline" },
              }}
            >
              {word}
            </ButtonBase>
          ))}
        </Box>
      )}
    </Box>
  );
}
