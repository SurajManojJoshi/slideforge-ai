/**
 * The lead photo of the Wikipedia article that best matches a slide (free, no API key). An article's own picture is
 * chosen by its editors for that subject, so it fits far better than a keyword search: Openverse found nothing usable
 * for "Deep learning" or "AI in healthcare", while their articles carry a photo each (checked 2026-12-11).
 * Only JPEG photographs (PNG/SVG lead images are diagrams and logos) under a free licence (public domain, CC0, CC BY,
 * CC BY-SA), never one marked non-free. Same fixed-host fetcher as topic research, so no user URL is ever fetched.
 */
import { defaultFetchJson, type FetchJson } from "@/lib/generate/research";
import type { OpenverseHit } from "@/lib/visuals/openverse";

const FREE = /^(public domain|pd\b|cc0|cc[ -]by(-sa)?\b)/i;
const strip = (html: string | undefined) => (html ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

type Page = { title: string; index?: number; pageimage?: string; original?: { source: string; width: number; height: number } };
type Info = { title: string; imageinfo?: { mime?: string; thumburl?: string; url?: string; descriptionurl?: string; extmetadata?: Record<string, { value?: string }> }[] };

/** The best free lead photo among the top articles for `query`, as a hit importWebPhoto can store; null when none fits. */
export async function searchWikipediaImage(query: string, mustName: string[] = [], fetchJson: FetchJson = defaultFetchJson): Promise<OpenverseHit | null> {
  const api = (params: Record<string, string>) => `https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: "query", format: "json", formatversion: "2", ...params })}`;
  const found = (await fetchJson(api({ generator: "search", gsrsearch: query, gsrlimit: "4", prop: "pageimages", piprop: "original|name", redirects: "1" }), 10_000)) as { query?: { pages?: Page[] } };
  const pages = (found.query?.pages ?? [])
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    // The article must be about the slide's subject: "Intelligent agent" for "AI agents", not whatever ranks first.
    .filter((page) => mustName.every((word) => new RegExp(`\\b${word.length > 5 ? word.slice(0, -1) : word}`, "i").test(page.title)))
    // "Hybrid (biology)" is another sense of the word unless the query names "biology" too.
    .filter((page) => (page.title.match(/\(([^)]+)\)/)?.[1] ?? "").toLowerCase().split(/\W+/).every((word) => !word || query.toLowerCase().includes(word)))
    .filter((page) => page.pageimage && /\.jpe?g$/i.test(page.pageimage) && (page.original?.width ?? 0) >= 640);
  for (const page of pages.slice(0, 2)) {
    const file = `File:${page.pageimage}`;
    const info = (await fetchJson(api({ titles: file, prop: "imageinfo", iiprop: "url|mime|extmetadata", iiurlwidth: "1600" }), 10_000)) as { query?: { pages?: Info[] } };
    const image = info.query?.pages?.[0]?.imageinfo?.[0];
    const meta = image?.extmetadata ?? {};
    const licence = strip(meta.LicenseShortName?.value);
    if (!image || image.mime !== "image/jpeg" || meta.NonFree?.value || !FREE.test(licence)) continue;
    const width = page.original!.width;
    const height = page.original!.height;
    return {
      id: `wikipedia:${page.pageimage}`,
      title: page.title,
      url: image.thumburl ?? image.url ?? "",
      thumbnail: image.thumburl ?? image.url ?? "",
      // Commons often prints the author twice ("Unknown authorUnknown author"); an unknown one is no credit.
      creator: strip(meta.Artist?.value).replace(/^(.+?)\1$/, "$1").replace(/^unknown( author)?$/i, "").slice(0, 80) || null,
      creatorUrl: null,
      licence: /^(public domain|pd\b|cc0)/i.test(licence) ? "CC0" : licence.replace(/^cc[ -]/i, "").toUpperCase(),
      licenceUrl: strip(meta.LicenseUrl?.value) || null,
      attribution: null,
      landing: image.descriptionurl ?? null,
      source: "wikipedia",
      width,
      height,
      orientation: Math.abs(width - height) / Math.max(width, height) < 0.08 ? "square" : width > height ? "landscape" : "portrait",
      tags: [],
      category: "photograph",
    } as OpenverseHit;
  }
  return null;
}
