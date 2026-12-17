const isProduction = process.env.NEXT_PUBLIC_ENVIRONMENT === "production";

/** @type {import('next-sitemap').IConfig} */
module.exports = {
  siteUrl: process.env.SITE_URL || "https://www.uni-dictionary.com",
  generateRobotsTxt: true,
  // Staging and local builds disallow all crawlers.
  robotsTxtOptions: { policies: [isProduction ? { userAgent: "*", allow: "/" } : { userAgent: "*", disallow: "/" }] },
  generateIndexSitemap: true,
  changefreq: "daily",
  priority: 0.7,
  exclude: ["/settings", "/sign-in*", "/sign-up*"],
};
