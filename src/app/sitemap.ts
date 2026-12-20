import type { MetadataRoute } from "next";
import { TOOLS } from "@/lib/tools/catalog";
import { absoluteUrl } from "@/lib/site";

// Built per request so SLIDEFORGE_SITE_URL is read at runtime (like the AdSense ids), not frozen at build time.
export const dynamic = "force-dynamic";

/** Public pages only: decks, the editor, downloads and the API are private working areas. */
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    { url: absoluteUrl("/"), lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: absoluteUrl("/tools"), lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    ...TOOLS.map((tool) => ({ url: absoluteUrl(`/tools/${tool.slug}`), lastModified: now, changeFrequency: "monthly" as const, priority: tool.slug === "ai-ppt-generator" ? 0.9 : 0.8 })),
    { url: absoluteUrl("/templates"), lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: absoluteUrl("/about"), lastModified: now, changeFrequency: "yearly", priority: 0.4 },
    { url: absoluteUrl("/contact"), lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: absoluteUrl("/terms"), lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: absoluteUrl("/privacy"), lastModified: now, changeFrequency: "yearly", priority: 0.2 },
  ];
}
