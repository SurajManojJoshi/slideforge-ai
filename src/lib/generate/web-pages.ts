/**
 * No-key web research beyond Wikipedia: the pages a Wikipedia article cites, plus search results from the admin's own
 * SearXNG (SLIDEFORGE_SEARXNG_URL, e.g. http://localhost:8080, json enabled in its settings.yml) or DuckDuckGo's plain HTML.
 *  - Every request goes through the SSRF guard (https only, public addresses only, pinned DNS, size and time caps).
 *  - robots.txt is honoured for every page; one page per site; at most MAX_PAGES pages kept.
 *  - Only readable paragraphs are kept, and only from pages that are about the topic. Web text is evidence the
 *    writer may cite, never chart data (numericSeries stays empty), so no figure is ever drawn from a scraped page.
 *  - Off with SLIDEFORGE_DISABLE_WEB_RESEARCH=1 (all research) or SLIDEFORGE_DISABLE_WEB_SEARCH=1 (search engine only).
 */
import type { SourceDocument } from "@/lib/generate/evidence";
import { meaningfulKeywords, toSourceDocument } from "@/lib/generate/research";
import { guardedFetchBytes } from "@/lib/visuals/net-guard";

const MAX_PAGES = 5;
const MAX_CANDIDATES = 10;
const PAGE_BYTES = 1_500_000;
const TIMEOUT_MS = 8000;
const SEARCH_BUDGET_MS = 15_000;
const PAGES_BUDGET_MS = 15_000;

/** The promise's value, or null once `ms` have passed (or on any error). */
function within<T>(promise: Promise<T | null>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => (clearTimeout(timer), resolve(value)),
      () => (clearTimeout(timer), resolve(null)),
    );
  });
}
const USER_AGENT = process.env.SLIDEFORGE_HTTP_USER_AGENT?.trim() || "SlideForgeAI/1.0 (self-hosted presentation builder)";
const SKIP_HOSTS =
  /(^|\.)(wikipedia\.org|wikimedia\.org|wikidata\.org|archive\.org|archive\.ph|google\.[a-z.]+|youtube\.com|youtu\.be|facebook\.com|twitter\.com|x\.com|instagram\.com|linkedin\.com|tiktok\.com|pinterest\.[a-z.]+|amazon\.[a-z.]+|duckduckgo\.com|jstor\.org|worldcat\.org|reddit\.com|quora\.com|dnb\.de|viaf\.org|id\.loc\.gov|catalogue\.bnf\.fr|data\.bnf\.fr|ndl\.go\.jp|nli\.org\.il|isni\.org|orcid\.org|doi\.org|books\.google\.[a-z.]+)$/i;
// Library catalogues and identifier registries (authority-control links at the foot of every article) are records, not
// text: "portal.dnb.de — Katalog der Deutschen Nationalbibliothek" was a source of the water-cycle lesson.
const SKIP_FILES = /\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|pptx?|mp[34]|mov|csv)$/i;

/** Returns the body, or null on any failure (blocked host, timeout, wrong type, HTTP error). */
export type PageFetcher = (url: string, accept: "text/html" | "text/plain") => Promise<{ body: string; finalUrl: string } | null>;

const defaultFetcher: PageFetcher = async (url, accept) => {
  try {
    const response = await guardedFetchBytes(url, {
      maxBytes: PAGE_BYTES,
      timeoutMs: TIMEOUT_MS,
      acceptTypes: accept === "text/html" ? ["text/html", "application/xhtml+xml"] : ["text/plain"],
      headers: { "User-Agent": USER_AGENT, Accept: accept, "Accept-Language": "en;q=0.9,*;q=0.5" },
    });
    return { body: response.body.toString("utf8"), finalUrl: response.finalUrl };
  } catch {
    return null;
  }
};

