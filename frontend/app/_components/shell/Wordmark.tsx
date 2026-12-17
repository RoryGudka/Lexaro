import { Box, Typography } from "@mui/material";

import { SERIF_STACK } from "@/_lib/theme";

export default function Wordmark() {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, color: "text.primary" }}>
      <Box
        aria-hidden
        sx={{
          width: 30,
          height: 30,
          borderRadius: "9px",
          display: "grid",
          placeItems: "center",
          bgcolor: "primary.main",
          color: "primary.contrastText",
          fontFamily: SERIF_STACK,
          fontStyle: "italic",
          fontWeight: 600,
          fontSize: 19,
          lineHeight: 1,
          pb: "2px",
          boxShadow: "inset 0 -2px 0 rgba(0,0,0,0.15)",
        }}
      >
        u
      </Box>
      <Typography
        component="span"
        sx={{
          fontFamily: SERIF_STACK,
          fontWeight: 500,
          fontSize: "1.2rem",
          letterSpacing: "-0.01em",
          display: { xs: "none", sm: "inline" },
        }}
      >
        Uni-Dictionary
      </Typography>
    </Box>
  );
}
