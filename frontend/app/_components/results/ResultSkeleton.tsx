"use client";

import { Box, Skeleton } from "@mui/material";

import { useI18n } from "@/_i18n/I18nContext";

export default function ResultSkeleton() {
  const { t } = useI18n();
  return (
    <Box
      aria-busy
      aria-label={t("results.loading")}
      sx={{
        bgcolor: "background.paper",
        border: 1,
        borderColor: "divider",
        borderRadius: "20px",
        p: { xs: 2.5, sm: 4 },
      }}
    >
      <Skeleton variant="text" width="38%" sx={{ fontSize: "2.6rem" }} />
      <Skeleton variant="text" width="22%" sx={{ fontSize: "0.9rem", mb: 2.5 }} />
      {[0, 1].map((i) => (
        <Box key={i} display="flex" gap={1.5} mb={2.5}>
          <Skeleton variant="circular" width={24} height={24} />
          <Box flex={1}>
            <Skeleton variant="text" width={i ? "55%" : "70%"} sx={{ fontSize: "1.1rem" }} />
            <Skeleton variant="text" width="85%" />
            <Skeleton variant="text" width="60%" />
          </Box>
        </Box>
      ))}
    </Box>
  );
}
