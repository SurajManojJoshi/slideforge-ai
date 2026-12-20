/**
 * Openverse image search client.
 *
 * Facts (from the Openverse docs/blog as read on 2026-10-29; see docs/visuals-openverse-notes.md):
 *  - anonymous access is throttled to ~1 request/second and `page_size` above 20 is rejected with 401 for anonymous callers;
 *  - exceeding limits gives 429 and `X-RateLimit-*` headers describe the window;
 *  - every result carries `license`, `license_url`, `creator`, `creator_url`, `foreign_landing_url` and a ready-made
 *    `attribution` string; the terms forbid scraping and circumventing throttles.
 * So: we cap page size at 20, space calls ≥ 1.1 s apart (waiting briefly, otherwise reporting "busy"), never retry in a loop,
 * and surface licence + creator + attribution with every hit. Results are suggestions: nothing is inserted without confirmation.
 */

export const OPENVERSE_BASE = "https://api.openverse.org/v1";
export const OPENVERSE_MAX_PAGE = 20;
const MIN_INTERVAL_MS = 1100;
const MAX_WAIT_MS = 4000;

export type OpenverseHit = {
  id: string;
  title: string;
  url: string;
  thumbnail: string;
  creator: string | null;
  creatorUrl: string | null;
  licence: string;
  licenceUrl: string | null;
  /** Openverse's own pre-formatted attribution line (title, creator, licence). */
  attribution: string | null;
  landing: string | null;
  source: string;
  width: number | null;
  height: number | null;
  orientation: "landscape" | "portrait" | "square" | null;
  /** Subject tags from the source (used to judge how well a photo matches a slide). */
  tags: string[];
  category: string | null;
};

type RawResult = {
  id?: string;
  title?: string;
  url?: string;
  thumbnail?: string;
  creator?: string;
  creator_url?: string;
  license?: string;
  license_version?: string;
  license_url?: string;
  attribution?: string;
  foreign_landing_url?: string;
  source?: string;
  width?: number;
  height?: number;
  tags?: { name?: string }[];
  category?: string;
};

export function normalizeOpenverseResults(payload: unknown): { hits: OpenverseHit[]; total: number } {
  const body = (typeof payload === "object" && payload !== null ? payload : {}) as { results?: unknown; result_count?: unknown };
  const results = Array.isArray(body.results) ? (body.results as RawResult[]) : [];
  const hits: OpenverseHit[] = [];
  for (const item of results) {
    if (!item || typeof item.id !== "string" || typeof item.url !== "string") continue;
    // Only https image URLs are ever offered for import (the server-side importer enforces the same rule again).
    if (!/^https:\/\//i.test(item.url)) continue;
    const width = typeof item.width === "number" ? item.width : null;
    const height = typeof item.height === "number" ? item.height : null;
    hits.push({
      id: item.id,
      title: String(item.title ?? "Untitled image").slice(0, 120),
      url: item.url,
      thumbnail: typeof item.thumbnail === "string" && /^https:\/\//i.test(item.thumbnail) ? item.thumbnail : item.url,
      creator: typeof item.creator === "string" ? item.creator.slice(0, 160) : null,
      creatorUrl: typeof item.creator_url === "string" && /^https?:\/\//i.test(item.creator_url) ? item.creator_url : null,
      licence: [item.license?.toUpperCase(), item.license_version].filter(Boolean).join(" ") || "unknown",
      licenceUrl: typeof item.license_url === "string" && /^https?:\/\//i.test(item.license_url) ? item.license_url : null,
      attribution: typeof item.attribution === "string" ? item.attribution.slice(0, 400) : null,
      landing: typeof item.foreign_landing_url === "string" && /^https?:\/\//i.test(item.foreign_landing_url) ? item.foreign_landing_url : null,
      source: typeof item.source === "string" ? item.source : "openverse",
      width,
      height,
      orientation: width && height ? (Math.abs(width - height) / Math.max(width, height) < 0.08 ? "square" : width > height ? "landscape" : "portrait") : null,
      tags: Array.isArray(item.tags) ? item.tags.map((tag) => String(tag?.name ?? "").toLowerCase().slice(0, 40)).filter(Boolean).slice(0, 30) : [],
      category: typeof item.category === "string" ? item.category : null,
    });
  }
  return { hits, total: typeof body.result_count === "number" ? body.result_count : hits.length };
}

export type SearchOutcome =
  | { ok: true; hits: OpenverseHit[]; total: number; rate?: { remaining: string | null; limit: string | null } }
  | { ok: false; kind: "unreachable" | "rate-limited" | "unauthorized" | "http" | "invalid"; message: string; retryAfterSec?: number };

export type SearchDeps = {
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

let nextAllowedAt = 0;
/** Test hook. */
export const __resetOpenverseThrottle = () => {
  nextAllowedAt = 0;
};

export async function searchOpenverse(
  input: { query: string; orientation?: string; licence?: string; limit?: number; category?: "photograph" | "illustration" | "digitized_artwork" },
  deps: SearchDeps = {},
): Promise<SearchOutcome> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const fetchImpl = deps.fetchImpl ?? fetch;
  const query = input.query.trim();
  if (query.length < 2) return { ok: false, kind: "invalid", message: "Enter at least two characters to search images." };

  const wait = nextAllowedAt - now();
  if (wait > MAX_WAIT_MS) return { ok: false, kind: "rate-limited", message: "Image search is busy. Try again in a few seconds.", retryAfterSec: Math.ceil(wait / 1000) };
  nextAllowedAt = Math.max(nextAllowedAt, now()) + MIN_INTERVAL_MS;
  if (wait > 0) await sleep(wait);

  const params = new URLSearchParams({ q: query, page_size: String(Math.min(OPENVERSE_MAX_PAGE, Math.max(1, input.limit ?? 12))), mature: "false" });
  if (input.orientation && ["landscape", "portrait", "square"].includes(input.orientation)) params.set("aspect_ratio", input.orientation === "landscape" ? "wide" : input.orientation === "portrait" ? "tall" : "square");
  if (input.licence) params.set("license", input.licence);
  if (input.category) params.set("category", input.category);

  let response: Response;
  try {
    response = await fetchImpl(`${OPENVERSE_BASE}/images/?${params.toString()}`, { headers: { "User-Agent": "SlideForgeAI/1.0 (presentation studio)", Accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
  } catch {
    return { ok: false, kind: "unreachable", message: "The image provider could not be reached from this deployment (network egress blocked or offline). Upload your own image instead — nothing is substituted." };
  }
  if (response.status === 429) {
    const retry = Number(response.headers.get("retry-after") ?? 0) || undefined;
    return { ok: false, kind: "rate-limited", message: "Openverse is rate-limiting this server. Wait a moment before searching again.", retryAfterSec: retry };
  }
  if (response.status === 401 || response.status === 403) return { ok: false, kind: "unauthorized", message: "Openverse refused the anonymous request. Try fewer results, or register an Openverse API client." };
  if (!response.ok) return { ok: false, kind: "http", message: `Openverse returned HTTP ${response.status}. Try again, or upload your own image instead.` };
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { ok: false, kind: "http", message: "Openverse returned an unreadable response." };
  }
  const { hits, total } = normalizeOpenverseResults(payload);
  return { ok: true, hits, total, rate: { remaining: response.headers.get("x-ratelimit-remaining"), limit: response.headers.get("x-ratelimit-limit") } };
}
