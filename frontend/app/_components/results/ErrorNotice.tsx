"use client";

import { APP_STORE_URL, usePlans } from "@/_lib/plans";
import { Alert, Box, Button } from "@mui/material";

import type { ClientErrorCode } from "@/_lib/api";
import Link from "next/link";
import type { LookupError } from "@/_hooks/useLookup";
import type { MessageKey } from "@/_i18n/translate";
import type { Plan } from "@/_lib/contract";
import { useI18n } from "@/_i18n/I18nContext";
import { useSettings } from "@/_contexts/SettingsContext";
import { useSignInHref } from "@/_components/shell/AccountButton";

interface Props {
  error: LookupError;
  onRetry?: () => void;
}

/** Localized copy by error code; the server's (English) message is never shown. */
const ERROR_KEYS: Record<Exclude<ClientErrorCode, "DAILY_LIMIT" | "MONTHLY_LIMIT">, MessageKey> = {
  BAD_REQUEST: "error.BAD_REQUEST",
  UNAUTHORIZED: "error.UNAUTHORIZED",
  NOT_FOUND: "error.NOT_FOUND",
  CONFLICT: "error.CONFLICT",
  CAPACITY: "error.CAPACITY",
  RATE_LIMITED: "error.RATE_LIMITED",
  UPSTREAM: "error.UPSTREAM",
  INTERNAL: "error.INTERNAL",
  NETWORK: "error.NETWORK",
};

export default function ErrorNotice({ error, onRetry }: Props) {
  const { authState, usage, entitlement } = useSettings();
  const { t, resetText } = useI18n();
  const signInHref = useSignInHref();
  const signedOut = authState === "signed-out";
  const plan: Plan = signedOut ? "guest" : (usage?.plan ?? entitlement?.plan ?? "free");

  const daily = error.code === "DAILY_LIMIT";
  const monthly = error.code === "MONTHLY_LIMIT";
  const limited = daily || monthly;
  // Signed-in Free users who run out are told about Pro (sold in the iOS app only, for now).
  const upsell = daily && plan === "free";
  const plans = usePlans(upsell);
  const showSignIn = daily && signedOut;
  const showApp = upsell && !!APP_STORE_URL;
  const retryable = !limited && error.code !== "BAD_REQUEST" && error.code !== "CONFLICT" && !!onRetry;

  let lines: string[];
  if (daily) {
    const reset = usage?.daily?.resetsAt ? resetText(usage.daily.resetsAt) : "";
    if (plan === "guest") lines = [t("error.dailyGuest"), reset];
    else if (plan === "pro") lines = [t("error.dailyPro"), reset];
    else
      lines = [
        `${t("error.dailyFree")} ${reset}`.trim(),
        t("error.dailyFreePro", { daily: plans.pro.dailySearches, monthly: plans.pro.monthlySearches }),
      ];
  } else if (monthly) {
    lines = [t("error.monthly"), usage?.monthly?.resetsAt ? resetText(usage.monthly.resetsAt) : ""];
  } else {
    lines = [t(ERROR_KEYS[error.code as keyof typeof ERROR_KEYS] ?? "error.INTERNAL")];
  }
  if (!upsell) lines = [lines.filter(Boolean).join(" ")];

  return (
    <Alert
      severity={limited ? "info" : "warning"}
      variant="outlined"
      sx={{ borderRadius: "12px", bgcolor: "background.paper", alignItems: "center" }}
      action={
        showSignIn ? (
          <Button component={Link} href={signInHref} size="small" variant="contained">
            {t("common.signIn")}
          </Button>
        ) : showApp ? (
          <Button
            component="a"
            href={APP_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            size="small"
            variant="contained"
            sx={{ whiteSpace: "nowrap" }}
          >
            {t("error.getIosApp")}
          </Button>
        ) : retryable ? (
          <Button size="small" color="inherit" onClick={onRetry}>
            {t("common.tryAgain")}
          </Button>
        ) : undefined
      }
    >
      {lines.map((line, i) => (
        <Box key={i} component="span" display="block" mt={i ? 0.5 : 0}>
          {line}
        </Box>
      ))}
    </Alert>
  );
}
