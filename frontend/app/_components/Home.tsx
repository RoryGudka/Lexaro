"use client";

import { Box, ButtonBase, Typography } from "@mui/material";
import { languageTag, sampleQueries } from "@/_lib/languages";
import { localeForLanguage } from "@/_i18n/locales";

import { History } from "@mui/icons-material";
import SearchBox from "@/_components/SearchBox";
import { useLibrary } from "@/_hooks/useLibrary";
import { useI18n } from "@/_i18n/I18nContext";
import { useSettings } from "@/_contexts/SettingsContext";

interface Props {
  onSearch: (query: string) => void;
}

function QueryChip({ label, lang, onClick }: { label: string; lang?: string; onClick: () => void }) {
  return (
    <ButtonBase
      onClick={onClick}
      lang={lang}
      sx={{
        px: 1.75,
        py: 0.875,
        borderRadius: 999,
        border: 1,
        borderColor: "divider",
        bgcolor: "background.paper",
        fontSize: "0.9375rem",
        color: "text.primary",
        maxWidth: "100%",
        transition: "border-color .15s, transform .15s, background-color .15s",
        "&:hover": { borderColor: "primary.main", bgcolor: "action.selected" },
        "& span": { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
      }}
    >
      <span>{label}</span>
    </ButtonBase>
  );
}

export default function Home({ onSearch }: Props) {
  const { profile } = useSettings();
  const { t, rich, languageName, locale } = useI18n();
  const { history } = useLibrary();
  const { nativeLanguage, targetLanguage } = profile;
  const recent = history.filter((h) => h.targetLanguage === targetLanguage).slice(0, 6);
  // The native-language sample is shown in the UI language when that's the explanations language.
  const nativeSample = locale === localeForLanguage(nativeLanguage) ? t("home.sampleNative") : null;
  const samples = sampleQueries(targetLanguage).map((q) => (q === "to miss someone" && nativeSample ? nativeSample : q));

  return (
    <Box
      sx={{
        maxWidth: 680,
        mx: "auto",
        pt: { xs: 6, sm: 12 },
        pb: 6,
        animation: "ud-fade-up .4s ease both",
      }}
    >
      <Typography
        component="h1"
        variant="h1"
        sx={{ fontSize: { xs: "2.6rem", sm: "3.6rem" }, textAlign: "center", mb: 1.5 }}
      >
        {rich("home.title", {
          em: (
            <Box component="span" sx={{ fontStyle: "italic", color: "primary.main" }}>
              {t("home.titleEm")}
            </Box>
          ),
        })}
      </Typography>
      <Typography color="text.secondary" textAlign="center" sx={{ fontSize: { xs: "1rem", sm: "1.125rem" }, mb: 4 }}>
        {t("home.subtitle", { target: languageName(targetLanguage), native: languageName(nativeLanguage) })}
      </Typography>

      <SearchBox
        size="hero"
        value=""
        autoFocus
        onSubmit={onSearch}
        placeholder={t("home.placeholder")}
      />

      <Box mt={4}>
        <Typography variant="overline" color="text.secondary" component="p" mb={1.25} textAlign="center">
          {t("home.try")}
        </Typography>
        <Box display="flex" flexWrap="wrap" gap={1} justifyContent="center">
          {samples.map((q) => (
            <QueryChip
              key={q}
              label={q}
              lang={q === nativeSample ? undefined : languageTag(targetLanguage)}
              onClick={() => onSearch(q)}
            />
          ))}
        </Box>
      </Box>

      {recent.length > 0 && (
        <Box mt={5}>
          <Typography
            variant="overline"
            color="text.secondary"
            component="p"
            mb={1.25}
            textAlign="center"
            display="flex"
            alignItems="center"
            justifyContent="center"
            gap={0.75}
          >
            <History sx={{ fontSize: 16 }} /> {t("home.recent")}
          </Typography>
          <Box display="flex" flexWrap="wrap" gap={1} justifyContent="center">
            {recent.map((h) => (
              <QueryChip key={h.query} label={h.query} lang={languageTag(targetLanguage)} onClick={() => onSearch(h.query)} />
            ))}
          </Box>
        </Box>
      )}

      <Typography variant="body2" color="text.disabled" textAlign="center" mt={8}>
        {rich("home.shortcut", {
          key: (
            <Box
              component="kbd"
              sx={{ px: 0.75, py: 0.25, border: 1, borderColor: "divider", borderRadius: "4px", fontFamily: "inherit" }}
            >
              /
            </Box>
          ),
        })}
      </Typography>
    </Box>
  );
}
