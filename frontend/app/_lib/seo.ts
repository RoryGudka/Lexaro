import type { Metadata } from "next";

/** Shared copy and images for page metadata. */

export const SITE_URL = "https://lexaro.app";
export const SITE_NAME = "Lexaro";
export const SITE_TITLE = "Lexaro: the AI dictionary for language learners";
export const SITE_DESCRIPTION =
  "Look up any word, phrase or sentence in the language you are learning. Clear definitions, natural examples and word-by-word breakdowns, powered by Claude.";

/** Generated from scripts/og-image.html by scripts/render-og-image.mjs. */
export const OG_IMAGE = {
  url: "/og-image.png",
  width: 1200,
  height: 630,
  alt: "Lexaro (/lɛkˈsɛroʊ/), noun: a dictionary that lets you look up anything.",
};

/**
 * Open Graph and Twitter tags for a page. A page's `openGraph` replaces the root's
 * rather than merging with it, so every page that sets one needs the image again.
 */
export function socialMetadata(title: string, description: string, path: string): Pick<Metadata, "openGraph" | "twitter"> {
  return {
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: "en_US",
      url: path,
      title,
      description,
      images: [OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      creator: "@rorygudka",
      title,
      description,
      images: [OG_IMAGE],
    },
  };
}
