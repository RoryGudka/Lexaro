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
          boxShadow: "inset 0 -2px 0 rgba(0,0,0,0.15)",
        }}
      >
        {/* The brush 語 from the app icon, as a mask so it takes the theme's contrast colour. */}
        <Box
          sx={{
            width: 23,
            height: 19,
            mb: "1px",
            bgcolor: "primary.contrastText",
            maskImage: "url(/brand/go-glyph.png)",
            maskSize: "contain",
            maskRepeat: "no-repeat",
            maskPosition: "center",
          }}
        />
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
        Lexaro
      </Typography>
    </Box>
  );
}
