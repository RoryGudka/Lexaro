import type { Metadata } from "next";
import ProPage from "@/_components/pro/ProPage";
import { Suspense } from "react";
import { socialMetadata } from "@/_lib/seo";

const title = "Lexaro Pro";
const description =
  "Lexaro Pro gives you about 125 searches and follow-up questions a day, on the web, iPhone and iPad. Subscribe monthly or yearly.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: "/pro" },
  ...socialMetadata(title, description, "/pro"),
};

export default function Page() {
  return (
    <Suspense>
      <ProPage />
    </Suspense>
  );
}
