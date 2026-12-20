/**
 * Optional topic research from Wikipedia (free, no API key, CC BY-SA licensed).
 *
 *  - Only the topic text is sent, only to https://<lang>.wikipedia.org (fixed host, no user-supplied URL, so no SSRF).
 *  - Bounded: 15 s per request, 2 MB per response, 80k characters of article text, 1 hour in-memory cache.
 *  - Disambiguation pages and "List of …" articles are skipped; the article that best matches the topic words wins.
 *  - The result is an ordinary SourceDocument with section locators ("Wikipedia: Photosynthesis § Light reactions"),
 *    a URL and licence, so every slide that uses it is attributed on the provenance slide.
 *  - Any failure returns null with a reason; generation then continues offline. Nothing is ever fabricated.
 *  - Disabled for the whole server with SLIDEFORGE_DISABLE_WEB_RESEARCH=1, or per deck in the brief.
 */
import type { SourceDocument } from "@/lib/generate/evidence";
import { normalizeForCompare } from "@/lib/text";
import { repairMath } from "@/lib/generate/math";

export type FetchJson = (url: string, timeoutMs: number) => Promise<unknown>;

export type ResearchResult = {
  document: SourceDocument;
  title: string;
  url: string;
  language: string;
  /** Set when the topic was misspelt and Wikipedia's suggested spelling found the article ("clod computhing" → "cloud computing"). */
  spelling?: string;
  /** External pages the article cites: the primary sources web-pages.ts reads next. */
  citedUrls?: string[];
};

const USER_AGENT = process.env.SLIDEFORGE_HTTP_USER_AGENT?.trim() || "SlideForgeAI/1.0 (self-hosted presentation builder)";
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_CHARS = 80_000;
const CACHE_TTL_MS = 60 * 60 * 1000;
const cache = new Map<string, { at: number; value: ResearchResult | null }>();

export function webResearchDisabled(): boolean {
  return ["1", "true", "yes", "on"].includes((process.env.SLIDEFORGE_DISABLE_WEB_RESEARCH ?? "").trim().toLowerCase());
}

/** Wikipedia editions we will query; anything else falls back to English. "simple": Simple English, for school classes. */
const WIKI_LANGS = new Set(["en", "simple", "hi", "mr", "es", "fr", "de", "pt", "it", "nl", "ru", "tr", "id", "ar", "zh", "ja", "ko", "bn", "ta", "te", "gu", "kn", "ml", "pa", "ur"]);

export const defaultFetchJson: FetchJson = async (url, timeoutMs) => {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || !/^(?:[a-z]{2,3}|simple)\.wikipedia\.org$/.test(parsed.hostname)) throw new Error("Research host not allowed");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const get = () => fetch(parsed, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: controller.signal, redirect: "error" });
    let response = await get();
    // Wikipedia rate-limits bursts (429) and sheds load (503): wait as asked (at most 5 s, longer each time) and try
    // twice more. One retry after ≤3 s left four of ten decks built in a row without research (review 2026-12-13).
    for (let attempt = 1; attempt <= 2 && (response.status === 429 || response.status === 503); attempt += 1) {
      const asked = Number(response.headers.get("retry-after") ?? 0) * 1000;
      await new Promise((done) => setTimeout(done, Math.min(5000, Math.max(1500 * attempt, asked || 0))));
      response = await get();
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const declared = Number(response.headers.get("content-length") ?? 0);
    if (declared > MAX_BYTES) throw new Error("Response too large");
    const text = await response.text();
    if (text.length > MAX_BYTES) throw new Error("Response too large");
    return JSON.parse(text) as unknown;
  } finally {
    clearTimeout(timer);
  }
};

type SearchHit = { title: string; snippet?: string };

function apiUrl(lang: string, params: Record<string, string>): string {
  const query = new URLSearchParams({ format: "json", utf8: "1", formatversion: "2", ...params });
  return `https://${lang}.wikipedia.org/w/api.php?${query.toString()}`;
}

/**
 * Splits a plain-text extract (exsectionformat=wiki) into sections: "== Heading ==" markers. A subsection keeps its
 * parent ("Approaches › Supervised learning"), so the parts of a "Types" or "Causes" section can be told apart from
 * the article's other sections.
 */
