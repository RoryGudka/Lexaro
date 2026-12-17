"use client";

import { AuthProvider } from "@/_contexts/AuthContext";
import CssBaseline from "@mui/material/CssBaseline";
import { I18nProvider } from "@/_i18n/I18nContext";
import PostHogProvider from "@/_components/PostHogProvider";
import { SettingsProvider } from "@/_contexts/SettingsContext";
import { ThemeProvider } from "@mui/material/styles";
import { ToastProvider } from "@/_contexts/ToastContext";
import theme from "@/_lib/theme";

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider theme={theme} defaultMode="system">
      <CssBaseline enableColorScheme />
      <AuthProvider>
        <PostHogProvider>
          <SettingsProvider>
            <I18nProvider>
              <ToastProvider>{children}</ToastProvider>
            </I18nProvider>
          </SettingsProvider>
        </PostHogProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
