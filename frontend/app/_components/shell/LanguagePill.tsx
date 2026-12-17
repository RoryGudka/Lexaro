"use client";

import { ArrowBack, Check, ChevronRight, East, ExpandMore, Search } from "@mui/icons-material";
import { Box, ButtonBase, IconButton, InputBase, Popover, Skeleton, Typography } from "@mui/material";
import { COMMON_LANGUAGES, endonym, languageShort } from "@/_lib/languages";
import { useMemo, useState } from "react";

import type { MessageKey } from "@/_i18n/translate";
import type { Profile } from "@/_lib/contract";
import { useI18n } from "@/_i18n/I18nContext";
import { useSettings } from "@/_contexts/SettingsContext";

type Field = keyof Profile;

const FIELD_LABELS: Record<Field, { row: MessageKey; title: MessageKey }> = {
  targetLanguage: { row: "languages.learning", title: "languages.learningTitle" },
  nativeLanguage: { row: "languages.speak", title: "languages.speakTitle" },
};

/** The endonym, unless it's what the UI already shows. */
const secondaryName = (shown: string, language: string) => {
  const native = endonym(language);
  return native && native.toLowerCase() !== shown.toLowerCase() ? native : "";
};

function LanguageRow({ field, value, onClick }: { field: Field; value: string; onClick: () => void }) {
  const { t, languageName } = useI18n();
  const shown = languageName(value, true);
  const native = secondaryName(shown, value);
  return (
    <ButtonBase
      onClick={onClick}
      aria-label={t("languages.rowAria", { label: t(FIELD_LABELS[field].row), language: shown })}
      sx={{
        width: "100%",
        justifyContent: "flex-start",
        textAlign: "left",
        gap: 1.5,
        px: 2,
        py: 1.5,
        borderRadius: "12px",
        transition: "background-color .12s",
        "&:hover": { bgcolor: "action.hover" },
      }}
    >
      <Box flex={1} minWidth={0}>
        <Typography sx={{ fontSize: "0.75rem", color: "text.secondary", fontWeight: 500, lineHeight: 1.4 }}>
          {t(FIELD_LABELS[field].row)}
        </Typography>
        <Box display="flex" alignItems="baseline" gap={1} minWidth={0}>
          <Typography noWrap sx={{ fontSize: "1.0625rem", fontWeight: 600, lineHeight: 1.4 }}>
            {shown}
          </Typography>
          {native && (
            <Typography noWrap sx={{ fontSize: "0.875rem", color: "text.secondary" }}>
              {native}
            </Typography>
          )}
        </Box>
      </Box>
      <ChevronRight sx={{ color: "text.disabled", fontSize: 20 }} />
    </ButtonBase>
  );
}

interface PickerProps {
  field: Field;
  current: string;
  onBack: () => void;
  onPick: (language: string) => void;
}

function LanguagePicker({ field, current, onBack, onPick }: PickerProps) {
  const { t, languageName } = useI18n();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...COMMON_LANGUAGES].sort((a, b) => languageName(a, true).localeCompare(languageName(b, true)));
    const starts = (l: string) => l.toLowerCase().startsWith(q) || languageName(l).toLowerCase().startsWith(q);
    const matches = q
      ? sorted
          .filter(
            (l) =>
              l.toLowerCase().includes(q) ||
              languageName(l).toLowerCase().includes(q) ||
              endonym(l).toLowerCase().includes(q)
          )
          .sort((a, b) => Number(!starts(a)) - Number(!starts(b)))
      : sorted;
    // Offer the typed name only when it isn't a language we list.
    const custom = q && matches.length === 0 ? [{ value: query.trim().slice(0, 40), custom: true }] : [];
    return [...matches.map((value) => ({ value, custom: false })), ...custom];
  }, [query, languageName]);

  const pick = (index: number) => {
    const item = items[index];
    if (item) onPick(item.custom ? item.value.charAt(0).toLocaleUpperCase() + item.value.slice(1) : item.value);
  };

  return (
    <Box>
      <Box display="flex" alignItems="center" gap={0.5} px={1} pt={1}>
        <IconButton size="small" onClick={onBack} aria-label={t("common.back")}>
          <ArrowBack fontSize="small" />
        </IconButton>
        <Typography fontWeight={600}>{t(FIELD_LABELS[field].title)}</Typography>
      </Box>
      <Box px={1.5} pt={1} pb={1}>
        <Box
          sx={(theme) => ({
            display: "flex",
            alignItems: "center",
            gap: 1,
            px: 1.5,
            height: 40,
            borderRadius: "10px",
            bgcolor: "action.hover",
            border: "1px solid transparent",
            transition: "border-color .12s, background-color .12s",
            "&:focus-within": { borderColor: theme.vars.palette.primary.main, bgcolor: "background.paper" },
          })}
        >
          <Search sx={{ fontSize: 18, color: "text.secondary" }} />
          <InputBase
            autoFocus
            fullWidth
            value={query}
            placeholder={t("languages.search")}
            onChange={(e) => {
              setQuery(e.target.value.slice(0, 40));
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((i) => Math.min(i + 1, items.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                pick(active);
              }
            }}
            inputProps={{ "aria-label": t("languages.search") }}
            sx={{ fontSize: "0.9375rem" }}
          />
        </Box>
      </Box>
      <Box role="listbox" sx={{ maxHeight: 300, overflowY: "auto", px: 1, pb: 1 }}>
        {items.map((item, i) => {
          const selected = !item.custom && item.value === current;
          const shown = item.custom ? item.value : languageName(item.value, true);
          const native = item.custom ? "" : secondaryName(shown, item.value);
          return (
            <ButtonBase
              key={`${item.custom}:${item.value}`}
              role="option"
              aria-selected={selected}
              onClick={() => pick(i)}
              onMouseEnter={() => setActive(i)}
              ref={(el) => {
                if (i === active && el) el.scrollIntoView({ block: "nearest" });
              }}
              sx={{
                width: "100%",
                justifyContent: "flex-start",
                textAlign: "left",
                gap: 1,
                px: 1.5,
                py: 1,
                borderRadius: "8px",
                bgcolor: i === active ? "action.hover" : "transparent",
              }}
            >
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: selected ? 600 : 400 }}>
                {item.custom ? t("languages.useCustom", { name: item.value }) : shown}
              </Typography>
              {native && (
                <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary" }} noWrap>
                  {native}
                </Typography>
              )}
              <Box flex={1} />
              {selected && <Check sx={{ fontSize: 18, color: "primary.main" }} />}
            </ButtonBase>
          );
        })}
      </Box>
    </Box>
  );
}

