"use client";

import { ArrowBack, CheckCircleOutline, ErrorOutline, MarkEmailReadOutlined } from "@mui/icons-material";
import { Box, Button, ButtonBase, CircularProgress, Typography } from "@mui/material";
import { AuthMessage, authErrorMessage, googleEnabled } from "@/_lib/auth";
import {
  autoSignIn,
  confirmResetPassword,
  confirmSignUp,
  resendSignUpCode,
  resetPassword,
  signIn,
  signInWithRedirect,
  signUp,
} from "aws-amplify/auth";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import AuthField from "@/_components/auth/AuthField";
import CodeInput from "@/_components/auth/CodeInput";
import GoogleButton from "@/_components/auth/GoogleButton";
import type { MessageKey } from "@/_i18n/translate";
import { useAuth } from "@/_contexts/AuthContext";
import { useI18n } from "@/_i18n/I18nContext";

export type AuthMode = "sign-in" | "sign-up" | "confirm" | "forgot" | "reset";

type HeadingKeys = { title: MessageKey; em: MessageKey };

const COPY: Record<AuthMode, HeadingKeys & { subtitle?: MessageKey }> = {
  "sign-in": { title: "auth.signIn.title", em: "auth.signIn.titleEm", subtitle: "auth.signIn.subtitle" },
  "sign-up": { title: "auth.signUp.title", em: "auth.signUp.titleEm", subtitle: "auth.signUp.subtitle" },
  confirm: { title: "auth.confirm.title", em: "auth.confirm.titleEm" },
  forgot: { title: "auth.forgot.title", em: "auth.forgot.titleEm", subtitle: "auth.forgot.subtitle" },
  reset: { title: "auth.reset.title", em: "auth.reset.titleEm" },
};

const SUBMIT_LABELS: Record<AuthMode, MessageKey> = {
  "sign-in": "auth.submit.signIn",
  "sign-up": "auth.submit.signUp",
  confirm: "auth.submit.confirm",
  forgot: "auth.submit.forgot",
  reset: "auth.submit.reset",
};

const PERKS: MessageKey[] = ["auth.perk.allowance", "auth.perk.devices"];
const RESEND_SECONDS = 30;

/** Only same-site paths are allowed as post-sign-in destinations. */
const safeRedirect = (value: string | null) => (value && /^\/(?!\/)/.test(value) ? value : "/");

function Notice({ tone, children }: { tone: "error" | "info"; children: React.ReactNode }) {
  return (
    <Box
      role={tone === "error" ? "alert" : "status"}
      sx={(theme) => {
        const color = tone === "error" ? theme.vars.palette.error : theme.vars.palette.primary;
        return {
          display: "flex",
          gap: 1,
          alignItems: "flex-start",
          px: 1.75,
          py: 1.25,
          borderRadius: "12px",
          fontSize: "0.875rem",
          lineHeight: 1.5,
          color: color.main,
          bgcolor: `rgba(${color.mainChannel} / 0.08)`,
          animation: "ud-fade-up .2s ease both",
        };
      }}
    >
      {tone === "error" ? (
        <ErrorOutline sx={{ fontSize: 18, mt: "1px" }} />
      ) : (
        <CheckCircleOutline sx={{ fontSize: 18, mt: "1px" }} />
      )}
      <span>{children}</span>
    </Box>
  );
}

function TextLink({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <ButtonBase
      onClick={onClick}
      sx={{
        color: "primary.main",
        fontWeight: 600,
        fontSize: "inherit",
        verticalAlign: "baseline",
        "&:hover": { textDecoration: "underline" },
      }}
    >
      {children}
    </ButtonBase>
  );
}

