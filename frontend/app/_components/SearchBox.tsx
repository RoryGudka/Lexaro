"use client";

import { ArrowForward, Close, Search } from "@mui/icons-material";
import { Box, IconButton, InputBase } from "@mui/material";
import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/_i18n/I18nContext";

interface Props {
  value: string;
  onSubmit: (query: string) => void;
  placeholder: string;
  size?: "hero" | "compact";
  autoFocus?: boolean;
}

const MAX_LENGTH = 500;

export default function SearchBox({ value, onSubmit, placeholder, size = "compact", autoFocus }: Props) {
  const [input, setInput] = useState(value);
  const [lastValue, setLastValue] = useState(value);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const hero = size === "hero";
  const { t } = useI18n();

  if (value !== lastValue) {
    setLastValue(value);
    setInput(value);
  }

  // "/" focuses the search box from anywhere.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, [contenteditable=true]");
      if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const submit = () => {
    const query = input.trim();
    if (!query) return;
    onSubmit(query);
    if (!hero) inputRef.current?.blur();
  };

  return (
    <Box
      component="form"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      sx={(theme) => ({
        display: "flex",
        alignItems: "center",
        gap: 1,
        px: hero ? 2.5 : 2,
        py: hero ? 1.25 : 0.5,
        minHeight: hero ? 64 : 52,
        borderRadius: hero ? "22px" : "16px",
        bgcolor: "background.paper",
        border: `1px solid ${theme.vars.palette.divider}`,
        boxShadow: hero
          ? "0 1px 2px rgba(0,0,0,0.04), 0 12px 32px -12px rgba(30, 25, 15, 0.18)"
          : "0 1px 2px rgba(0,0,0,0.04)",
        transition: "border-color .15s, box-shadow .15s",
        "&:focus-within": {
          borderColor: theme.vars.palette.primary.main,
          boxShadow: `0 0 0 4px rgba(${theme.vars.palette.primary.mainChannel} / 0.12)`,
        },
      })}
    >
      <Search sx={{ color: "text.secondary", fontSize: hero ? 26 : 22 }} />
      <InputBase
        inputRef={inputRef}
        value={input}
        onChange={(e) => setInput(e.target.value.replace(/\n/g, " ").slice(0, MAX_LENGTH))}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
          if (e.key === "Escape") setInput("");
        }}
        placeholder={placeholder}
        autoFocus={autoFocus}
        multiline
        maxRows={4}
        fullWidth
        inputProps={{ "aria-label": t("search.aria"), enterKeyHint: "search", spellCheck: false, autoCapitalize: "off" }}
        sx={{ fontSize: hero ? { xs: "1.125rem", sm: "1.25rem" } : "1.0625rem", py: 0.5, "& textarea": { lineHeight: 1.45 } }}
      />
      {input && (
        <IconButton
          size="small"
          aria-label={t("search.clear")}
          onClick={() => {
            setInput("");
            inputRef.current?.focus();
          }}
          sx={{ color: "text.secondary" }}
        >
          <Close fontSize="small" />
        </IconButton>
      )}
      <IconButton
        type="submit"
        aria-label={t("search.submit")}
        disabled={!input.trim()}
        sx={{
          bgcolor: "primary.main",
          color: "primary.contrastText",
          width: hero ? 42 : 36,
          height: hero ? 42 : 36,
          flexShrink: 0,
          "&:hover": { bgcolor: "primary.dark" },
          "&.Mui-disabled": { bgcolor: "action.hover", color: "text.disabled" },
        }}
      >
        <ArrowForward fontSize="small" />
      </IconButton>
    </Box>
  );
}