export function splitSections(extract: string): { heading: string; text: string }[] {
  const sections: { heading: string; text: string }[] = [];
  let heading = "Overview";
  let parent = "";
  let sub = "";
  let buffer: string[] = [];
  const flush = () => {
    const text = buffer.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    if (text) sections.push({ heading, text });
    buffer = [];
  };
  for (const line of extract.split("\n")) {
    const match = line.match(/^\s*(={2,6})\s*(.+?)\s*\1\s*$/);
    if (match) {
      flush();
      const name = match[2].trim();
      const level = match[1].length;
      if (level <= 2) [parent, sub] = [name, ""];
      if (level === 3) sub = name;
      const path = level <= 2 || !parent || SKIP.test(parent) ? [] : level === 3 || !sub ? [parent] : [parent, sub];
      heading = [...path, name].join(" › ");
    } else {
      buffer.push(line);
    }
  }
  flush();
  return sections;
}

const SKIP = /^(see also|references|external links|further reading|notes|bibliography|sources|citations|gallery|footnotes|works cited|explanatory notes)$/i;

const ACRONYM_EXPANSIONS: Record<string, string> = {
  ai: "artificial intelligence", ml: "machine learning", iot: "internet of things", vr: "virtual reality", ar: "augmented reality",
  llm: "large language model", llms: "large language models", ev: "electric vehicle", evs: "electric vehicles", esg: "environmental social governance",
  ui: "user interface", ux: "user experience", hr: "human resources", gdp: "gross domestic product", nlp: "natural language processing",
  ehr: "electronic health record", seo: "search engine optimization", crm: "customer relationship management", erp: "enterprise resource planning",
};

/** Search text with acronyms spelled out and talk-type filler removed; null when nothing would change. */
export function expandForSearch(query: string): string | null {
  const words = query.split(/\s+/).filter(Boolean);
  const out = words
    .map((word) => ACRONYM_EXPANSIONS[word.toLowerCase().replace(/[^a-z]/g, "")] ?? word)
    .filter((word) => !GENERIC_WORDS.has(word.toLowerCase()) && !/^(in|of|the|a|an|for|on|and|to|with)$/i.test(word));
  const text = out.join(" ").trim();
  return text && text.toLowerCase() !== query.toLowerCase() ? text : null;
}

/** Words that say what kind of talk it is, not what it is about; they must not make an article look relevant. */
const GENERIC_WORDS = new Set([
  "strategy", "strategies", "plan", "planning", "overview", "introduction", "review", "report", "update", "proposal", "presentation",
  "deck", "pitch", "lesson", "basics", "fundamentals", "guide", "analysis", "approach", "framework", "roadmap", "programme", "program",
  "project", "initiative", "next", "months", "years", "quarter", "quarters", "modern", "future", "today", "students", "teachers", "class",
]);

/** Words that describe the kind of work around a subject rather than the subject itself (used for a last search). */
const BROAD_SUBJECT_WORDS = new Set([
  "engineering", "design", "platform", "platforms", "system", "systems", "product", "products", "launch", "new", "app", "apps",
  "application", "applications", "solution", "solutions", "service", "services", "management", "development", "technology",
  "digital", "business", "process", "model", "building", "implementation", "adoption", "rollout", "migration", "transformation",
]);

/** Words too vague to look up on their own: "18 things" is not about "Stranger Things". */
const VAGUE_WORDS = new Set(["things", "thing", "stuff", "facts", "ideas", "ways", "tips", "reasons", "secrets", "lessons", "habits", "rules", "mistakes", "questions", "points", "topics", "examples"]);

/** The topic words that carry meaning ("enterprise server infrastructure strategy" → enterprise, server, infrastructure). */
export function meaningfulKeywords(keywords: string[]): string[] {
  const kept = keywords.filter((keyword) => !GENERIC_WORDS.has(keyword) && !/^\d+$/.test(keyword));
  return kept.length ? kept : keywords;
}

