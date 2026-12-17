import { Box } from "@mui/material";
import Header from "@/_components/shell/Header";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Box minHeight="100dvh" display="flex" flexDirection="column" bgcolor="background.default">
      <Header />
      <Box component="main" id="main" sx={{ flex: 1, width: "100%", maxWidth: 1080, mx: "auto", px: { xs: 2, sm: 3 } }}>
        {children}
      </Box>
    </Box>
  );
}
