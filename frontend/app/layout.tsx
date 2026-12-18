import "@/_styles/globals.css";

import type { Metadata, Viewport } from "next";
import { Fraunces, Inter, Noto_Sans_JP, Noto_Serif_JP } from "next/font/google";

import { AppRouterCacheProvider } from "@mui/material-nextjs/v15-appRouter";
import InitColorSchemeScript from "@mui/material/InitColorSchemeScript";
import Providers from "@/_components/Providers";
import Script from "next/script";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL, socialMetadata } from "@/_lib/seo";

const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

const fraunces = Fraunces({
  subsets: ["latin", "latin-ext"],
  display: "swap",
  variable: "--font-fraunces",
  axes: ["opsz"],
});

const notoSansJP = Noto_Sans_JP({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-noto-sans-jp",
});

const notoSerifJP = Noto_Serif_JP({
  subsets: ["latin"],
  weight: ["500", "600"],
  display: "swap",
  preload: false,
  variable: "--font-noto-serif-jp",
});

const isProduction = process.env.NEXT_PUBLIC_ENVIRONMENT === "production";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "dictionary",
    "AI dictionary",
    "language learning",
    "translation",
    "sentence translator",
    "word breakdown",
    "grammar explanations",
    "example sentences",
    "Japanese dictionary",
    "Spanish dictionary",
    "French dictionary",
    "Korean dictionary",
    "Chinese dictionary",
    "German dictionary",
  ],
  authors: [{ name: "Rory Gudka" }],
  creator: "Rory Gudka",
  publisher: SITE_NAME,
  category: "education",
  alternates: { canonical: "/" },
  ...socialMetadata(SITE_TITLE, SITE_DESCRIPTION, "/"),
  // Only production is indexed; staging (and local) tell crawlers to stay away.
  robots: {
    index: isProduction,
    follow: isProduction,
    googleBot: {
      index: isProduction,
      follow: isProduction,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  verification: {
    google: "ZUssnfvapIAQTutkCM1WIlwnNVMWHSkUs3Lwwa8azaA",
    yandex: "a8e159fbfdcd9c9a",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { url: "/icons/icon-192x192.png", type: "image/png", sizes: "192x192" },
      { url: "/icons/icon-512x512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: { url: "/icons/apple-touch-icon.png", sizes: "180x180" },
    shortcut: "/favicon.ico",
  },
  appleWebApp: { capable: true, title: SITE_NAME, statusBarStyle: "default" },
  // Stops iOS Safari turning example sentences with numbers into phone links.
  formatDetection: { telephone: false, email: false, address: false },
  referrer: "origin-when-cross-origin",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f5f0" },
    { media: "(prefers-color-scheme: dark)", color: "#141311" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${fraunces.variable} ${notoSansJP.variable} ${notoSerifJP.variable}`}
      suppressHydrationWarning
    >
      <body suppressHydrationWarning>
        <InitColorSchemeScript attribute="class" />
          <AppRouterCacheProvider>
            <Providers>{children}</Providers>
          </AppRouterCacheProvider>
        {/* next/script hoists these; a manual <head> makes MUI's injected CSS fail hydration. */}
        {isProduction && process.env.GA_MEASUREMENT_ID ? (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${process.env.GA_MEASUREMENT_ID}`}
              strategy="afterInteractive"
            />
            <Script id="google-analytics" strategy="afterInteractive">
              {`
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                gtag('config', '${process.env.GA_MEASUREMENT_ID}');
              `}
            </Script>
          </>
        ) : null}
      </body>
    </html>
  );
}
