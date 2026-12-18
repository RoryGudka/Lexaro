"use client";

/**
 * Lexaro Pro on the web: the plans page, Stripe Embedded Checkout and the purchase results
 * (the NimbleDesk flow). Checkout needs an account, so signed-out visitors sign in first and
 * come back here. Stripe can report completion a moment before the subscription is active,
 * so a completed checkout polls GET /v1/me for up to 20 seconds.
 */
import {
  AutoAwesomeOutlined,
  CheckRounded,
  ChevronLeft,
  CloseRounded,
  DevicesOutlined,
  LockOutlined,
  ManageAccountsOutlined,
  TodayOutlined,
  CalendarMonthOutlined,
  WorkspacePremiumOutlined,
} from "@mui/icons-material";
import { Alert, Box, Button, ButtonBase, CircularProgress, Typography } from "@mui/material";
import {
  DEFAULT_WEB_PRICES,
  STRIPE_PUBLISHABLE_KEY,
  createCheckoutSession,
  type WebPrices,
  createPortalSession,
  formatPrice,
  stripeLocale,
  yearlySaving,
} from "@/_lib/billing";
import type { BillingInterval, Entitlement } from "@/_lib/contract";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { type StripeElementLocale, type StripeEmbeddedCheckout, loadStripe } from "@stripe/stripe-js";

import { ApiError } from "@/_lib/api";
import Link from "next/link";
import { useI18n } from "@/_i18n/I18nContext";
import { APP_STORE_URL, usePlans } from "@/_lib/plans";
import { useSearchParams } from "next/navigation";
import { useSettings } from "@/_contexts/SettingsContext";
import { useToast } from "@/_contexts/ToastContext";

type View = "plans" | "checkout" | "result";
type Result = "success" | "slow" | "fail";

const POLL_MS = 20_000;

const isPro = (entitlement: Entitlement | null) => entitlement?.plan === "pro";

