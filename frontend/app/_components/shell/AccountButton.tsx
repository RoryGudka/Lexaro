"use client";

import {
  Box,
  Button,
  ButtonBase,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  LinearProgress,
  ListItemIcon,
  Menu,
  MenuItem,
  Skeleton,
  Typography,
} from "@mui/material";
import { DeleteOutline, Logout, ManageAccountsOutlined, WorkspacePremiumOutlined } from "@mui/icons-material";
import { usePathname, useSearchParams } from "next/navigation";

import Link from "next/link";
import type { UsageWindow } from "@/_lib/contract";
import { apiDelete } from "@/_lib/api";
import { createPortalSession } from "@/_lib/billing";
import { deleteUser } from "aws-amplify/auth";
import { useAuth } from "@/_contexts/AuthContext";
import { useI18n } from "@/_i18n/I18nContext";
import { useSettings } from "@/_contexts/SettingsContext";
import { useState } from "react";
import { useToast } from "@/_contexts/ToastContext";

/** /sign-in with a redirect back to the current page. */
export function useSignInHref() {
  const pathname = usePathname();
  const params = useSearchParams();
  if (pathname.startsWith("/sign-")) return "/sign-in";
  const here = `${pathname}${params.size ? `?${params.toString()}` : ""}`;
  return here === "/" ? "/sign-in" : `/sign-in?redirect=${encodeURIComponent(here)}`;
}

const menuItemSx = { mx: 0.75, borderRadius: "8px", fontSize: "0.9375rem" } as const;

function UsageMeter({ label, window }: { label: string; window: UsageWindow }) {
  const { t } = useI18n();
  const used = Math.min(1, Math.max(0, window.usedFraction || 0));
  const left = Math.max(0, Math.round((1 - used) * (window.approxSearches || 0)));
  return (
    <Box mt={1.25}>
      <Box display="flex" justifyContent="space-between" alignItems="baseline" gap={1}>
        <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600 }}>{label}</Typography>
        <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>
          {t("usage.percentUsed", { percent: Math.round(used * 100) })}
        </Typography>
      </Box>
      <LinearProgress
        variant="determinate"
        value={used * 100}
        aria-label={label}
        color={used >= 0.9 ? "warning" : "primary"}
        sx={{ mt: 0.5, height: 6, borderRadius: 999, bgcolor: "action.hover" }}
      />
      {window.approxSearches > 0 && (
        <Typography sx={{ fontSize: "0.75rem", color: "text.secondary", mt: 0.5 }}>
          {t("usage.left", { count: left })}
        </Typography>
      )}
    </Box>
  );
}

function PlanSummary({ onNavigate }: { onNavigate: () => void }) {
  const { usage, entitlement, getToken } = useSettings();
  const { showToast } = useToast();
  const { t, formatDate } = useI18n();
  const [opening, setOpening] = useState(false);
  const plan = entitlement?.plan ?? usage?.plan ?? "free";
  const pro = plan === "pro";
  const expiresAt = pro ? entitlement?.expiresAt : undefined;
  const renewal = expiresAt
    ? entitlement?.willRenew === false
      ? t("plan.ends", { date: formatDate(expiresAt) })
      : t("plan.renews", { date: formatDate(expiresAt) })
    : "";

  return (
    <Box px={2} py={1.25}>
      <Box display="flex" alignItems="center" gap={1}>
        <Typography sx={{ fontSize: "0.75rem", color: "text.secondary", flex: 1 }}>{t("plan.title")}</Typography>
        <Box
          component="span"
          sx={{
            px: 1,
            py: 0.125,
            borderRadius: 999,
            fontSize: "0.75rem",
            fontWeight: 600,
            bgcolor: pro ? "primary.main" : "action.selected",
            color: pro ? "primary.contrastText" : "text.primary",
          }}
        >
          {pro ? t("plan.pro") : t("plan.free")}
        </Box>
      </Box>
      {renewal && <Typography sx={{ fontSize: "0.75rem", color: "text.secondary", mt: 0.5 }}>{renewal}</Typography>}
      {usage?.daily && <UsageMeter label={t("usage.today")} window={usage.daily} />}
      {pro && usage?.monthly && <UsageMeter label={t("usage.thisMonth")} window={usage.monthly} />}
      {!pro && (
        <Button
          component={Link}
          href="/pro"
          onClick={onNavigate}
          size="small"
          startIcon={<WorkspacePremiumOutlined sx={{ fontSize: "16px !important" }} />}
          sx={{ mt: 1, ml: -0.75, px: 0.75, fontSize: "0.8125rem" }}
        >
          {t("plan.getPro")}
        </Button>
      )}
      {pro && entitlement?.source === "stripe" && (
        <Button
          size="small"
          disabled={opening}
          onClick={async () => {
            setOpening(true);
            try {
              const { url } = await createPortalSession(await getToken(), window.location.href);
              window.location.assign(url);
            } catch {
              showToast(t("pro.portalFailed"), "error");
              setOpening(false);
            }
          }}
          startIcon={
            opening ? <CircularProgress size={14} color="inherit" /> : <ManageAccountsOutlined sx={{ fontSize: "16px !important" }} />
          }
          sx={{ mt: 1, ml: -0.75, px: 0.75, fontSize: "0.8125rem" }}
        >
          {t("plan.manage")}
        </Button>
      )}
      {pro && entitlement?.source === "app_store" && (
        <Typography sx={{ fontSize: "0.75rem", color: "text.secondary", mt: 1 }}>{t("plan.billedByApple")}</Typography>
      )}
    </Box>
  );
}

function DeleteAccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { signOut, refresh } = useAuth();
  const { getToken, entitlement } = useSettings();
  const { showToast } = useToast();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    try {
      // Server data first (it needs the token), then the Cognito user itself.
      await apiDelete<unknown>("/v1/me", { token: await getToken() });
      await deleteUser();
      await signOut().catch(() => refresh());
      onClose();
      showToast(t("account.deleted"), "success");
    } catch (error) {
      console.warn("Couldn't delete account", error);
      showToast(t("account.deleteFailed"), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      aria-labelledby="delete-account-title"
      slotProps={{ paper: { sx: { borderRadius: "20px", maxWidth: 440 } } }}
    >
      <DialogTitle id="delete-account-title" sx={{ fontWeight: 600 }}>
        {t("account.deleteTitle")}
      </DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ fontSize: "0.9375rem" }}>{t("account.deleteBody")}</DialogContentText>
        {entitlement?.plan === "pro" && (
          <DialogContentText sx={{ fontSize: "0.9375rem", mt: 1.5 }}>
            {entitlement.source === "stripe" ? t("account.deleteProStripe") : t("account.deletePro")}
          </DialogContentText>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={onClose} disabled={busy} color="inherit">
          {t("common.cancel")}
        </Button>
        <Button onClick={() => void confirm()} disabled={busy} variant="contained" color="error" sx={{ minWidth: 140 }}>
          {busy ? <CircularProgress size={18} color="inherit" /> : t("account.deleteConfirm")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default function AccountButton() {
  const { status, user, enabled, signOut } = useAuth();
  const { refreshUsage } = useSettings();
  const { showToast } = useToast();
  const { t } = useI18n();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const signInHref = useSignInHref();
  const pathname = usePathname();

  if (!enabled) return null;
  if (status === "loading") return <Skeleton variant="circular" width={32} height={32} sx={{ ml: 0.5 }} />;

  if (status === "signed-out") {
    if (pathname.startsWith("/sign-")) return null;
    return (
      <Button
        component={Link}
        href={signInHref}
        variant="outlined"
        size="small"
        sx={{ ml: 0.5, whiteSpace: "nowrap", borderColor: "divider", color: "text.primary", px: 1.75 }}
      >
        {t("common.signIn")}
      </Button>
    );
  }

  const email = user?.email ?? "";
  const initial = (email.trim()[0] ?? "?").toUpperCase();

  return (
    <>
      <ButtonBase
        onClick={(e) => {
          setAnchor(e.currentTarget);
          void refreshUsage();
        }}
        aria-label={t("account.aria")}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        sx={{
          ml: 0.5,
          width: 32,
          height: 32,
          borderRadius: "50%",
          bgcolor: "primary.main",
          color: "primary.contrastText",
          fontWeight: 600,
          fontSize: "0.875rem",
          transition: "box-shadow .15s",
          "&:hover": { boxShadow: (theme) => `0 0 0 3px rgba(${theme.vars.palette.primary.mainChannel} / 0.2)` },
        }}
      >
        {initial}
      </ButtonBase>
      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          paper: {
            sx: {
              mt: 1,
              minWidth: 260,
              maxWidth: 300,
              borderRadius: "16px",
              border: 1,
              borderColor: "divider",
              boxShadow: "0 16px 40px -12px rgba(30, 25, 15, 0.22)",
            },
          },
          list: { sx: { py: 0.75 } },
        }}
      >
        <Box px={2} py={1.25}>
          <Typography sx={{ fontSize: "0.75rem", color: "text.secondary" }}>{t("account.signedInAs")}</Typography>
          <Typography noWrap sx={{ fontWeight: 600, fontSize: "0.9375rem", maxWidth: 260 }}>
            {email}
          </Typography>
        </Box>
        <Divider sx={{ my: 0.5 }} />
        <PlanSummary onNavigate={() => setAnchor(null)} />
        <Divider sx={{ my: 0.5 }} />
        <MenuItem
          onClick={async () => {
            setAnchor(null);
            try {
              await signOut();
            } catch {
              showToast(t("account.signOutFailed"), "error");
            }
          }}
          sx={menuItemSx}
        >
          <ListItemIcon>
            <Logout fontSize="small" />
          </ListItemIcon>
          {t("account.signOut")}
        </MenuItem>
        <MenuItem
          onClick={() => {
            setAnchor(null);
            setConfirmDelete(true);
          }}
          sx={{ ...menuItemSx, color: "error.main" }}
        >
          <ListItemIcon sx={{ color: "inherit" }}>
            <DeleteOutline fontSize="small" />
          </ListItemIcon>
          {t("account.delete")}
        </MenuItem>
      </Menu>
      <DeleteAccountDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} />
    </>
  );
}
