"use client";

import { ArrowUpward, AutoAwesomeOutlined } from "@mui/icons-material";
import { Box, ButtonBase, IconButton, InputBase, Typography } from "@mui/material";
import type { LookupError, LookupState } from "@/_hooks/useLookup";

import ErrorNotice from "@/_components/results/ErrorNotice";
import Markdown from "@/_components/Markdown";
import { useI18n } from "@/_i18n/I18nContext";
import { useState } from "react";

type T = ReturnType<typeof useI18n>["t"];

interface Props {
  state: LookupState;
  onAsk: (question: string) => void;
}

/** Suggested questions, in the UI language (the answer comes back in the explanations language). */
const suggestionsFor = (state: LookupState, t: T): string[] => {
  const result = state.result;
  if (result?.kind === "word") {
    const entries = result.entries ?? [];
    const entry = entries[0];
    const other = entry?.related?.[0];
    return [
      entries.length > 1 ? t("ask.word.whenEach") : t("ask.word.moreExamples"),
      other ? t("ask.word.differentFrom", { word: other }) : t("ask.word.formality"),
      entry?.forms?.length ? t("ask.word.formsTable") : t("ask.word.collocations"),
      t("ask.word.origin"),
    ];
  }
  return [t("ask.sentence.grammar"), t("ask.sentence.casual"), t("ask.sentence.polite"), t("ask.sentence.similar")];
};

function TypingDots({ label }: { label: string }) {
  return (
    <Box display="inline-flex" gap={0.5} py={1} role="status" aria-label={label}>
      {[0, 1, 2].map((i) => (
        <Box
          key={i}
          sx={{
            width: 6,
            height: 6,
            borderRadius: "50%",
            bgcolor: "text.disabled",
            animation: "ud-blink 1.2s infinite",
            animationDelay: `${i * 0.2}s`,
          }}
        />
      ))}
    </Box>
  );
}

export default function AskPanel({ state, onAsk }: Props) {
  const { t } = useI18n();
  const [input, setInput] = useState("");
  const { thread, asking, askError } = state;
  const asked = new Set(thread.filter((m) => m.role === "user").map((m) => m.content));
  const suggestions = suggestionsFor(state, t).filter((s) => !asked.has(s));

  const send = (text: string) => {
    if (!text.trim() || asking) return;
    onAsk(text);
    setInput("");
  };

  return (
    <Box component="section" aria-label={t("ask.section")} sx={{ mt: 4 }}>
      <Box display="flex" alignItems="center" gap={1} mb={1.5}>
        <AutoAwesomeOutlined sx={{ fontSize: 18, color: "primary.main" }} />
        <Typography fontWeight={600}>{t("ask.title")}</Typography>
      </Box>

      {thread.length > 0 && (
        <Box display="flex" flexDirection="column" gap={2} mb={2.5}>
          {thread.map((message) =>
            message.role === "user" ? (
              <Box
                key={message.id}
                sx={{
                  alignSelf: "flex-end",
                  maxWidth: "85%",
                  px: 2,
                  py: 1.25,
                  borderRadius: "18px 18px 4px 18px",
                  bgcolor: "primary.main",
                  color: "primary.contrastText",
                  whiteSpace: "pre-wrap",
                  overflowWrap: "anywhere",
                  animation: "ud-fade-up .2s ease both",
                }}
              >
                {message.content}
              </Box>
            ) : (
              <Box
                key={message.id}
                sx={{
                  bgcolor: "background.paper",
                  border: 1,
                  borderColor: "divider",
                  borderRadius: "4px 18px 18px 18px",
                  px: { xs: 2, sm: 2.5 },
                  py: 1.5,
                  animation: "ud-fade-up .2s ease both",
                }}
              >
                {message.content ? <Markdown content={message.content} /> : <TypingDots label={t("ask.thinking")} />}
              </Box>
            )
          )}
        </Box>
      )}

      {askError && (
        <Box mb={2}>
          <ErrorNotice error={askError as LookupError} />
        </Box>
      )}

      {!asking && suggestions.length > 0 && (
        <Box display="flex" flexWrap="wrap" gap={1} mb={1.5}>
          {suggestions.map((suggestion) => (
            <ButtonBase
              key={suggestion}
              onClick={() => send(suggestion)}
              sx={{
                px: 1.5,
                py: 0.75,
                borderRadius: 999,
                border: 1,
                borderColor: "divider",
                fontSize: "0.875rem",
                color: "text.secondary",
                bgcolor: "background.paper",
                transition: "border-color .12s, color .12s",
                "&:hover": { borderColor: "primary.main", color: "primary.main" },
              }}
            >
              {suggestion}
            </ButtonBase>
          ))}
        </Box>
      )}

      <Box
        component="form"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        sx={(theme) => ({
          display: "flex",
          alignItems: "flex-end",
          gap: 1,
          pl: 2,
          pr: 0.75,
          py: 0.75,
          borderRadius: "16px",
          border: `1px solid ${theme.vars.palette.divider}`,
          bgcolor: "background.paper",
          "&:focus-within": {
            borderColor: theme.vars.palette.primary.main,
            boxShadow: `0 0 0 4px rgba(${theme.vars.palette.primary.mainChannel} / 0.12)`,
          },
        })}
      >
        <InputBase
          value={input}
          onChange={(e) => setInput(e.target.value.slice(0, 2000))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send(input);
            }
          }}
          placeholder={t("ask.placeholder")}
          multiline
          maxRows={6}
          fullWidth
          inputProps={{ "aria-label": t("ask.inputAria") }}
          sx={{ py: 0.75 }}
        />
        <IconButton
          type="submit"
          aria-label={t("ask.send")}
          disabled={!input.trim() || asking}
          sx={{
            bgcolor: "primary.main",
            color: "primary.contrastText",
            width: 34,
            height: 34,
            "&:hover": { bgcolor: "primary.dark" },
            "&.Mui-disabled": { bgcolor: "action.hover", color: "text.disabled" },
          }}
        >
          <ArrowUpward fontSize="small" />
        </IconButton>
      </Box>
    </Box>
  );
}