export default function ProPage() {
  const { authState, entitlement, refreshAccount, refreshUsage, getToken } = useSettings();
  const { t, locale } = useI18n();
  const { showToast } = useToast();
  const params = useSearchParams();
  const plans = usePlans();
  const prices = plans.web ?? DEFAULT_WEB_PRICES;

  const [pick, setPick] = useState<BillingInterval>(params.get("interval") === "month" ? "month" : "year");
  const [view, setView] = useState<View>("plans");
  const [result, setResult] = useState<Result>("success");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkoutRef = useRef<StripeEmbeddedCheckout | null>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const needsMountRef = useRef(false);
  const aliveRef = useRef(true);

  const signedIn = authState === "signed-in";

  // Confirm the plan before offering a purchase that might duplicate one.
  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    void refreshAccount().finally(() => {
      if (!cancelled) setChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [signedIn, refreshAccount]);

  const destroyCheckout = useCallback(() => {
    try {
      checkoutRef.current?.destroy();
    } catch {
      // Already gone.
    }
    checkoutRef.current = null;
    needsMountRef.current = false;
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      destroyCheckout();
    };
  }, [destroyCheckout]);

  useEffect(() => {
    if (view !== "checkout" || !needsMountRef.current) return;
    const checkout = checkoutRef.current;
    const element = mountRef.current;
    if (!checkout || !element) return;
    element.innerHTML = "";
    checkout.mount(element);
    needsMountRef.current = false;
  }, [view]);

  const pollActive = async () => {
    const deadline = Date.now() + POLL_MS;
    for (;;) {
      const latest = await refreshAccount();
      if (!aliveRef.current) return false;
      if (isPro(latest)) {
        void refreshUsage();
        return true;
      }
      if (Date.now() >= deadline) return false;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  };

  const onCheckoutComplete = async () => {
    setConfirming(true);
    const active = await pollActive();
    if (!aliveRef.current) return;
    setConfirming(false);
    destroyCheckout();
    setResult(active ? "success" : "slow");
    setView("result");
  };

  const checkAgain = async () => {
    setChecking(true);
    const active = await pollActive();
    if (!aliveRef.current) return;
    setChecking(false);
    if (active) setResult("success");
  };

  const startCheckout = async (interval: BillingInterval = pick) => {
    if (!STRIPE_PUBLISHABLE_KEY) {
      setError(t("pro.unavailable"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { clientSecret } = await createCheckoutSession(await getToken(), interval);
      if (!clientSecret) throw new Error("No client secret");
      const stripe = await loadStripe(STRIPE_PUBLISHABLE_KEY, { locale: stripeLocale(locale) as StripeElementLocale });
      if (!stripe) throw new Error("Couldn't load Stripe");
      destroyCheckout();
      const checkout = await stripe.createEmbeddedCheckoutPage({
        fetchClientSecret: async () => clientSecret,
        onComplete: () => void onCheckoutComplete(),
      });
      if (!aliveRef.current) {
        checkout.destroy();
        return;
      }
      checkoutRef.current = checkout;
      needsMountRef.current = true;
      setView("checkout");
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "CONFLICT") {
        await refreshAccount();
        setView("plans");
        showToast(t("pro.alreadyPro"), "info");
      } else if (caught instanceof ApiError && (caught.status === 503 || caught.code === "UPSTREAM")) {
        setView("plans");
        setError(t("pro.unavailable"));
      } else {
        console.warn("Couldn't start checkout", caught);
        setResult("fail");
        setView("result");
      }
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const switchInterval = () => {
    const next: BillingInterval = pick === "year" ? "month" : "year";
    setPick(next);
    void startCheckout(next);
  };

  const manage = async () => {
    setBusy(true);
    try {
      const { url } = await createPortalSession(await getToken(), window.location.href);
      window.location.assign(url);
    } catch (caught) {
      console.warn("Couldn't open the billing portal", caught);
      showToast(t("pro.portalFailed"), "error");
      setBusy(false);
    }
  };

  if (view === "checkout") {
    return (
      <CheckoutView
        pick={pick}
        prices={prices}
        mountRef={mountRef}
        confirming={confirming}
        busy={busy}
        onSwitch={switchInterval}
        onBack={() => {
          destroyCheckout();
          setView("plans");
        }}
      />
    );
  }

  if (view === "result") {
    return (
      <ResultView
        result={result}
        checking={checking}
        onCheckAgain={() => void checkAgain()}
        onRetry={() => setView("plans")}
      />
    );
  }

  const pro = isPro(entitlement);
  const action = !signedIn ? (
    <Button
      component={Link}
      href={`/sign-in?redirect=${encodeURIComponent(`/pro?interval=${pick}`)}`}
      variant="contained"
      size="large"
      fullWidth
    >
      {t("pro.signInToSubscribe")}
    </Button>
  ) : pro ? (
    entitlement?.source === "stripe" ? (
      <Button
        variant="outlined"
        size="large"
        fullWidth
        disabled={busy}
        onClick={() => void manage()}
        startIcon={busy ? <CircularProgress size={18} color="inherit" /> : <ManageAccountsOutlined />}
      >
        {t("pro.manage")}
      </Button>
    ) : (
      <Typography sx={{ fontSize: "0.875rem", color: "text.secondary", textAlign: "center" }}>
        {t("pro.billedByApple")}
      </Typography>
    )
  ) : !checked ? (
    <Button variant="contained" size="large" fullWidth disabled startIcon={<CircularProgress size={18} color="inherit" />}>
      {t("pro.checking")}
    </Button>
  ) : (
    <Button
      variant="contained"
      size="large"
      fullWidth
      disabled={busy}
      onClick={() => void startCheckout()}
      startIcon={busy ? <CircularProgress size={18} color="inherit" /> : undefined}
    >
      {busy ? t("pro.opening") : pick === "year" && prices.yearlyTrialDays > 0 ? t("pro.startTrial") : t("pro.continue")}
    </Button>
  );

  return (
    <Box
      sx={{
        maxWidth: 980,
        mx: "auto",
        pt: { xs: 4, sm: 8 },
        pb: 8,
        display: "grid",
        gap: { xs: 4, md: 8 },
        gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1fr) 400px" },
        alignItems: "center",
      }}
    >
      <Box>
        <Header pro={pro} entitlement={entitlement} />
        <Perks daily={plans.pro.dailySearches} monthly={plans.pro.monthlySearches} />
        {!pro && (
          <Typography sx={{ mt: 2.5, fontSize: "0.8125rem", color: "text.secondary" }}>
            {t("pro.freeLine", { daily: plans.free.dailySearches })}
          </Typography>
        )}
        {APP_STORE_URL && (
          <Button
            component="a"
            href={APP_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            size="small"
            sx={{ mt: 1.5, ml: -0.75, px: 0.75 }}
          >
            {t("error.getIosApp")}
          </Button>
        )}
      </Box>
      <Box
        sx={{
          p: { xs: 2.5, sm: 3 },
          borderRadius: "24px",
          border: 1,
          borderColor: "divider",
          bgcolor: "background.paper",
          boxShadow: "0 24px 60px -30px rgba(30, 25, 15, 0.25)",
        }}
      >
        {error && (
          <Alert severity="warning" variant="outlined" onClose={() => setError(null)} sx={{ mb: 2, borderRadius: "12px" }}>
            {error}
          </Alert>
        )}
        {!pro && <Picker pick={pick} prices={prices} onPick={setPick} />}
        <Box mt={pro ? 0 : 2}>{action}</Box>
        {!pro && (
          <Typography sx={{ mt: 1.5, fontSize: "0.75rem", color: "text.secondary", textAlign: "center" }}>
            {pick === "year" && prices.yearlyTrialDays > 0
              ? t("pro.summary.trialThen", { days: prices.yearlyTrialDays, price: formatPrice(prices.yearly, locale) })
              : t("pro.renewsAuto")}
          </Typography>
        )}
      </Box>
    </Box>
  );
}

function Picker({
  pick: selected,
  prices,
  onPick,
}: {
  pick: BillingInterval;
  prices: WebPrices;
  onPick: (value: BillingInterval) => void;
}) {
  const { t, locale } = useI18n();
  const saving = yearlySaving(prices);
  const row = (value: BillingInterval, title: string, price: string, detail: ReactNode, badge?: string) => {
    const on = selected === value;
    return (
      <ButtonBase
        onClick={() => onPick(value)}
        aria-pressed={on}
        sx={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: 1.5,
          textAlign: "left",
          p: 2,
          borderRadius: "16px",
          border: on ? 2 : 1,
          borderColor: on ? "primary.main" : "divider",
          bgcolor: on ? (theme) => `rgba(${theme.vars.palette.primary.mainChannel} / 0.06)` : "transparent",
          transition: "border-color .15s, background-color .15s",
        }}
      >
        <Box
          aria-hidden
          sx={{
            width: 20,
            height: 20,
            borderRadius: "50%",
            flex: "none",
            border: on ? "6px solid" : "1.5px solid",
            borderColor: on ? "primary.main" : "text.disabled",
          }}
        />
        <Box flex={1} minWidth={0}>
          <Box display="flex" alignItems="center" gap={1} flexWrap="wrap">
            <Typography sx={{ fontWeight: 600 }}>{title}</Typography>
            {badge && (
              <Box
                component="span"
                sx={{
                  px: 1,
                  py: 0.125,
                  borderRadius: 999,
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  bgcolor: "primary.main",
                  color: "primary.contrastText",
                }}
              >
                {badge}
              </Box>
            )}
          </Box>
          <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary", mt: 0.25 }}>{detail}</Typography>
        </Box>
        <Typography sx={{ fontWeight: 600, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{price}</Typography>
      </ButtonBase>
    );
  };
  return (
    <Box display="grid" gap={1.25}>
      {row(
        "year",
        t("pro.yearly"),
        t("pro.perYear", { price: formatPrice(prices.yearly, locale) }),
        prices.yearlyTrialDays > 0
          ? `${t("pro.perMonthEquivalent", { price: formatPrice(prices.yearly, locale, 12) })} · ${t("pro.trial", { days: prices.yearlyTrialDays })}`
          : t("pro.perMonthEquivalent", { price: formatPrice(prices.yearly, locale, 12) }),
        saving > 0 ? t("pro.save", { percent: saving }) : undefined
      )}
      {row("month", t("pro.monthly"), t("pro.perMonth", { price: formatPrice(prices.monthly, locale) }), t("pro.cancelAnytime"))}
    </Box>
  );
}

/* ------------------------------------------------------------------ */

function Badge({ size = 56 }: { size?: number }) {
  return (
    <Box
      aria-hidden
      sx={{
        width: size,
        height: size,
        borderRadius: `${Math.round(size * 0.3)}px`,
        display: "grid",
        placeItems: "center",
        flex: "none",
        bgcolor: "primary.main",
        color: "primary.contrastText",
        boxShadow: (theme) => `0 12px 30px -8px rgba(${theme.vars.palette.primary.mainChannel} / 0.55)`,
      }}
    >
      <WorkspacePremiumOutlined sx={{ fontSize: Math.round(size * 0.5) }} />
    </Box>
  );
}

function Header({ pro, entitlement }: { pro: boolean; entitlement: Entitlement | null }) {
  const { t, rich, formatDate } = useI18n();
  const renewal =
    pro && entitlement?.expiresAt
      ? entitlement.willRenew === false
        ? t("plan.ends", { date: formatDate(entitlement.expiresAt) })
        : t("plan.renews", { date: formatDate(entitlement.expiresAt) })
      : "";
  return (
    <Box>
      <Badge />
      <Typography component="h1" variant="h2" sx={{ fontSize: { xs: "2.1rem", sm: "2.6rem" }, mt: 3 }}>
        {rich("pro.title", {
          em: (
            <Box component="span" sx={{ fontStyle: "italic", color: "primary.main" }}>
              {t("pro.titleEm")}
            </Box>
          ),
        })}
      </Typography>
      <Typography color="text.secondary" sx={{ mt: 1, fontSize: "1rem", lineHeight: 1.55, maxWidth: 460 }}>
        {pro
          ? t("pro.youArePro", { interval: entitlement?.interval === "month" ? t("pro.monthly") : t("pro.yearly") })
          : t("pro.subtitle")}
      </Typography>
      {renewal && <Typography sx={{ mt: 0.5, fontSize: "0.875rem", color: "text.secondary" }}>{renewal}</Typography>}
    </Box>
  );
}

function Perks({ daily, monthly }: { daily: number; monthly: number }) {
  const { t } = useI18n();
  const perks: { icon: ReactNode; title: string }[] = [
    { icon: <TodayOutlined />, title: t("pro.perk.daily", { daily }) },
    { icon: <CalendarMonthOutlined />, title: t("pro.perk.monthly", { monthly }) },
    { icon: <AutoAwesomeOutlined />, title: t("pro.perk.busy") },
    { icon: <DevicesOutlined />, title: t("pro.perk.devices") },
  ];
  return (
    <Box component="ul" sx={{ listStyle: "none", p: 0, m: 0, mt: 4, display: "grid", gap: 2 }}>
      {perks.map((perk) => (
        <Box component="li" key={perk.title} display="flex" alignItems="center" gap={1.5}>
          <Box
            aria-hidden
            sx={{
              width: 36,
              height: 36,
              borderRadius: "11px",
              display: "grid",
              placeItems: "center",
              flex: "none",
              color: "primary.main",
              bgcolor: (theme) => `rgba(${theme.vars.palette.primary.mainChannel} / 0.1)`,
              "& svg": { fontSize: 20 },
            }}
          >
            {perk.icon}
          </Box>
          <Typography sx={{ fontSize: "0.9875rem" }}>{perk.title}</Typography>
        </Box>
      ))}
    </Box>
  );
}

/* ------------------------------------------------------------------ */

function renewDate(interval: BillingInterval, trialDays: number) {
  const date = new Date();
  if (trialDays > 0) date.setDate(date.getDate() + trialDays);
  else if (interval === "year") date.setFullYear(date.getFullYear() + 1);
  else date.setMonth(date.getMonth() + 1);
  return date.toISOString();
}

function CheckoutView({
  pick,
  prices,
  mountRef,
  confirming,
  busy,
  onSwitch,
  onBack,
}: {
  pick: BillingInterval;
  prices: WebPrices;
  mountRef: React.RefObject<HTMLDivElement | null>;
  confirming: boolean;
  busy: boolean;
  onSwitch: () => void;
  onBack: () => void;
}) {
  const { t, locale, formatDate } = useI18n();
  const yearly = pick === "year";
  const price = yearly ? prices.yearly : prices.monthly;
  const trialDays = yearly ? prices.yearlyTrialDays : 0;
  const saving = yearlySaving(prices);

  return (
    <Box sx={{ maxWidth: 1000, mx: "auto", pt: { xs: 2, sm: 4 }, pb: 8 }}>
      <Box display="flex" alignItems="center" justifyContent="space-between" mb={{ xs: 2, md: 4 }}>
        <Button onClick={onBack} disabled={confirming} startIcon={<ChevronLeft />} color="inherit" sx={{ ml: -1 }}>
          {t("pro.backToPlans")}
        </Button>
        <Typography sx={{ display: "flex", alignItems: "center", gap: 0.75, fontSize: "0.8125rem", color: "text.secondary" }}>
          <LockOutlined sx={{ fontSize: 15 }} />
          {t("pro.secure")}
        </Typography>
      </Box>
      <Box
        sx={{
          display: "grid",
          gap: { xs: 3, md: 7 },
          gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1fr) minmax(0, 480px)" },
          alignItems: "start",
        }}
      >
        <Box>
          <Typography sx={{ color: "text.secondary", fontSize: "0.9375rem" }}>
            {t("pro.summary.title", { interval: yearly ? t("pro.yearly") : t("pro.monthly") })}
          </Typography>
          <Typography sx={{ fontSize: { xs: "2rem", sm: "2.4rem" }, fontWeight: 600, fontVariantNumeric: "tabular-nums", mt: 0.5 }}>
            {yearly ? t("pro.perYear", { price: formatPrice(price, locale) }) : t("pro.perMonth", { price: formatPrice(price, locale) })}
          </Typography>
          <ButtonBase
            onClick={onSwitch}
            disabled={busy || confirming}
            sx={{ mt: 0.5, color: "primary.main", fontSize: "0.875rem", fontWeight: 600, borderRadius: "6px" }}
          >
            {yearly ? t("pro.summary.switchToMonthly") : t("pro.summary.switchToYearly", { percent: saving })}
          </ButtonBase>
          <Box sx={{ mt: 3, pt: 2, borderTop: 1, borderColor: "divider", display: "grid", gap: 1 }}>
            <Box display="flex" justifyContent="space-between" gap={2}>
              <Typography sx={{ fontWeight: 600 }}>{t("pro.summary.dueToday")}</Typography>
              <Typography sx={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                {formatPrice(trialDays > 0 ? { ...price, amount: 0 } : price, locale)}
              </Typography>
            </Box>
            <Typography sx={{ fontSize: "0.8125rem", color: "text.secondary" }}>
              {trialDays > 0
                ? t("pro.summary.trialThen", { days: trialDays, price: formatPrice(price, locale) })
                : t("pro.summary.renews", { date: formatDate(renewDate(pick, 0)) })}
            </Typography>
          </Box>
        </Box>
        <Box
          sx={{
            position: "relative",
            minHeight: 480,
            borderRadius: "20px",
            overflow: "hidden",
            border: 1,
            borderColor: "divider",
            bgcolor: "#f7f5f0",
            "& iframe": { display: "block", width: "100%", minWidth: 0, border: 0 },
          }}
        >
          <div ref={mountRef} />
          {(confirming || busy) && (
            <Box
              sx={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 1.5,
                textAlign: "center",
                p: 3,
                bgcolor: "rgba(247, 245, 240, 0.92)",
                color: "#1d1b18",
                backdropFilter: "blur(4px)",
              }}
            >
              <CircularProgress size={28} />
              <Typography sx={{ fontWeight: 600 }}>{confirming ? t("pro.confirming") : t("pro.opening")}</Typography>
              {confirming && (
                <Typography sx={{ fontSize: "0.875rem", color: "#6b655c", maxWidth: 280 }}>{t("pro.confirmingBody")}</Typography>
              )}
            </Box>
          )}
        </Box>
      </Box>
    </Box>
  );
}

/* ------------------------------------------------------------------ */

function ResultView({
  result,
  checking,
  onCheckAgain,
  onRetry,
}: {
  result: Result;
  checking: boolean;
  onCheckAgain: () => void;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const plans = usePlans();

  const frame = (art: ReactNode, title: string, body: string, actions: ReactNode, middle?: ReactNode) => (
    <Box sx={{ maxWidth: 440, mx: "auto", pt: { xs: 6, sm: 10 }, pb: 8, textAlign: "center" }}>
      <Box display="flex" justifyContent="center">
        {art}
      </Box>
      <Typography component="h1" variant="h2" sx={{ fontSize: { xs: "1.9rem", sm: "2.2rem" }, mt: 3 }}>
        {title}
      </Typography>
      <Typography color="text.secondary" sx={{ mt: 1, lineHeight: 1.55 }}>
        {body}
      </Typography>
      {middle}
      <Box mt={4} display="grid" gap={1}>
        {actions}
      </Box>
    </Box>
  );

  const round = (icon: ReactNode, color: string) => (
    <Box
      aria-hidden
      sx={{ width: 60, height: 60, borderRadius: "50%", display: "grid", placeItems: "center", color, bgcolor: "action.hover" }}
    >
      {icon}
    </Box>
  );

  if (result === "success") {
    return frame(
      <Badge size={60} />,
      t("pro.success.title"),
      t("pro.success.body"),
      <>
        <Button component={Link} href="/" variant="contained" size="large" fullWidth>
          {t("pro.done")}
        </Button>
        <Typography sx={{ fontSize: "0.75rem", color: "text.secondary", mt: 1 }}>{t("pro.success.receipt")}</Typography>
      </>,
      <Box component="ul" sx={{ listStyle: "none", p: 0, m: 0, mt: 3, display: "inline-grid", gap: 1.25, textAlign: "left" }}>
        {[
          t("pro.perk.daily", { daily: plans.pro.dailySearches }),
          t("pro.perk.monthly", { monthly: plans.pro.monthlySearches }),
          t("pro.perk.busy"),
          t("pro.perk.devices"),
        ].map((line) => (
          <Box component="li" key={line} display="flex" alignItems="center" gap={1.25}>
            <CheckRounded sx={{ fontSize: 18, color: "primary.main" }} />
            <Typography sx={{ fontSize: "0.9375rem" }}>{line}</Typography>
          </Box>
        ))}
      </Box>
    );
  }

  if (result === "slow") {
    return frame(
      round(<CircularProgress size={26} />, "primary.main"),
      t("pro.slow.title"),
      t("pro.slow.body"),
      checking ? (
        <Button variant="contained" size="large" fullWidth disabled startIcon={<CircularProgress size={18} color="inherit" />}>
          {t("pro.checking")}
        </Button>
      ) : (
        <>
          <Button variant="contained" size="large" fullWidth onClick={onCheckAgain}>
            {t("pro.slow.checkAgain")}
          </Button>
          <Button component={Link} href="/" color="inherit">
            {t("pro.slow.close")}
          </Button>
        </>
      )
    );
  }

  return frame(
    round(<CloseRounded sx={{ fontSize: 28 }} />, "error.main"),
    t("pro.fail.title"),
    t("pro.fail.body"),
    <Button variant="contained" size="large" fullWidth onClick={onRetry}>
      {t("common.tryAgain")}
    </Button>
  );
}
