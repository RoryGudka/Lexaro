"use client";

import type {} from "@mui/material/themeCssVarsAugmentation";
import { alpha, createTheme } from "@mui/material/styles";

export const FONT_STACK =
  'var(--font-inter), var(--font-noto-sans-jp), system-ui, -apple-system, "Segoe UI", sans-serif';

/** Editorial serif for headwords and display text, with CJK serif fallbacks. */
export const SERIF_STACK =
  'var(--font-fraunces), var(--font-noto-serif-jp), "Hiragino Mincho ProN", "Yu Mincho", "Songti SC", serif';

const lightPrimary = "#3549b8";
const darkPrimary = "#9eabff";

const theme = createTheme({
  cssVariables: { colorSchemeSelector: "class" },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: lightPrimary, light: "#5b6dd6", dark: "#273799", contrastText: "#fff" },
        secondary: { main: "#b3542f" },
        background: { default: "#f7f5f0", paper: "#ffffff" },
        text: { primary: "#1d1b18", secondary: "#6b655c", disabled: "#a8a298" },
        divider: "rgba(29, 27, 24, 0.09)",
        action: { hover: "rgba(29, 27, 24, 0.045)", selected: alpha(lightPrimary, 0.08) },
      },
    },
    dark: {
      palette: {
        primary: { main: darkPrimary, light: "#c3cbff", dark: "#7484f0", contrastText: "#11131f" },
        secondary: { main: "#e48a63" },
        background: { default: "#141311", paper: "#1d1c19" },
        text: { primary: "#ece8e1", secondary: "#a39d93", disabled: "#6d685f" },
        divider: "rgba(236, 232, 225, 0.1)",
        action: { hover: "rgba(236, 232, 225, 0.06)", selected: alpha(darkPrimary, 0.12) },
      },
    },
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: FONT_STACK,
    h1: { fontFamily: SERIF_STACK, fontWeight: 500, letterSpacing: "-0.02em", lineHeight: 1.1 },
    h2: { fontFamily: SERIF_STACK, fontWeight: 500, letterSpacing: "-0.015em", lineHeight: 1.15 },
    h3: { fontWeight: 600, fontSize: "1.25rem", lineHeight: 1.3 },
    body1: { lineHeight: 1.6 },
    body2: { lineHeight: 1.55 },
    overline: { fontWeight: 600, letterSpacing: "0.08em", lineHeight: 1.6 },
    button: { textTransform: "none", fontWeight: 600, letterSpacing: 0 },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { borderRadius: 999 } },
    },
    MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    MuiChip: { styleOverrides: { root: { fontWeight: 500 } } },
    MuiTooltip: {
      defaultProps: { arrow: true, enterDelay: 400 },
      styleOverrides: { tooltip: { fontSize: "0.75rem" } },
    },
    MuiButtonBase: {
      styleOverrides: {
        root: ({ theme }) => ({
          "&.Mui-focusVisible": {
            outline: `2px solid ${theme.vars.palette.primary.main}`,
            outlineOffset: 2,
          },
        }),
      },
    },
    MuiDialog: {
      styleOverrides: { paper: { borderRadius: 20 } },
    },
    MuiDrawer: {
      styleOverrides: { paper: ({ theme }) => ({ backgroundColor: theme.vars.palette.background.default }) },
    },
    MuiLinearProgress: { styleOverrides: { root: { borderRadius: 999 } } },
  },
});

export default theme;