function titleHits(title: string, keywords: string[]): number {
  const normalized = normalizeForCompare(title);
  // Plural topic words match singular article titles: "volcanoes" → "Volcano", "fractions" → "Fraction".
  return keywords.filter((keyword) => [keyword, keyword.replace(/es$/, ""), keyword.replace(/s$/, "")].some((form) => form.length > 2 && normalized.includes(form))).length;
}

function scoreTitle(title: string, keywords: string[]): number {
  const normalized = normalizeForCompare(title);
  const penalty = /\(disambiguation\)|^list of|^index of|^outline of|^timeline of/i.test(title) ? 10 : 0;
  // An observance, organisation or work named after the subject is not the subject: "Cyber Security Awareness Month"
  // beat "Internet security awareness" for a staff-awareness deck (2026-12-13). Unless the topic asks for one.
  const kind = normalized.match(/\b(month|day|week|awards?|festival|alliance|agency|act|foundation|association|corporation|company|ministry|department|council|society|institute|series|film|album|song|band|novel|game)\b/)?.[1];
  const named = kind && !keywords.some((keyword) => keyword.replace(/s$/, "") === kind.replace(/s$/, "")) ? 4 : 0;
  // The article named exactly the subject is the main one; each further word narrows it: "Causes of the French
  // Revolution" ranked first in the search and beat "French Revolution" for a whole deck about it (2026-12-13).
  const hits = titleHits(title, keywords);
  const extra = normalized.split(" ").filter((word) => word.length > 3 && !GENERIC_WORDS.has(word) && !keywords.some((keyword) => keyword.includes(word) || word.includes(keyword.replace(/e?s$/, "")))).length;
  const exact = extra === 0 && hits === keywords.length ? 2 : 0;
  return hits * 3 + exact - Math.min(extra, 4) * 0.5 - penalty - named - Math.max(0, normalized.split(" ").length - 6) * 0.2;
}

/**
 * An article is only used when its title covers enough of the topic: all of it for 1–2 keyword topics, at least
 * half (and two words) for longer ones. "Enterprise resource planning" is therefore rejected for "enterprise server
 * infrastructure" — one shared word is a coincidence, not a source.
 */
export function titleIsRelevant(title: string, keywords: string[]): boolean {
  const meaningful = meaningfulKeywords(keywords);
  const hits = titleHits(title, meaningful);
  if (meaningful.length <= 2) return hits >= meaningful.length || (meaningful.length === 2 && hits >= 1 && normalizeForCompare(title).split(" ").length <= 2);
  return hits >= Math.max(2, Math.ceil(meaningful.length / 2));
}

/**
 * Marks a web page leaves in its text: a lost space between sentences ("…photosynthesis.The process…"), a space before
 * a full stop ("workplace ."), and a photo credit run into the paragraph under it (`Taelyn B., "Endangered West"
 * Understanding…` opened a climate deck, 2026-12-19).
 */
