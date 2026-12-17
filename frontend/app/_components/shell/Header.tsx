"use client";

import { Box, IconButton, Tooltip } from "@mui/material";
import { BookmarksOutlined, DarkModeOutlined, LightModeOutlined } from "@mui/icons-material";

import AccountButton from "@/_components/shell/AccountButton";
import LanguagePill from "@/_components/shell/LanguagePill";
import LibraryDrawer from "@/_components/shell/LibraryDrawer";
import Link from "next/link";
import Wordmark from "@/_components/shell/Wordmark";
import { useColorScheme } from "@mui/material/styles";
import { useI18n } from "@/_i18n/I18nContext";
import { Suspense, useState } from "react";

function ThemeToggle() {
  const { mode, systemMode, setMode } = useColorScheme();
  const { t } = useI18n();
  const resolved = (mode === "system" ? systemMode : mode) ?? "light";
  const next = resolved === "dark" ? "light" : "dark";
  return (
    <Tooltip title={t(next === "dark" ? "theme.toDark" : "theme.toLight")}>
      <IconButton aria-label={t(next === "dark" ? "theme.toDark" : "theme.toLight")} onClick={() => setMode(next)} size="small">
        {resolved === "dark" ? <LightModeOutlined fontSize="small" /> : <DarkModeOutlined fontSize="small" />}
      </IconButton>
    </Tooltip>
  );
}

export default function Header() {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const { t } = useI18n();

  return (
    <Box
      component="header"
      sx={(theme) => ({
        position: "sticky",
        top: 0,
        zIndex: theme.zIndex.appBar,
        backdropFilter: "saturate(180%) blur(12px)",
        backgroundColor: `rgba(${theme.vars.palette.background.defaultChannel} / 0.82)`,
        borderBottom: `1px solid ${theme.vars.palette.divider}`,
      })}
    >
      <Box
        sx={{
          maxWidth: 1080,
          mx: "auto",
          px: { xs: 1.5, sm: 3 },
          height: { xs: 56, sm: 64 },
          display: "flex",
          alignItems: "center",
          gap: { xs: 0.5, sm: 1 },
        }}
      >
        <Box component={Link} href="/" aria-label={t("header.home")} sx={{ textDecoration: "none", mr: "auto" }}>
          <Wordmark />
        </Box>
        <LanguagePill />
        <Tooltip title={t("header.library")}>
          <IconButton aria-label={t("header.libraryAria")} onClick={() => setLibraryOpen(true)} size="small">
            <BookmarksOutlined fontSize="small" />
          </IconButton>
        </Tooltip>
        <ThemeToggle />
        <Suspense fallback={null}>
          <AccountButton />
        </Suspense>
      </Box>
      <LibraryDrawer open={libraryOpen} onClose={() => setLibraryOpen(false)} />
    </Box>
  );
}
