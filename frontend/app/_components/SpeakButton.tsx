"use client";

import { IconButton, Tooltip } from "@mui/material";
import { StopCircleOutlined, VolumeUp } from "@mui/icons-material";
import { useEffect, useState, useSyncExternalStore } from "react";

import { languageTag } from "@/_lib/languages";
import { useI18n } from "@/_i18n/I18nContext";

const subscribe = () => () => {};
const useSpeechSupported = () =>
  useSyncExternalStore(
    subscribe,
    () => "speechSynthesis" in window,
    () => false
  );

interface Props {
  text: string;
  language: string;
}

export default function SpeakButton({ text, language }: Props) {
  const supported = useSpeechSupported();
  const { t } = useI18n();
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    return () => {
      if (speaking) window.speechSynthesis.cancel();
    };
  }, [speaking]);

  if (!supported || !text) return null;

  const handleClick = () => {
    const synth = window.speechSynthesis;
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      return;
    }
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const tag = languageTag(language);
    if (tag) {
      utterance.lang = tag;
      const prefix = tag.split("-")[0];
      const voices = synth.getVoices();
      const voice =
        voices.find((v) => v.lang === tag) ?? voices.find((v) => v.lang.startsWith(prefix));
      if (voice) utterance.voice = voice;
    }
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(utterance);
  };

  const label = speaking ? t("speak.stop") : t("speak.pronounce", { text });
  return (
    <Tooltip title={label}>
      <IconButton size="small" aria-label={label} onClick={handleClick}>
        {speaking ? <StopCircleOutlined fontSize="small" /> : <VolumeUp fontSize="small" />}
      </IconButton>
    </Tooltip>
  );
}
