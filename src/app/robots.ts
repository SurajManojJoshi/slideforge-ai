import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

/** Crawl the public pages; keep personal working areas (editor, presenter, downloads, API) out of search results. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/studio/", "/present/", "/download/", "/api/", "/templates/"] },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
