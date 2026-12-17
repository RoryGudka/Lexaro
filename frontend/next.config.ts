import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  redirects: async () => {
    return [
      // The dictionary and translator are now one search at "/" (query strings carry over).
      { source: "/define", destination: "/", permanent: true },
      { source: "/translate", destination: "/", permanent: true },
      { source: "/settings", destination: "/", permanent: true },
      { source: "/profile", destination: "/", permanent: true },
      {
        source: "/signin",
        destination: "/sign-in",
        permanent: true,
      },
      {
        source: "/signup",
        destination: "/sign-up",
        permanent: true,
      },
    ];
  },
  rewrites: async () => {
    return [
      {
        source: "/ingest/:path*",
        destination: `${
          process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://app.posthog.com"
        }/:path*`,
      },
    ];
  },
  skipTrailingSlashRedirect: true,
};

export default nextConfig;
