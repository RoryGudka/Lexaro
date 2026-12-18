import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/_lib/seo";

import DictionaryApp from "@/_components/DictionaryApp";
import { Suspense } from "react";

/** Structured data: what the site is, and that `/?q=` runs a search (for a sitelinks search box). */
const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: SITE_NAME,
      description: SITE_DESCRIPTION,
      inLanguage: "en",
      potentialAction: {
        "@type": "SearchAction",
        target: { "@type": "EntryPoint", urlTemplate: `${SITE_URL}/?q={search_term_string}` },
        "query-input": "required name=search_term_string",
      },
    },
    {
      "@type": "WebApplication",
      "@id": `${SITE_URL}/#app`,
      url: SITE_URL,
      name: SITE_NAME,
      description: SITE_DESCRIPTION,
      applicationCategory: "EducationalApplication",
      operatingSystem: "Web, iOS, iPadOS",
      browserRequirements: "Requires JavaScript.",
      image: `${SITE_URL}/icons/icon-512x512.png`,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: "Free to use, with Lexaro Pro for more searches." },
      author: { "@type": "Person", name: "Rory Gudka" },
    },
  ],
};

export default function Page() {
  return (
    <>
      <script
        type="application/ld+json"
        // Static object built above, so there is no user input to escape.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <Suspense>
        <DictionaryApp />
      </Suspense>
    </>
  );
}
