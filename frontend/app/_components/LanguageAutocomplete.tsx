"use client";

import { Autocomplete, TextField, type TextFieldProps } from "@mui/material";

import { COMMON_LANGUAGES, endonym } from "@/_lib/languages";

import { useI18n } from "@/_i18n/I18nContext";
import { useState } from "react";

interface Props {
  label: string;
  /** Committed value; edits are only reported via onCommit. */
  value?: string;
  onCommit: (language: string) => void;
  /** Clear the field after committing (for "add language" inputs). */
  clearOnCommit?: boolean;
  exclude?: string[];
  disabled?: boolean;
  placeholder?: string;
  size?: TextFieldProps["size"];
  autoFocus?: boolean;
}

/** Free-solo language picker that commits on select, Enter or blur. */
export default function LanguageAutocomplete({
  label,
  value = "",
  onCommit,
  clearOnCommit,
  exclude = [],
  disabled,
  placeholder,
  size = "small",
  autoFocus,
}: Props) {
  const { t, languageName } = useI18n();
  const [input, setInput] = useState(value);
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setInput(value);
  }

  const excluded = new Set(exclude.map((l) => l.toLowerCase()));
  const options = COMMON_LANGUAGES.filter((l) => !excluded.has(l.toLowerCase()));

  const commit = (raw: string | null) => {
    const language = (raw ?? "").trim().slice(0, 40);
    if (!language) {
      setInput(value);
      return;
    }
    if (language !== value) onCommit(language);
    setInput(clearOnCommit ? "" : language);
  };

  return (
    <Autocomplete
      freeSolo
      autoHighlight
      disabled={disabled}
      options={options}
      filterOptions={(all, { inputValue }) => {
        const q = inputValue.trim().toLowerCase();
        if (!q || q === value.toLowerCase()) return all;
        return all.filter(
          (l) =>
            l.toLowerCase().includes(q) ||
            languageName(l).toLowerCase().includes(q) ||
            endonym(l).toLowerCase().includes(q)
        );
      }}
      renderOption={({ key, ...props }, option) => (
        <li key={key} {...props}>
          {languageName(option, true)}
        </li>
      )}
      clearText={t("common.clear")}
      openText={t("common.open")}
      closeText={t("common.close")}
      inputValue={input}
      value={null}
      onInputChange={(_e, next, reason) => {
        if (reason !== "reset") setInput(next.slice(0, 40));
      }}
      onChange={(_e, next) => commit(typeof next === "string" ? next : null)}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          size={size}
          placeholder={placeholder}
          autoFocus={autoFocus}
          onBlur={() => {
            if (!clearOnCommit && input.trim() !== value) commit(input);
          }}
          slotProps={{
            htmlInput: { ...params.inputProps, maxLength: 40 },
          }}
        />
      )}
    />
  );
}