export default function LanguagePill() {
  const { profile, ready, onboarded, updateProfile, swapLanguages } = useSettings();
  const { t, languageName } = useI18n();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [editing, setEditing] = useState<Field | null>(null);
  const { nativeLanguage, targetLanguage } = profile;

  if (!ready) return <Skeleton variant="rounded" width={150} height={34} sx={{ borderRadius: 999 }} />;
  if (!onboarded) return null;

  const pick = (field: Field, language: string) => {
    const other: Field = field === "targetLanguage" ? "nativeLanguage" : "targetLanguage";
    // Choosing the other side's language swaps the pair instead of making them equal.
    if (language.toLowerCase() === profile[other].toLowerCase()) swapLanguages();
    else updateProfile({ [field]: language });
    setAnchor(null);
  };

  return (
    <>
      <ButtonBase
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        aria-label={t("languages.pillAria", { native: languageName(nativeLanguage), target: languageName(targetLanguage) })}
        sx={{
          height: 34,
          px: 1.5,
          gap: 0.75,
          borderRadius: 999,
          border: 1,
          borderColor: "divider",
          bgcolor: "background.paper",
          fontSize: "0.875rem",
          fontWeight: 500,
          color: "text.primary",
          transition: "border-color .15s",
          "&:hover": { borderColor: "text.disabled" },
        }}
      >
        <Box component="span" sx={{ color: "text.secondary", display: { xs: "none", sm: "inline" } }}>
          {languageName(nativeLanguage, true)}
        </Box>
        <Box component="span" sx={{ color: "text.secondary", display: { xs: "inline", sm: "none" } }}>
          {languageShort(nativeLanguage)}
        </Box>
        <East sx={{ fontSize: 14, color: "text.disabled" }} />
        <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>
          {languageName(targetLanguage, true)}
        </Box>
        <Box component="span" sx={{ display: { xs: "inline", sm: "none" } }}>
          {languageShort(targetLanguage)}
        </Box>
        <ExpandMore sx={{ fontSize: 18, color: "text.secondary", mr: -0.5 }} />
      </ButtonBase>
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          transition: { onExited: () => setEditing(null) },
          paper: {
            sx: {
              width: 320,
              maxWidth: "calc(100vw - 24px)",
              mt: 1,
              borderRadius: "16px",
              border: 1,
              borderColor: "divider",
              boxShadow: "0 16px 40px -12px rgba(30, 25, 15, 0.22)",
              overflow: "hidden",
            },
          },
        }}
      >
        {editing ? (
          <LanguagePicker
            field={editing}
            current={profile[editing]}
            onBack={() => setEditing(null)}
            onPick={(language) => pick(editing, language)}
          />
        ) : (
          <Box p={1}>
            <LanguageRow field="targetLanguage" value={targetLanguage} onClick={() => setEditing("targetLanguage")} />
            <Box mx={2} my={0.5} sx={{ borderTop: 1, borderColor: "divider" }} />
            <LanguageRow field="nativeLanguage" value={nativeLanguage} onClick={() => setEditing("nativeLanguage")} />
          </Box>
        )}
      </Popover>
    </>
  );
}