export function webSearchDisabled(): boolean {
  return ["1", "true", "yes", "on"].includes((process.env.SLIDEFORGE_DISABLE_WEB_SEARCH ?? "").trim().toLowerCase());
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…" };
function decode(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " ";
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}
const clean = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** Readable text of a page: headings as "== Heading ==" lines (what splitSections reads) and real paragraphs. */
export function extractReadable(html: string): { title: string; text: string } {
  const title = clean(html.match(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)/i)?.[1] ?? html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "")
    .replace(/\s+[|–—-]\s+[^|–—-]{2,40}$/, "") // " - CleanTechnica", " | Energy Site": the site name is shown separately
    .slice(0, 120);
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|button|select|iframe|template|figure)\b[\s\S]*?<\/\1>/gi, " ");
  const main = body.match(/<(article|main)\b[\s\S]*<\/\1>/i)?.[0] ?? body;
  const lines: string[] = [];
  for (const match of main.matchAll(/<(h2|h3|p|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const text = clean(match[2]);
    if (/^h/i.test(match[1])) {
      if (text.length > 2 && text.length < 90) lines.push(`== ${text} ==`);
    } else if (text.length >= 60 && !/cookie|subscribe|sign up|newsletter|all rights reserved|javascript/i.test(text)) {
      lines.push(text);
    }
  }
  return { title, text: lines.join("\n\n") };
}

/** Is `path` allowed for us by this robots.txt? Rules for "*" and SlideForge apply; the longest match wins, Allow on a tie. */
export function robotsAllows(robots: string, path: string): boolean {
  const rules: { allow: boolean; path: string }[] = [];
  let applies = false;
  let readingAgents = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const at = line.indexOf(":");
    if (at < 0) continue;
    const key = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();
    if (key === "user-agent") {
      if (!readingAgents) applies = false;
      readingAgents = true;
      if (value === "*" || /slideforge/i.test(value)) applies = true;
      continue;
    }
    readingAgents = false;
    if (applies && (key === "allow" || key === "disallow") && value) rules.push({ allow: key === "allow", path: value });
  }
  let best: { allow: boolean; path: string } | null = null;
  for (const rule of rules) {
    const anchored = rule.path.endsWith("$");
    const pattern = new RegExp(`^${rule.path.replace(/\$$/, "").split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}${anchored ? "$" : ""}`);
    if (!pattern.test(path)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return best ? best.allow : true;
}

/** Result links from DuckDuckGo's plain-HTML page (ads and DuckDuckGo's own links left out). */
export function parseDuckDuckGo(html: string): string[] {
  const out: string[] = [];
  for (const tag of html.match(/<a\b[^>]*class="[^"]*result__a[^"]*"[^>]*>/g) ?? []) {
    const href = decode(tag.match(/href="([^"]+)"/)?.[1] ?? "");
    if (!href || /y\.js\?|ad_domain|ad_provider/.test(href)) continue;
    const target = href.match(/[?&]uddg=([^&]+)/)?.[1];
    try {
      out.push(target ? decodeURIComponent(target) : new URL(href, "https://duckduckgo.com").toString());
    } catch {
      /* malformed link: skip */
    }
  }
  return out;
}

/** Result links from SearXNG's JSON search response (`{ results: [{ url, title, content }] }`). */
export function parseSearxng(json: string): string[] {
  try {
    const results: unknown = JSON.parse(json)?.results;
    return Array.isArray(results) ? results.map((result) => result?.url).filter((url): url is string => typeof url === "string") : [];
  } catch {
    return [];
  }
}

/** Fetches a JSON search page as text, or null. Plain fetch: the SearXNG address is the admin's own, often localhost. */
export type SearchFetcher = (url: string) => Promise<string | null>;
const defaultSearchFetcher: SearchFetcher = async (url) => {
  try {
    const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    return response.ok ? await response.text() : null;
  } catch {
    return null;
  }
};

/** The admin's self-hosted SearXNG (SLIDEFORGE_SEARXNG_URL, with json in its search formats), if set. */
function searxngUrl(query: string, language: string): string | null {
  const base = process.env.SLIDEFORGE_SEARXNG_URL?.trim();
  if (!base) return null;
  try {
    const url = new URL("search", base.endsWith("/") ? base : `${base}/`);
    url.search = new URLSearchParams({ q: query, format: "json", language }).toString();
    return url.toString();
  } catch {
    return null;
  }
}

/** A page counts only when it is about the topic: enough of its meaningful words, and enough text to quote. */
export function pageIsRelevant(title: string, text: string, keywords: string[]): boolean {
  const meaningful = meaningfulKeywords(keywords).filter((keyword) => keyword.length > 2);
  if (text.length < 600 || !meaningful.length) return false;
  const haystack = `${title} ${text}`.toLowerCase();
  const found = (keyword: string, where: string) => [keyword, keyword.replace(/s$/, "")].some((form) => form.length > 2 && where.includes(form));
  const hits = meaningful.filter((keyword) => found(keyword, haystack)).length;
  // A page is about what its title names: "The Importance of Security in Healthcare Facilities" says "cybersecurity"
  // once in its text and filled a staff-awareness deck with hospital doors and cameras (2026-12-13).
  const titled = !title.trim() || meaningful.some((keyword) => found(keyword, title.toLowerCase()));
  return titled && hits >= Math.min(meaningful.length, Math.max(1, Math.ceil(meaningful.length / 2)));
}

function pickCandidates(lists: string[][]): string[] {
  const picked: string[] = [];
  const hosts = new Set<string>();
  const longest = Math.max(0, ...lists.map((list) => list.length));
  // Interleave the lists (search result 1, cited page 1, search result 2, …) so neither crowds out the other.
  for (let i = 0; i < longest && picked.length < MAX_CANDIDATES; i += 1) {
    for (const list of lists) {
      const raw = list[i];
      if (!raw || picked.length >= MAX_CANDIDATES) continue;
      let url: URL;
      try {
        url = new URL(raw);
      } catch {
        continue;
      }
      const host = url.hostname.replace(/^www\./, "").toLowerCase();
      if (url.protocol !== "https:" || SKIP_HOSTS.test(host) || SKIP_FILES.test(url.pathname) || hosts.has(host)) continue;
      hosts.add(host);
      url.hash = "";
      picked.push(url.toString());
    }
  }
  return picked;
}

async function readPage(url: string, input: { keywords: string[]; language: string }, fetcher: PageFetcher): Promise<SourceDocument | null> {
  const target = new URL(url);
  const robots = await fetcher(`${target.origin}/robots.txt`, "text/plain");
  if (robots && !robotsAllows(robots.body, `${target.pathname}${target.search}`)) return null;
  const page = await fetcher(url, "text/html");
  if (!page) return null;
  const { title, text } = extractReadable(page.body);
  if (!pageIsRelevant(title, text, input.keywords)) return null;
  const site = new URL(page.finalUrl).hostname.replace(/^www\./, "");
  const name = title || site;
  return toSourceDocument({
    title: name,
    url: page.finalUrl,
    extract: text,
    language: input.language,
    retrievedAt: new Date().toISOString(),
    site: { name: site, license: "Quoted for reference; copyright stays with the publisher", attribution: `“${name}”, ${site}, ${page.finalUrl}` },
  });
}

export async function researchWebPages(input: { query: string; keywords: string[]; citedUrls?: string[]; language?: string; fetcher?: PageFetcher; searchFetcher?: SearchFetcher }): Promise<{ documents: SourceDocument[]; reason: string }> {
  const fetcher = input.fetcher ?? defaultFetcher;
  const language = input.language ?? "en";
  let results: string[] = [];
  if (!webSearchDisabled()) {
    // A self-hosted SearXNG first when configured, DuckDuckGo otherwise or when it finds nothing: DuckDuckGo answered a
    // run of test decks with a bot check (HTTP 202) and they had Wikipedia alone (2026-12-18).
    const searxng = searxngUrl(input.query.slice(0, 200), language);
    if (searxng) results = parseSearxng((await within((input.searchFetcher ?? defaultSearchFetcher)(searxng), SEARCH_BUDGET_MS)) ?? "");
    if (!results.length) {
      const search = await within(fetcher(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(input.query.slice(0, 200))}`, "text/html"), SEARCH_BUDGET_MS);
      results = search ? parseDuckDuckGo(search.body) : [];
    }
  }
  const candidates = pickCandidates([results, input.citedUrls ?? []]);
  if (!candidates.length) return { documents: [], reason: "No web pages to read beyond Wikipedia." };
  // The guard's timeout is per idle socket, so a slow site could drip for 20 s+: pages not read by the budget are dropped.
  const read = await Promise.all(candidates.map((url) => within(readPage(url, { keywords: input.keywords, language }, fetcher), PAGES_BUDGET_MS)));
  const documents = read.filter((document): document is SourceDocument => Boolean(document)).slice(0, MAX_PAGES);
  return {
    documents,
    reason: documents.length ? `Read ${documents.length} web page(s): ${documents.map((document) => document.filename.split(" — ")[0]).join(", ")}.` : `Checked ${candidates.length} web page(s); none was on topic or open to readers.`,
  };
}
