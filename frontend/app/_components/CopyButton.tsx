"use client";

import { Check, ContentCopy } from "@mui/icons-material";
import { IconButton, Tooltip } from "@mui/material";
import { useEffect, useState } from "react";

import { useI18n } from "@/_i18n/I18nContext";
import { useToast } from "@/_contexts/ToastContext";

interface Props {
  text: string;
  label?: string;
  disabled?: boolean;
}

export default function CopyButton({ text, label: labelProp, disabled }: Props) {
  const { t } = useI18n();
  const label = labelProp ?? t("copy.copy");
  const [copied, setCopied] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      showToast(t("copy.failed"), "error");
    }
  };

  return (
    <Tooltip title={copied ? t("copy.copied") : label}>
      <span>
        <IconButton size="small" aria-label={label} onClick={handleCopy} disabled={disabled || !text}>
          {copied ? <Check fontSize="small" color="success" /> : <ContentCopy fontSize="small" />}
        </IconButton>
      </span>
    </Tooltip>
  );
}
