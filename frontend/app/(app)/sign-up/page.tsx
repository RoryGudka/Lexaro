import AuthFlow from "@/_components/auth/AuthFlow";
import { Box } from "@mui/material";
import type { Metadata } from "next";
import { Suspense } from "react";
import { socialMetadata } from "@/_lib/seo";

const title = "Create your account";
const description = "Create a free Lexaro account to sync your languages and get more searches every day.";

export const metadata: Metadata = {
  title,
  description,
  ...socialMetadata(`${title} · Lexaro`, description, "/sign-up"),
  alternates: { canonical: "/sign-up" },
  robots: { index: false, follow: true },
};

export default function Page() {
  return (
    <Box sx={{ maxWidth: 420, mx: "auto", pt: { xs: 4, sm: 9 }, pb: 8 }}>
      <Suspense>
        <AuthFlow initialMode="sign-up" />
      </Suspense>
    </Box>
  );
}
