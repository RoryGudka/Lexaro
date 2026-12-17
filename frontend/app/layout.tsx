import "@/_styles/globals.css";

import type { Metadata, Viewport } from "next";
import { Fraunces, Inter, Noto_Sans_JP, Noto_Serif_JP } from "next/font/google";

import { AppRouterCacheProvider } from "@mui/material-nextjs/v15-appRouter";
import InitColorSchemeScript from "@mui/material/InitColorSchemeScript";
import Providers from "@/_components/Providers";
import Script from "next/script";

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
  title: `Uni-Dictionary`,
  description: `Look up any word, phrase or sentence in the language you are learning. Clear definitions, natural examples and word-by-word breakdowns, powered by Claude.`,
  keywords: [
    "dictionary",
    "language learning",
    "AI dictionary",
    "translation",
    "foreign languages",
  ],
  authors: [{ name: "Rory Gudka" }],
  metadataBase: new URL("https://www.uni-dictionary.com"),
  openGraph: {
    title: "Uni-Dictionary",
    description:
      "Look up any word, phrase or sentence in the language you are learning. Clear definitions, natural examples and word-by-word breakdowns, powered by Claude.",
    type: "website",
    locale: "en_US",
    siteName: "Uni-Dictionary",
    url: "https://www.uni-dictionary.com",
    images: [{ url: "https://www.uni-dictionary.com/og-image.jpg" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Uni-Dictionary",
    description:
      "Look up any word, phrase or sentence in the language you are learning. Clear definitions, natural examples and word-by-word breakdowns, powered by Claude.",
    creator: "@rorygudka",
  },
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
    icon: "/favicon.ico",
    apple: "/icons/icon-512x512.png",
    shortcut: "/icons/icon-512x512.png",
  },
  applicationName: "Uni-Dictionary",
  generator: "Next.js",
  referrer: "origin-when-cross-origin",
  category: "education",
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
