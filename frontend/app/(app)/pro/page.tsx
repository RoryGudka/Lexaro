import type { Metadata } from "next";
import ProPage from "@/_components/pro/ProPage";
import { Suspense } from "react";

export const metadata: Metadata = {
  title: "Lexaro Pro",
  description: "More searches and follow-ups every day, on the web, iPhone and iPad.",
  alternates: { canonical: "/pro" },
};

export default function Page() {
  return (
    <Suspense>
      <ProPage />
    </Suspense>
  );
}
