"use client";

import { Box } from "@mui/material";
import { useI18n } from "@/_i18n/I18nContext";
import { useRef } from "react";

interface Props {
  value: string;
  onChange: (value: string) => void;
  /** Called when all digits have been entered. */
  onComplete?: (value: string) => void;
  length?: number;
  disabled?: boolean;
  autoFocus?: boolean;
}

/** One box per digit, with paste, backspace and arrow-key support. */
export default function CodeInput({ value, onChange, onComplete, length = 6, disabled, autoFocus }: Props) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const { t } = useI18n();
  const digits = Array.from({ length }, (_, i) => value[i] ?? "");

  const focus = (index: number) => {
    const el = refs.current[Math.max(0, Math.min(length - 1, index))];
    el?.focus();
    el?.select();
  };

  const write = (start: number, input: string) => {
    const clean = input.replace(/\D/g, "");
    if (!clean) return;
    const next = (value.slice(0, start) + clean).slice(0, length);
    onChange(next);
    focus(next.length);
    if (next.length === length) onComplete?.(next);
  };

  return (
    <Box display="flex" gap={{ xs: 0.75, sm: 1 }} justifyContent="space-between" role="group" aria-label={t("auth.codeGroup")}>
      {digits.map((digit, i) => (
        <Box
          key={i}
          component="input"
          ref={(el: HTMLInputElement | null) => {
            refs.current[i] = el;
          }}
          value={digit}
          disabled={disabled}
          autoFocus={autoFocus && i === 0}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          aria-label={t("auth.digit", { n: i + 1 })}
          maxLength={length}
          onFocus={(e: React.FocusEvent<HTMLInputElement>) => e.target.select()}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => write(i, e.target.value)}
          onPaste={(e: React.ClipboardEvent<HTMLInputElement>) => {
            e.preventDefault();
            write(i, e.clipboardData.getData("text"));
          }}
          onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
            if (e.key === "Backspace") {
              e.preventDefault();
              if (digit) onChange(value.slice(0, i) + value.slice(i + 1));
              else if (i > 0) {
                onChange(value.slice(0, i - 1) + value.slice(i));
                focus(i - 1);
              }
            } else if (e.key === "ArrowLeft") focus(i - 1);
            else if (e.key === "ArrowRight") focus(i + 1);
          }}
          sx={(theme) => ({
            width: "100%",
            minWidth: 0,
            maxWidth: 56,
            height: 60,
            textAlign: "center",
            fontSize: "1.5rem",
            fontWeight: 600,
            fontFamily: "inherit",
            color: "text.primary",
            bgcolor: "background.paper",
            border: `1px solid ${digit ? theme.vars.palette.text.disabled : theme.vars.palette.divider}`,
            borderRadius: "12px",
            outline: "none",
            caretColor: theme.vars.palette.primary.main,
            transition: "border-color .15s, box-shadow .15s",
            "&:focus": {
              borderColor: theme.vars.palette.primary.main,
              boxShadow: `0 0 0 4px rgba(${theme.vars.palette.primary.mainChannel} / 0.12)`,
            },
          })}
        />
      ))}
    </Box>
  );
}