export function tidyWebText(text: string): string {
  return text
    .replace(/(\p{Ll}{3})\.(?=\p{Lu}\p{Ll}*\s)/gu, "$1. ")
    .replace(/(\S)[ \t]+([.,;:])(?=\s|$)/gu, "$1$2")
    .replace(/(^|[.!?]\s+)\p{Lu}[\p{L}.'’-]+(?: \p{Lu}[\p{L}.'’-]*){1,2}, ["“][^"”\n]{3,60}["”] (?=\p{Lu})/gmu, "$1");
}

export function toSourceDocument(input: {
  title: string;
  url: string;
  extract: string;
  language: string;
  retrievedAt: string;
  /** Another website (web-pages.ts); defaults to Wikipedia. */
  site?: { name: string; license: string; attribution: string };
}): SourceDocument {
  const wiki = input.language === "simple" ? "Simple English Wikipedia" : "Wikipedia";
  const site = input.site ?? { name: wiki, license: "CC BY-SA 4.0", attribution: `${wiki} contributors, “${input.title}”, ${input.url}` };
  const sections = splitSections(tidyWebText(input.extract.slice(0, MAX_CHARS))).filter((section) => !section.heading.split(" › ").some((part) => SKIP.test(part)));
  const filename = `${site.name} — ${input.title}`;
  const chunks = sections.flatMap((section, sectionIndex) => {
    // Keep chunks a few paragraphs long so retrieval stays precise.
    const paragraphs = section.text.split(/\n{2,}/).filter((paragraph) => paragraph.trim().length > 40);
    const out: { id: string; text: string; locator: string; tokens: number }[] = [];
    let buffer = "";
    let part = 0;
    const push = () => {
      if (!buffer.trim()) return;
      out.push({
        id: `wiki-${sectionIndex}-${part++}`,
        text: buffer.trim(),
        locator: `${site.name}: ${input.title} § ${section.heading}`,
        tokens: Math.round(buffer.split(/\s+/).length * 1.3),
      });
      buffer = "";
    };
    for (const paragraph of paragraphs) {
      if (buffer.length + paragraph.length > 1400) push();
      buffer += `${buffer ? "\n\n" : ""}${paragraph.trim()}`;
    }
    push();
    return out;
  });
  const content = sections.map((section) => `${section.heading}\n${section.text}`).join("\n\n");
  return {
    filename,
    content,
    chunks,
    numericSeries: [],
    pageCount: null,
    meta: {
      sourceType: "web",
      provider: input.site ? "web" : "wikipedia",
      url: input.url,
      title: input.title,
      // Simple English is English.
      language: input.language === "simple" ? "en" : input.language,
      license: site.license,
      attribution: site.attribution,
      retrievedAt: input.retrievedAt,
      headings: sections.map((section) => section.heading).filter((heading) => heading !== "Overview"),
    },
  };
}

export async function researchTopic(input: {
  query: string;
  keywords: string[];
  language?: string;
  fetchJson?: FetchJson;
  timeoutMs?: number;
  /** Ignore the cache (tests). */
  fresh?: boolean;
}): Promise<{ result: ResearchResult | null; reason: string; /** A network failure (timeout, rate limit): worth trying again later. */ transient?: boolean }> {
  if (webResearchDisabled()) return { result: null, reason: "Web research is disabled on this server (SLIDEFORGE_DISABLE_WEB_RESEARCH)." };
  const query = input.query.trim().slice(0, 200);
  if (query.length < 2) return { result: null, reason: "The topic is too short to research." };
  const lang = WIKI_LANGS.has((input.language ?? "en").toLowerCase()) ? (input.language ?? "en").toLowerCase() : "en";
  const key = `${lang}:${query.toLowerCase()}`;
  const cached = cache.get(key);
  if (!input.fresh && cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return { result: cached.value, reason: cached.value ? "Wikipedia article reused from the last hour." : "No suitable Wikipedia article (cached)." };
  }

  const fetchJson = input.fetchJson ?? defaultFetchJson;
  // The first request of a fresh process pays for DNS + TLS setup (measured up to ~7 s here), so allow 15 s.
  const timeout = input.timeoutMs ?? 15_000;
  try {
    const meaningful = meaningfulKeywords(input.keywords);
    if (meaningful.every((keyword) => VAGUE_WORDS.has(keyword) || /^\d+$/.test(keyword))) {
      return { result: null, reason: "The topic is too general to look up, so the deck relies on your sources and the built-in structure." };
    }
    let suggestion = "";
    const search = async (text: string, keywords: string[] = input.keywords) => {
      const result = (await fetchJson(apiUrl(lang, { action: "query", list: "search", srsearch: text, srlimit: "6", srnamespace: "0", srinfo: "suggestion" }), timeout)) as {
        query?: { search?: SearchHit[]; searchinfo?: { suggestion?: string } };
      };
      suggestion ||= result.query?.searchinfo?.suggestion ?? "";
      return (result.query?.search ?? [])
        .filter((hit) => typeof hit.title === "string" && titleIsRelevant(hit.title, keywords))
        .map((hit, index) => ({ hit, score: scoreTitle(hit.title, meaningfulKeywords(keywords)) - index * 0.5 }))
        .filter((entry) => entry.score > -5)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);
    };
    let ranked = await search(query);
    let spelling: string | undefined;
    // A misspelt topic ("cloud computhing"): search the spelling Wikipedia suggests, judged by its own words.
    if (!ranked.length && suggestion && suggestion.toLowerCase() !== query.toLowerCase()) {
      // Not "the": as a keyword it made "The French Revolution: A History" (a book) beat "French Revolution" (2026-12-13).
      const words = suggestion.toLowerCase().split(/[^\p{L}\d]+/u).filter((word) => word.length > 2 && !/^(the|and|for|with|from|into|its|our|your|their)$/.test(word));
      ranked = await search(suggestion, words.length ? words : input.keywords);
      // Only a change of letters is a correction: "cyber security" for "Cybersecurity" moves a space, and renamed the
      // deck "Cyber Security Awareness" with "Why cyber Security Awareness matters" (2026-12-13).
      const squash = (value: string) => value.toLowerCase().replace(/[^\p{L}\d]+/gu, "");
      if (ranked.length && squash(suggestion) !== squash(query)) spelling = suggestion;
    }
    // Second attempt with acronyms spelled out and filler words removed: "AI in modern healthcare" → "artificial
    // intelligence healthcare", which finds "Artificial intelligence in healthcare" where the literal query did not.
    const expanded = expandForSearch(query);
    if (!ranked.length && expanded && expanded.toLowerCase() !== query.toLowerCase()) ranked = await search(expanded);
    // Third attempt with the specific words only: "Engineering design review of a microservice platform" is about
    // microservices, and "Product launch plan for a new mobile banking app" about mobile banking.
    const specific = meaningful.filter((keyword) => !BROAD_SUBJECT_WORDS.has(keyword));
    if (!ranked.length && specific.length && specific.length < meaningful.length) ranked = await search(specific.join(" "), specific);

    for (const { hit } of ranked) {
      const page = (await fetchJson(
        apiUrl(lang, { action: "query", prop: "extracts|info|extlinks", explaintext: "1", exsectionformat: "wiki", redirects: "1", inprop: "url", ellimit: "80", titles: hit.title }),
        timeout,
      )) as { query?: { pages?: { title?: string; extract?: string; fullurl?: string; missing?: boolean; extlinks?: { url?: string }[] }[] } };
      const article = page.query?.pages?.[0];
      let extract = article?.extract ?? "";
      if (!article || article.missing || extract.length < 400) continue;
      // Plain text runs formulas together ("a2+b2=c2"); the HTML extract has them as MathML, read back as "a² + b² = c²".
      if (/\S=\S/.test(extract)) {
        try {
          const rich = (await fetchJson(apiUrl(lang, { action: "query", prop: "extracts", redirects: "1", titles: hit.title }), timeout)) as { query?: { pages?: { extract?: string }[] } };
          const html = rich.query?.pages?.[0]?.extract;
          if (typeof html === "string" && html.includes("<math")) extract = repairMath(extract, html);
        } catch {
          // The plain text still works; formulas stay as Wikipedia prints them.
        }
      }
      if (/\bmay (also )?refer to:/i.test(extract.slice(0, 400))) continue; // disambiguation page
      const title = article.title ?? hit.title;
      const url = article.fullurl ?? `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
      const citedUrls = (article.extlinks ?? []).map((link) => link.url ?? "").filter((link) => link.startsWith("https://"));
      const result: ResearchResult = { document: toSourceDocument({ title, url, extract, language: lang, retrievedAt: new Date().toISOString() }), title, url, language: lang, citedUrls, ...(spelling ? { spelling } : {}) };
      cache.set(key, { at: Date.now(), value: result });
      trimCache();
      return { result, reason: `Researched Wikipedia: “${title}”.` };
    }
    cache.set(key, { at: Date.now(), value: null });
    trimCache();
    return { result: null, reason: "No suitable Wikipedia article matched the topic, so the deck relies on your sources and the built-in structure." };
  } catch (error) {
    // Network failures are not cached: the next generation may succeed.
    const detail = error instanceof Error && error.name === "AbortError" ? "timed out" : error instanceof Error ? error.message : "failed";
    return { result: null, reason: `Wikipedia research ${detail}; the deck was built offline from your sources and the built-in structure.`, transient: true };
  }
}

function trimCache() {
  while (cache.size > 50) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}
