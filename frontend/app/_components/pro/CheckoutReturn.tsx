"use client";

import { Box, Button, Typography } from "@mui/material";
import { CheckRounded, CloseRounded } from "@mui/icons-material";

import Link from "next/link";
import { useEffect } from "react";
import { useI18n } from "@/_i18n/I18nContext";

/**
 * Where Stripe's hosted checkout returns to. The iOS app opens checkout in Safari (Apple requires
 * purchases outside In-App Purchase to leave the app); this page hands control straight back
 * through the lexaro:// URL scheme, with a button in case the automatic redirect is blocked.
 */
export default function CheckoutReturn({ success }: { success: boolean }) {
  const { t } = useI18n();
  const deepLink = success ? "lexaro://checkout-success" : "lexaro://checkout-cancel";

  useEffect(() => {
    window.location.href = deepLink;
  }, [deepLink]);

  return (
    <Box sx={{ maxWidth: 420, mx: "auto", pt: { xs: 8, sm: 12 }, pb: 8, textAlign: "center" }}>
      <Box
        aria-hidden
        sx={{
          width: 60,
          height: 60,
          mx: "auto",
          borderRadius: "50%",
          display: "grid",
          placeItems: "center",
          color: success ? "success.main" : "text.secondary",
          bgcolor: "action.hover",
        }}
      >
        {success ? <CheckRounded sx={{ fontSize: 30 }} /> : <CloseRounded sx={{ fontSize: 28 }} />}
      </Box>
      <Typography component="h1" variant="h2" sx={{ fontSize: { xs: "1.9rem", sm: "2.2rem" }, mt: 3 }}>
        {success ? t("checkout.success.title") : t("checkout.cancel.title")}
      </Typography>
      <Typography color="text.secondary" sx={{ mt: 1, lineHeight: 1.55 }}>
        {success ? t("checkout.success.body") : t("checkout.cancel.body")}
      </Typography>
      <Button component="a" href={deepLink} variant="contained" size="large" fullWidth sx={{ mt: 4 }}>
        {t("checkout.openApp")}
      </Button>
      <Typography sx={{ mt: 2, fontSize: "0.8125rem", color: "text.secondary" }}>{t("checkout.notInApp")}</Typography>
      <Button component={Link} href={success ? "/" : "/pro"} color="inherit" sx={{ mt: 1 }}>
        {t("checkout.continueWeb")}
      </Button>
    </Box>
  );
}
