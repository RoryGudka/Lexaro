"use client";

import { ArrowForward, Search } from "@mui/icons-material";
import { Autocomplete, Box, ButtonBase, IconButton, InputBase, Paper, Typography } from "@mui/material";
import { COMMON_LANGUAGES, POPULAR_TARGETS, endonym, languageTag } from "@/_lib/languages";

import { useEffect, useState } from "react";

import LanguageAutocomplete from "@/_components/LanguageAutocomplete";
import { useI18n } from "@/_i18n/I18nContext";
import { useSettings } from "@/_contexts/SettingsContext";

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

export default function Onboarding() {
  const { profile, updateProfile } = useSettings();
  const { t, rich, languageName, setPreviewLanguage } = useI18n();
  const [input, setInput] = useState("");
  const [editingNative, setEditingNative] = useState(false);
  // Saved together with the target, so changing it alone doesn't finish onboarding.
  const [native, setNative] = useState(profile.nativeLanguage);
  const options = COMMON_LANGUAGES.filter((l) => l.toLowerCase() !== native.toLowerCase()).sort((a, b) =>
    languageName(a, true).localeCompare(languageName(b, true))
  );

  // The UI follows the explanations language as soon as it's picked, before it's saved.
  useEffect(() => {
    setPreviewLanguage(native);
    return () => setPreviewLanguage(null);
  }, [native, setPreviewLanguage]);

  const choose = (raw: string | null) => {
    const typed = (raw ?? "").trim().slice(0, 40);
    if (!typed) return;
    // Prefer the canonical spelling when the typed name matches a known language.
    const known = COMMON_LANGUAGES.find((l) => l.toLowerCase() === typed.toLowerCase());
    updateProfile({ nativeLanguage: native, targetLanguage: known ?? capitalize(typed) });
  };

  return (
    <Box
      sx={{
        maxWidth: 640,
        mx: "auto",
        pt: { xs: 6, sm: 11 },
        pb: 8,
        textAlign: "center",
        animation: "ud-fade-up .4s ease both",
      }}
    >
      <Typography variant="overline" color="primary.main" component="p" mb={1.5}>
        {t("onboarding.welcome")}
      </Typography>
      <Typography component="h1" variant="h1" sx={{ fontSize: { xs: "2.4rem", sm: "3.4rem" }, mb: 1.5 }}>
        {rich("onboarding.title", {
          em: (
            <Box component="span" sx={{ fontStyle: "italic", color: "primary.main" }}>
              {t("onboarding.titleEm")}
            </Box>
          ),
        })}
      </Typography>
      <Typography color="text.secondary" sx={{ fontSize: { xs: "1rem", sm: "1.125rem" }, mb: 4 }}>
        {t("onboarding.subtitle")}
      </Typography>

      <Autocomplete
        freeSolo
        autoHighlight
        openOnFocus={false}
        options={options}
        filterOptions={(all, { inputValue }) => {
          const q = inputValue.trim().toLowerCase();
          if (!q) return all;
          return all.filter(
            (l) =>
              l.toLowerCase().includes(q) ||
              languageName(l).toLowerCase().includes(q) ||
              endonym(l).toLowerCase().includes(q)
          );
        }}
        clearText={t("common.clear")}
        openText={t("common.open")}
        closeText={t("common.close")}
        inputValue={input}
        onInputChange={(_e, value) => setInput(value.slice(0, 40))}
        onChange={(_e, value) => choose(typeof value === "string" ? value : null)}
        slots={{ paper: Paper }}
        slotProps={{
          paper: {
            sx: {
              mt: 1,
              borderRadius: "16px",
              border: 1,
              borderColor: "divider",
              boxShadow: "0 16px 40px -12px rgba(30, 25, 15, 0.25)",
              textAlign: "left",
            },
          },
          listbox: { sx: { py: 0.75, "& .MuiAutocomplete-option": { px: 2.5, py: 1.25, fontSize: "1.0625rem" } } },
        }}
        renderOption={({ key, ...props }, option) => {
          const shown = languageName(option, true);
          const native = endonym(option);
          const name = native.toLowerCase() === shown.toLowerCase() ? "" : native;
          return (
            <Box component="li" key={key} {...props} sx={{ display: "flex", gap: 1.5, alignItems: "baseline" }}>
              <span>{shown}</span>
              {name && (
                <Typography component="span" color="text.secondary" fontSize="0.9375rem">
                  {name}
                </Typography>
              )}
            </Box>
          );
        }}
        renderInput={(params) => (
          <Box
            ref={params.InputProps.ref}
            sx={(theme) => ({
              display: "flex",
              alignItems: "center",
              gap: 1,
              px: 2.5,
              minHeight: 64,
              borderRadius: "22px",
              bgcolor: "background.paper",
              border: `1px solid ${theme.vars.palette.divider}`,
              boxShadow: "0 1px 2px rgba(0,0,0,0.04), 0 12px 32px -12px rgba(30, 25, 15, 0.18)",
              transition: "border-color .15s, box-shadow .15s",
              "&:focus-within": {
                borderColor: theme.vars.palette.primary.main,
                boxShadow: `0 0 0 4px rgba(${theme.vars.palette.primary.mainChannel} / 0.12)`,
              },
            })}
          >
            <Search sx={{ color: "text.secondary", fontSize: 26 }} />
            <InputBase
              inputProps={{ ...params.inputProps, "aria-label": t("onboarding.inputAria"), maxLength: 40 }}
              placeholder={t("onboarding.placeholder")}
              autoFocus
              fullWidth
              sx={{ fontSize: { xs: "1.125rem", sm: "1.25rem" }, textAlign: "left" }}
            />
            <IconButton
              aria-label={t("onboarding.continue")}
              disabled={!input.trim()}
              onClick={() => choose(input)}
              sx={{
                bgcolor: "primary.main",
                color: "primary.contrastText",
                width: 42,
                height: 42,
                flexShrink: 0,
                "&:hover": { bgcolor: "primary.dark" },
                "&.Mui-disabled": { bgcolor: "action.hover", color: "text.disabled" },
              }}
            >
              <ArrowForward fontSize="small" />
            </IconButton>
          </Box>
        )}
      />

      <Typography variant="overline" color="text.secondary" component="p" mt={4.5} mb={1.5}>
        {t("onboarding.popular")}
      </Typography>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "repeat(2, 1fr)", sm: "repeat(4, 1fr)" },
          gap: 1.25,
        }}
      >
        {POPULAR_TARGETS.filter((l) => l.toLowerCase() !== native.toLowerCase()).map((language) => {
          const shown = languageName(language, true);
          const native = endonym(language);
          const name = native.toLowerCase() === shown.toLowerCase() ? "" : native;
          return (
            <ButtonBase
              key={language}
              onClick={() => choose(language)}
              sx={{
                flexDirection: "column",
                alignItems: "flex-start",
                textAlign: "left",
                px: 2,
                py: 1.5,
                borderRadius: "16px",
                border: 1,
                borderColor: "divider",
                bgcolor: "background.paper",
                transition: "border-color .15s, background-color .15s, transform .15s",
                "&:hover": { borderColor: "primary.main", bgcolor: "action.selected", transform: "translateY(-1px)" },
              }}
            >
              <Typography fontWeight={600} fontSize="1rem">
                {shown}
              </Typography>
              <Typography lang={languageTag(language)} color="text.secondary" fontSize="0.875rem">
                {name || " "}
              </Typography>
            </ButtonBase>
          );
        })}
      </Box>

      <Box mt={5} display="flex" justifyContent="center" alignItems="center" gap={1} minHeight={40}>
        {editingNative ? (
          <Box width={260}>
            <LanguageAutocomplete
              label={t("onboarding.explanationsIn")}
              value={native}
              autoFocus
              onCommit={(language) => {
                setNative(language);
                setEditingNative(false);
              }}
            />
          </Box>
        ) : (
          <Typography variant="body2" color="text.secondary">
            {rich("onboarding.explanationsWillBe", { language: <strong>{languageName(native, true)}</strong> })}{" "}
            <ButtonBase
              onClick={() => setEditingNative(true)}
              sx={{ color: "primary.main", fontWeight: 600, fontSize: "inherit", verticalAlign: "baseline" }}
            >
              {t("onboarding.change")}
            </ButtonBase>
          </Typography>
        )}
      </Box>
    </Box>
  );
}
