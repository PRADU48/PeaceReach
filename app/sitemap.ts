import type { MetadataRoute } from "next";
import { LEGAL_LAST_UPDATED } from "@/lib/legal";
import { PUBLIC_INDEXABLE_PATHS, toAbsoluteUrl } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const legalLastModified = new Date(LEGAL_LAST_UPDATED);
  const pagePriority = new Map<string, number>([
    ["/", 1],
    ["/pricing", 0.9],
    ["/faq", 0.7],
    ["/contact", 0.6],
    ["/privacy", 0.4],
    ["/terms", 0.4],
    ["/billing-policy", 0.4],
    ["/refund-policy", 0.4],
    ["/cookie-policy", 0.35],
    ["/subprocessors", 0.35],
    ["/acceptable-use", 0.3],
    ["/dpa", 0.35],
    ["/gmail-limited-use", 0.35],
    ["/anti-spam", 0.3]
  ]);

  return PUBLIC_INDEXABLE_PATHS.map((path) => ({
    url: toAbsoluteUrl(path),
    lastModified: path === "/" || path === "/pricing" || path === "/faq" || path === "/contact" ? new Date() : legalLastModified,
    changeFrequency:
      path === "/" || path === "/faq"
        ? ("weekly" as const)
        : path === "/pricing" || path === "/contact"
          ? ("monthly" as const)
          : ("yearly" as const),
    priority: pagePriority.get(path) ?? 0.5
  }));
}
