import type { MetadataRoute } from "next";
import { PRIVATE_PATH_PREFIXES, siteUrl } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api", "/login", "/signup", "/forgot-password", "/reset-password", "/reset", ...PRIVATE_PATH_PREFIXES]
    },
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl
  };
}
