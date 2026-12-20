/**
 * Per-visitor limit on the routes that spend AI quota or heavy CPU, so a public deployment cannot have its free AI
 * allowance (20 requests a day per Google project on the main model) used up by one visitor or a bot.
 *
 * Kept in this server process's memory, which matches how SlideForge runs (one `next start` process; the PGlite store
 * is single-process anyway). Several instances behind a load balancer would each count separately and need a shared
 * store such as Redis instead. Visitors are told apart by the first X-Forwarded-For address, which a reverse proxy sets;
 * without one in front, that header can be forged, so put the app behind the host's proxy when it is public.
 *
 * "count/seconds", 0 or off turns a limit off: SLIDEFORGE_RATE_LIMIT_DECKS (default 8/600: 8 new decks per 10 minutes,
 * and as many plans), SLIDEFORGE_RATE_LIMIT_EDITS (40/600) and SLIDEFORGE_RATE_LIMIT_REQUESTS (60/600: uploads,
 * exports, pictures, tools and everything else in HEAVY, counted in src/proxy.ts).
 */

export type Bucket = "deck" | "plan" | "edit" | "heavy";
type Limit = { max: number; windowMs: number };

const SETTINGS: Record<Bucket, { env: string; fallback: string; what: string }> = {
  deck: { env: "SLIDEFORGE_RATE_LIMIT_DECKS", fallback: "8/600", what: "presentations" },
  plan: { env: "SLIDEFORGE_RATE_LIMIT_DECKS", fallback: "8/600", what: "presentations" },
  edit: { env: "SLIDEFORGE_RATE_LIMIT_EDITS", fallback: "40/600", what: "AI requests" },
  heavy: { env: "SLIDEFORGE_RATE_LIMIT_REQUESTS", fallback: "60/600", what: "requests" },
};
const hits = new Map<string, number[]>();

export function parseLimit(value: string | undefined, fallback: string): Limit | null {
  const raw = (value || fallback).trim().toLowerCase();
  if (raw === "0" || raw === "off") return null;
  const match = raw.match(/^(\d+)\s*\/\s*(\d+)$/) ?? fallback.match(/^(\d+)\/(\d+)$/)!;
  return { max: Number(match[1]), windowMs: Number(match[2]) * 1000 };
}

/** Requests that read files, draw, download or store a lot. Slide edits and renames are light and stay out. */
const HEAVY =
  /^\/api\/(?:documents|brands|templates(?:\/[^/]+\/duplicate)?|tools\/[^/]+|projects\/[^/]+\/(?:ask|assets|diagram|duplicate|export|images|knowledge|render|template|validate|versions))\/?$/;
export const isHeavyRequest = (method: string, pathname: string) =>
  (!/^(GET|HEAD|OPTIONS)$/.test(method) && HEAVY.test(pathname)) || /^\/api\/assets\/search\/?$/.test(pathname);

export function clientKey(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || "local";
}

/** Counts one request for this visitor; refuses it with the seconds to wait once the window is full. */
export function take(key: string, limit: Limit | null, now = Date.now()): { ok: true } | { ok: false; retryAfter: number } {
  if (!limit) return { ok: true };
  const recent = (hits.get(key) ?? []).filter((at) => now - at < limit.windowMs);
  if (recent.length >= limit.max) {
    hits.set(key, recent);
    return { ok: false, retryAfter: Math.max(1, Math.ceil((limit.windowMs - (now - recent[0])) / 1000)) };
  }
  recent.push(now);
  hits.set(key, recent);
  // Forget idle visitors so the map cannot grow without bound.
  if (hits.size > 5000) for (const [other, times] of hits) if (!times.length || now - times[times.length - 1] > limit.windowMs) hits.delete(other);
  return { ok: true };
}

/** A 429 response when this visitor is over the limit for the bucket, otherwise null. */
export function rateLimited(request: Request, bucket: Bucket): Response | null {
  const result = take(`${bucket}:${clientKey(request.headers)}`, parseLimit(process.env[SETTINGS[bucket].env], SETTINGS[bucket].fallback));
  if (result.ok) return null;
  const minutes = Math.ceil(result.retryAfter / 60);
  return Response.json(
    { error: `Too many ${SETTINGS[bucket].what} in a short time. Please try again in ${minutes} minute${minutes === 1 ? "" : "s"}.` },
    { status: 429, headers: { "Retry-After": String(result.retryAfter), "Cache-Control": "no-store" } },
  );
}