export default function AuthFlow({ initialMode }: { initialMode: "sign-in" | "sign-up" }) {
  const router = useRouter();
  const params = useSearchParams();
  const { status, enabled, refresh } = useAuth();
  const { t, rich } = useI18n();
  const redirect = safeRedirect(params.get("redirect"));
  const returningFromGoogle = params.has("code") && params.has("state");

  const [mode, setModeState] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  /** Password to sign in with once an unconfirmed account (found at sign-in) is confirmed. */
  const pendingPassword = useRef<string | null>(null);

  // Signed in (including on return from Google): continue to where they were going.
  useEffect(() => {
    if (status === "signed-in") router.replace(redirect);
  }, [status, redirect, router]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const setMode = (next: AuthMode, message: string | null = null) => {
    setError(null);
    setInfo(message);
    setCode("");
    setModeState(next);
    if (next === "sign-in" || next === "sign-up") {
      // Keep the address bar in step without remounting (and losing what was typed).
      const query = params.toString();
      window.history.replaceState(null, "", `/${next}${query ? `?${query}` : ""}`);
    }
  };

  const username = () => email.trim();

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(authErrorMessage(e, t));
    } finally {
      setBusy(false);
    }
  };

  const goToConfirm = (message?: string) => {
    setMode("confirm", message ?? null);
    setCooldown(RESEND_SECONDS);
  };

  const handleSignIn = () =>
    run(async () => {
      const { nextStep } = await signIn({ username: username(), password });
      if (nextStep.signInStep === "DONE") return refresh();
      if (nextStep.signInStep === "CONFIRM_SIGN_UP") {
        await resendSignUpCode({ username: username() });
        pendingPassword.current = password;
        return goToConfirm(t("auth.info.unconfirmed"));
      }
      if (nextStep.signInStep === "RESET_PASSWORD") {
        await resetPassword({ username: username() });
        setMode("reset", t("auth.info.mustReset"));
        return setCooldown(RESEND_SECONDS);
      }
      throw new AuthMessage(t("auth.error.unsupportedStep"));
    });

  const handleSignUp = () =>
    run(async () => {
      const { nextStep } = await signUp({
        username: username(),
        password,
        options: { userAttributes: { email: username() }, autoSignIn: true },
      });
      if (nextStep.signUpStep === "CONFIRM_SIGN_UP") return goToConfirm();
      if (nextStep.signUpStep === "COMPLETE_AUTO_SIGN_IN") await autoSignIn();
      await refresh();
    });

  const handleConfirm = (value = code) =>
    run(async () => {
      if (value.length < 6) throw new AuthMessage(t("auth.error.codeIncomplete"));
      const { nextStep } = await confirmSignUp({ username: username(), confirmationCode: value });
      if (nextStep.signUpStep === "COMPLETE_AUTO_SIGN_IN") {
        await autoSignIn();
        return refresh();
      }
      if (pendingPassword.current) {
        await signIn({ username: username(), password: pendingPassword.current });
        pendingPassword.current = null;
        return refresh();
      }
      setMode("sign-in", t("auth.info.confirmed"));
    });

  const handleResend = () =>
    run(async () => {
      if (mode === "reset") await resetPassword({ username: username() });
      else await resendSignUpCode({ username: username() });
      setInfo(t("auth.info.codeResent"));
      setCooldown(RESEND_SECONDS);
    });

  const handleForgot = () =>
    run(async () => {
      await resetPassword({ username: username() });
      setMode("reset");
      setCooldown(RESEND_SECONDS);
    });

  const handleReset = () =>
    run(async () => {
      if (code.length < 6) throw new AuthMessage(t("auth.error.codeIncomplete"));
      await confirmResetPassword({ username: username(), confirmationCode: code, newPassword });
      await signIn({ username: username(), password: newPassword });
      await refresh();
    });

  const handleGoogle = async () => {
    setGoogleBusy(true);
    setError(null);
    try {
      await signInWithRedirect({ provider: "Google", customState: redirect });
    } catch (e) {
      setError(authErrorMessage(e, t));
      setGoogleBusy(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (mode === "sign-in") void handleSignIn();
    else if (mode === "sign-up") void handleSignUp();
    else if (mode === "confirm") void handleConfirm();
    else if (mode === "forgot") void handleForgot();
    else void handleReset();
  };

  const copy = COPY[mode];
  const emailOk = /^\S+@\S+\.\S+$/.test(email.trim());
  const canSubmit =
    mode === "sign-in"
      ? emailOk && password.length > 0
      : mode === "sign-up"
        ? emailOk && password.length >= 8
        : mode === "confirm"
          ? code.length === 6
          : mode === "forgot"
            ? emailOk
            : code.length === 6 && newPassword.length >= 8;
  const submitLabel = t(SUBMIT_LABELS[mode]);

  if (!enabled) {
    return (
      <Shell>
        <Heading title={{ title: "auth.disabled.title", em: "auth.disabled.titleEm" }} subtitle="" />
        <Typography color="text.secondary">
          {rich("auth.disabled.body", {
            pool: <code>NEXT_PUBLIC_COGNITO_USER_POOL_ID</code>,
            client: <code>NEXT_PUBLIC_COGNITO_CLIENT_ID</code>,
          })}
        </Typography>
      </Shell>
    );
  }

  if (returningFromGoogle || status === "signed-in") {
    return (
      <Shell>
        <Box display="flex" flexDirection="column" alignItems="center" gap={2} py={4}>
          <CircularProgress size={28} />
          <Typography color="text.secondary">{t("auth.signingIn")}</Typography>
        </Box>
      </Shell>
    );
  }

  const codeMode = mode === "confirm" || mode === "reset";

  return (
    <Box>
      <Shell key={mode}>
        {(mode === "confirm" || mode === "forgot" || mode === "reset") && (
          <ButtonBase
            onClick={() => setMode("sign-in")}
            sx={{ gap: 0.5, mb: 2, color: "text.secondary", fontSize: "0.875rem", fontWeight: 500, "&:hover": { color: "text.primary" } }}
          >
            <ArrowBack sx={{ fontSize: 16 }} /> {t("auth.backToSignIn")}
          </ButtonBase>
        )}

        {codeMode && (
          <Box
            sx={{
              width: 48,
              height: 48,
              borderRadius: "14px",
              display: "grid",
              placeItems: "center",
              bgcolor: "action.selected",
              color: "primary.main",
              mb: 2,
            }}
          >
            <MarkEmailReadOutlined />
          </Box>
        )}

        <Heading
          title={copy}
          subtitle={
            codeMode ? (
              <>
                {rich("auth.codeSent", { email: <strong>{username()}</strong> })}{" "}
                {mode === "reset" ? t("auth.codeSentReset") : t("auth.codeSentConfirm")}
              </>
            ) : copy.subtitle ? (
              t(copy.subtitle)
            ) : (
              ""
            )
          }
        />

        {mode === "sign-up" && (
          <Box display="flex" flexDirection="column" gap={0.75} mb={3}>
            {PERKS.map((perk) => (
              <Box key={perk} display="flex" alignItems="center" gap={1} fontSize="0.9375rem">
                <CheckCircleOutline sx={{ fontSize: 18, color: "primary.main" }} />
                {t(perk)}
              </Box>
            ))}
          </Box>
        )}

        {(mode === "sign-in" || mode === "sign-up") && googleEnabled && (
          <>
            <GoogleButton onClick={handleGoogle} busy={googleBusy} />
            <Box display="flex" alignItems="center" gap={2} my={2.5} color="text.disabled" fontSize="0.8125rem">
              <Box flex={1} borderTop={1} borderColor="divider" />
              {t("auth.or")}
              <Box flex={1} borderTop={1} borderColor="divider" />
            </Box>
          </>
        )}

        <Box component="form" onSubmit={submit} noValidate display="flex" flexDirection="column" gap={2}>
          {error && <Notice tone="error">{error}</Notice>}
          {info && !error && <Notice tone="info">{info}</Notice>}

          {(mode === "sign-in" || mode === "sign-up" || mode === "forgot") && (
            <AuthField
              label={t("auth.email")}
              type="email"
              value={email}
              onChange={setEmail}
              autoComplete="email"
              autoFocus={!email}
              placeholder={t("auth.emailPlaceholder")}
            />
          )}

          {(mode === "sign-in" || mode === "sign-up") && (
            <AuthField
              label={t("auth.password")}
              type="password"
              value={password}
              onChange={setPassword}
              autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
              autoFocus={!!email}
              hint={mode === "sign-up" ? t("auth.passwordHint") : undefined}
              labelAction={
                mode === "sign-in" ? (
                  <Typography component="span" fontSize="0.8125rem">
                    <TextLink onClick={() => setMode("forgot")}>{t("auth.forgotPassword")}</TextLink>
                  </Typography>
                ) : undefined
              }
            />
          )}

          {codeMode && (
            <CodeInput
              value={code}
              onChange={setCode}
              autoFocus
              disabled={busy}
              onComplete={(value) => {
                if (mode === "confirm") void handleConfirm(value);
              }}
            />
          )}

          {mode === "reset" && (
            <AuthField
              label={t("auth.newPassword")}
              type="password"
              value={newPassword}
              onChange={setNewPassword}
              autoComplete="new-password"
              hint={t("auth.passwordHint")}
            />
          )}

          <Button
            type="submit"
            variant="contained"
            size="large"
            fullWidth
            disabled={!canSubmit || busy}
            sx={{ height: 48, mt: 0.5, fontSize: "0.9375rem" }}
          >
            {busy ? <CircularProgress size={20} color="inherit" /> : submitLabel}
          </Button>

          {codeMode && (
            <Typography textAlign="center" fontSize="0.875rem" color="text.secondary">
              {t("auth.didntGetIt")}{" "}
              {cooldown > 0 ? (
                <span>{t("auth.resendIn", { seconds: cooldown })}</span>
              ) : (
                <TextLink onClick={() => void handleResend()}>{t("auth.sendNewCode")}</TextLink>
              )}
            </Typography>
          )}
        </Box>
      </Shell>

      {(mode === "sign-in" || mode === "sign-up") && (
        <Typography textAlign="center" fontSize="0.9375rem" color="text.secondary" mt={3}>
          {mode === "sign-in" ? (
            <>
              {t("auth.newHere")} <TextLink onClick={() => setMode("sign-up")}>{t("auth.createAccount")}</TextLink>
            </>
          ) : (
            <>
              {t("auth.haveAccount")} <TextLink onClick={() => setMode("sign-in")}>{t("common.signIn")}</TextLink>
            </>
          )}
        </Typography>
      )}
    </Box>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <Box
      sx={{
        bgcolor: "background.paper",
        border: 1,
        borderColor: "divider",
        borderRadius: "20px",
        p: { xs: 3, sm: 4 },
        boxShadow: "0 1px 2px rgba(0,0,0,0.03), 0 20px 48px -24px rgba(30, 25, 15, 0.18)",
        animation: "ud-fade-up .3s ease both",
      }}
    >
      {children}
    </Box>
  );
}

function Heading({ title, subtitle }: { title: HeadingKeys; subtitle: React.ReactNode }) {
  const { t, rich } = useI18n();
  return (
    <Box mb={3}>
      <Typography component="h1" variant="h2" sx={{ fontSize: { xs: "1.85rem", sm: "2.1rem" }, mb: subtitle ? 1 : 0 }}>
        {rich(title.title, {
          em: (
            <Box component="span" sx={{ fontStyle: "italic", color: "primary.main" }}>
              {t(title.em)}
            </Box>
          ),
        })}
      </Typography>
      {subtitle && (
        <Typography color="text.secondary" sx={{ fontSize: "0.9375rem", lineHeight: 1.55 }}>
          {subtitle}
        </Typography>
      )}
    </Box>
  );
}
