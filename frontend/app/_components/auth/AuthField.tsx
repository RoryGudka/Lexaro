"use client";

import { Box, IconButton, InputBase, Typography } from "@mui/material";
import { VisibilityOffOutlined, VisibilityOutlined } from "@mui/icons-material";
import { useId, useState } from "react";

import { useI18n } from "@/_i18n/I18nContext";

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "email" | "password" | "text";
  autoComplete?: string;
  autoFocus?: boolean;
  placeholder?: string;
  hint?: string;
  /** Rendered at the right end of the label row, e.g. a "Forgot password?" link. */
  labelAction?: React.ReactNode;
  disabled?: boolean;
}

/** Labelled input styled like the app's search box. */
export default function AuthField({
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
  autoFocus,
  placeholder,
  hint,
  labelAction,
  disabled,
}: Props) {
  const id = useId();
  const { t } = useI18n();
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === "password";

  return (
    <Box>
      <Box display="flex" alignItems="baseline" justifyContent="space-between" mb={0.75}>
        <Typography component="label" htmlFor={id} sx={{ fontSize: "0.875rem", fontWeight: 600 }}>
          {label}
        </Typography>
        {labelAction}
      </Box>
      <Box
        sx={(theme) => ({
          display: "flex",
          alignItems: "center",
          pl: 1.75,
          pr: isPassword ? 0.5 : 1.75,
          height: 48,
          borderRadius: "12px",
          bgcolor: "background.paper",
          border: `1px solid ${theme.vars.palette.divider}`,
          transition: "border-color .15s, box-shadow .15s",
          "&:hover": { borderColor: theme.vars.palette.text.disabled },
          "&:focus-within": {
            borderColor: theme.vars.palette.primary.main,
            boxShadow: `0 0 0 4px rgba(${theme.vars.palette.primary.mainChannel} / 0.12)`,
          },
        })}
      >
        <InputBase
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          type={isPassword && !revealed ? "password" : type === "email" ? "email" : "text"}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          placeholder={placeholder}
          disabled={disabled}
          fullWidth
          inputProps={{
            spellCheck: false,
            autoCapitalize: "off",
            ...(hint ? { "aria-describedby": `${id}-hint` } : {}),
          }}
          sx={{ fontSize: "1rem" }}
        />
        {isPassword && (
          <IconButton
            size="small"
            onClick={() => setRevealed((r) => !r)}
            aria-label={revealed ? t("auth.hidePassword") : t("auth.showPassword")}
            sx={{ color: "text.secondary" }}
          >
            {revealed ? <VisibilityOffOutlined fontSize="small" /> : <VisibilityOutlined fontSize="small" />}
          </IconButton>
        )}
      </Box>
      {hint && (
        <Typography id={`${id}-hint`} sx={{ fontSize: "0.8125rem", color: "text.secondary", mt: 0.75 }}>
          {hint}
        </Typography>
      )}
    </Box>
  );
}
