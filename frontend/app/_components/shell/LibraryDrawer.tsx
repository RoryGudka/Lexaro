"use client";

import { Box, Button, ButtonBase, Drawer, IconButton, Tooltip, Typography } from "@mui/material";
import { Close, DeleteOutline, Star } from "@mui/icons-material";

import { SERIF_STACK } from "@/_lib/theme";
import { languageTag } from "@/_lib/languages";
import { useLibrary } from "@/_hooks/useLibrary";
import { useRouter } from "next/navigation";
import { useI18n } from "@/_i18n/I18nContext";
import { useState } from "react";

interface Props {
  open: boolean;
  onClose: () => void;
}

const rowSx = {
  display: "flex",
  alignItems: "center",
  gap: 1,
  px: 1.5,
  py: 1.25,
  borderRadius: "12px",
  cursor: "pointer",
  textAlign: "left",
  width: "100%",
  border: 0,
  bgcolor: "transparent",
  color: "inherit",
  font: "inherit",
  transition: "background-color .12s",
  "&:hover": { bgcolor: "action.hover" },
  "&:hover .row-action": { opacity: 1 },
} as const;

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <Box textAlign="center" py={8} px={3}>
      <Typography fontWeight={600}>{title}</Typography>
      <Typography variant="body2" color="text.secondary" mt={0.5}>
        {body}
      </Typography>
    </Box>
  );
}

export default function LibraryDrawer({ open, onClose }: Props) {
  const [tab, setTab] = useState<"saved" | "history">("saved");
  const { saved, history, toggleSaved, removeHistory, clearHistory } = useLibrary();
  const router = useRouter();
  const { t } = useI18n();

  const go = (query: string) => {
    onClose();
    router.push(`/?q=${encodeURIComponent(query)}`);
  };

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      slotProps={{ paper: { sx: { width: 380, maxWidth: "100vw" } } }}
    >
      <Box display="flex" alignItems="center" px={2.5} pt={2} pb={1}>
        <Typography variant="h2" fontSize="1.5rem" flex={1}>
          {t("library.title")}
        </Typography>
        <IconButton onClick={onClose} aria-label={t("library.close")}>
          <Close />
        </IconButton>
      </Box>
      <Box
        role="tablist"
        aria-label={t("library.sections")}
        sx={{ mx: 2.5, mt: 0.5, p: 0.5, display: "flex", gap: 0.5, borderRadius: 999, bgcolor: "action.hover" }}
      >
        {(
          [
            ["saved", saved.length ? t("library.savedCount", { count: saved.length }) : t("library.saved")],
            ["history", t("library.recent")],
          ] as const
        ).map(([value, label]) => (
          <ButtonBase
            key={value}
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            sx={{
              flex: 1,
              py: 0.75,
              borderRadius: 999,
              fontSize: "0.875rem",
              fontWeight: 600,
              color: tab === value ? "text.primary" : "text.secondary",
              bgcolor: tab === value ? "background.paper" : "transparent",
              boxShadow: tab === value ? "0 1px 3px rgba(0,0,0,0.12)" : "none",
              transition: "background-color .15s, color .15s",
            }}
          >
            {label}
          </ButtonBase>
        ))}
      </Box>
      <Box px={1} py={1.5} flex={1} overflow="auto">
        {tab === "saved" &&
          (saved.length === 0 ? (
            <Empty title={t("library.savedEmptyTitle")} body={t("library.savedEmptyBody")} />
          ) : (
            saved.map((word) => (
              <Box key={`${word.targetLanguage}:${word.headword}`} component="div" sx={rowSx} onClick={() => go(word.headword)}>
                <Box flex={1} minWidth={0}>
                  <Box display="flex" alignItems="baseline" gap={1}>
                    <Typography
                      lang={languageTag(word.targetLanguage)}
                      sx={{ fontFamily: SERIF_STACK, fontSize: "1.15rem", fontWeight: 500 }}
                    >
                      {word.headword}
                    </Typography>
                    {word.reading && (
                      <Typography variant="body2" color="text.secondary" noWrap>
                        {word.reading}
                      </Typography>
                    )}
                  </Box>
                  <Typography variant="body2" color="text.secondary" noWrap>
                    {word.meaning}
                  </Typography>
                </Box>
                <Tooltip title={t("library.removeSaved")}>
                  <IconButton
                    size="small"
                    aria-label={t("library.removeSavedAria", { word: word.headword })}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSaved(word);
                    }}
                  >
                    <Star fontSize="small" sx={{ color: "#e0a526" }} />
                  </IconButton>
                </Tooltip>
              </Box>
            ))
          ))}
        {tab === "history" &&
          (history.length === 0 ? (
            <Empty title={t("library.historyEmptyTitle")} body={t("library.historyEmptyBody")} />
          ) : (
            <>
              {history.map((item) => (
                <Box key={`${item.at}:${item.query}`} sx={rowSx} onClick={() => go(item.query)}>
                  <Box flex={1} minWidth={0}>
                    <Typography lang={languageTag(item.targetLanguage)} noWrap fontWeight={500}>
                      {item.query}
                    </Typography>
                    {item.summary && (
                      <Typography variant="body2" color="text.secondary" noWrap>
                        {item.summary}
                      </Typography>
                    )}
                  </Box>
                  <IconButton
                    className="row-action"
                    size="small"
                    aria-label={t("library.removeHistoryAria", { query: item.query })}
                    sx={{ opacity: { xs: 1, md: 0 }, transition: "opacity .12s" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeHistory(item);
                    }}
                  >
                    <Close fontSize="small" />
                  </IconButton>
                </Box>
              ))}
              <Box textAlign="center" pt={2}>
                <Button size="small" color="inherit" startIcon={<DeleteOutline />} onClick={clearHistory}>
                  {t("library.clearHistory")}
                </Button>
              </Box>
            </>
          ))}
      </Box>
    </Drawer>
  );
}
