import AuthFlow from "@/_components/auth/AuthFlow";
import { Box } from "@mui/material";
import type { Metadata } from "next";
import { Suspense } from "react";

export const metadata: Metadata = { title: "Sign in · Uni-Dictionary", robots: { index: false } };

export default function Page() {
  return (
    <Box sx={{ maxWidth: 420, mx: "auto", pt: { xs: 4, sm: 9 }, pb: 8 }}>
      <Suspense>
        <AuthFlow initialMode="sign-in" />
      </Suspense>
    </Box>
  );
}
