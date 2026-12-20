import { createHash } from "node:crypto";
import { isMeaningfulToken, normalizeForCompare, unique, wordCount } from "@/lib/text";
import { STOPWORDS as LANGUAGE_STOPWORDS, detectLanguage } from "@/lib/i18n/languages";
import type { CoverageReport, CoverageRow } from "@/lib/types";

/**
 * Hybrid retrieval for the Context Store.
 * Four complementary methods, combined deterministically:
 *  1. keyword scoring (BM25-lite term saturation + corpus IDF)
 *  2. semantic-lite scoring (term-frequency cosine over the query vector)
 *  3. hierarchical boosting (document/section headings that match the query)
 *  4. metadata filtering (a source allow-list, so a user can prioritise documents)
 * Everything is pure so it can be tested without a database or a model provider.
 */

export type Passage = {
  id: string;
  sourceId: string;
  source: string;
  locator: string;
  section?: string;
  text: string;
  ordinal: number;
};

export type RetrievalOptions = {
  limit?: number;
  sourceIds?: string[];
  minScore?: number;
};

export type RetrievedPassage = Passage & {
  score: number;
  methods: ("keyword" | "semantic" | "hierarchical")[];
  matchedTerms: string[];
};

const STOPWORDS = new Set([
  "the","and","for","with","that","this","from","into","your","their","about","are","was","were","has","have","not",
  "but","our","you","they","them","its","all","any","more","most","than","then","also","one","two","three","can","will",
  "would","should","could","may","might","must","shall","which","who","whom","whose","what","when","where","why","how",
  "there","here","been","being","does","did","doing","use","used","using","such","some","other","only","own","same",
  "too","very","just","now","new","get","got","make","made","like","well","even","still","because","while","these","those",
]);

export function tokenize(text: string): string[] {
  // All-ASCII text keeps the original English behaviour exactly; other text also drops its own language's stop words.
  const extra = /[^\u0000-\u007f]/.test(text) ? LANGUAGE_STOPWORDS[detectLanguage(text).code] : undefined;
  return normalizeForCompare(text)
    .split(" ")
    .filter((word) => isMeaningfulToken(word, 2) && !STOPWORDS.has(word) && !extra?.has(word));
}

export function contentHash(input: { filename: string; text: string }): string {
  return createHash("sha256").update(`${input.filename.toLowerCase()}::${input.text.trim().toLowerCase()}`).digest("hex").slice(0, 32);
}

function termFrequency(tokens: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  return counts;
}

function idf(corpus: string[][], term: string): number {
  const containing = corpus.filter((tokens) => tokens.includes(term)).length;
  return Math.log(1 + (corpus.length - containing + 0.5) / (containing + 0.5));
}

/** BM25-lite: saturating term frequency times inverse document frequency. */
function keywordScore(queryTerms: string[], passageTerms: string[], corpus: string[][], averageLength: number): number {
  if (!queryTerms.length) return 0;
  const frequencies = termFrequency(passageTerms);
  const length = passageTerms.length || 1;
  let score = 0;
  for (const term of queryTerms) {
    const frequency = frequencies.get(term) ?? 0;
    if (!frequency) continue;
    const saturation = (frequency * 2.2) / (frequency + 1.2 * (0.25 + 0.75 * (length / Math.max(1, averageLength))));
    score += idf(corpus, term) * saturation;
  }
  return score;
}

/** Cosine similarity between the query vector and passage vector (no embeddings needed). */
function semanticScore(queryTerms: string[], passageTerms: string[]): number {
  if (!queryTerms.length || !passageTerms.length) return 0;
  const queryCounts = termFrequency(queryTerms);
  const passageCounts = termFrequency(passageTerms);
  let dot = 0;
  let queryNorm = 0;
  let passageNorm = 0;
  for (const [term, count] of queryCounts) {
    queryNorm += count * count;
    dot += count * (passageCounts.get(term) ?? 0);
  }
  for (const count of passageCounts.values()) passageNorm += count * count;
  if (!queryNorm || !passageNorm) return 0;
  return dot / (Math.sqrt(queryNorm) * Math.sqrt(passageNorm));
}

export function searchPassages(passages: Passage[], query: string, options: RetrievalOptions = {}): RetrievedPassage[] {
  const limit = options.limit ?? 8;
  const queryTerms = unique(tokenize(query), (term) => term);
  const filtered = options.sourceIds?.length ? passages.filter((passage) => options.sourceIds!.includes(passage.sourceId)) : passages;
  if (!queryTerms.length || !filtered.length) return [];
  const corpus = filtered.map((passage) => tokenize(passage.text));
  const averageLength = corpus.reduce((sum, tokens) => sum + tokens.length, 0) / Math.max(1, corpus.length);

  const scored = filtered.map((passage, index) => {
    const tokens = corpus[index];
    const keyword = keywordScore(queryTerms, tokens, corpus, averageLength);
    const semantic = semanticScore(queryTerms, tokens) * 4;
    const heading = normalizeForCompare(`${passage.section ?? ""} ${passage.source}`);
    const headingMatches = queryTerms.filter((term) => heading.includes(term)).length;
    const hierarchical = headingMatches * 1.6;
    const exactPhrase = normalizeForCompare(passage.text).includes(normalizeForCompare(query).slice(0, 40)) ? 2.4 : 0;
    const matchedTerms = queryTerms.filter((term) => tokens.includes(term));
    if (!matchedTerms.length && keyword === 0 && !exactPhrase) return null;
    const score = keyword + semantic + hierarchical + exactPhrase + (matchedTerms.length ? (1 / (1 + passage.ordinal)) * 0.15 : 0);
    const methods: RetrievedPassage["methods"] = [];
    if (keyword > 0) methods.push("keyword");
    if (semantic > 0) methods.push("semantic");
    if (hierarchical > 0) methods.push("hierarchical");
    return {
      ...passage,
      score: Number(score.toFixed(4)),
      methods,
      matchedTerms,
    };
  }).filter((passage): passage is RetrievedPassage => passage !== null);

  const minimum = options.minScore ?? 0.08;
  return unique(scored.filter((passage) => passage.score >= minimum), (passage) => passage.id)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Groups passages by source so generation can cite a document rather than a random chunk. */
export function groupBySource(passages: RetrievedPassage[]): { sourceId: string; source: string; passages: RetrievedPassage[]; score: number }[] {
  const groups = new Map<string, { sourceId: string; source: string; passages: RetrievedPassage[]; score: number }>();
  for (const passage of passages) {
    const existing = groups.get(passage.sourceId);
    if (existing) {
      existing.passages.push(passage);
      existing.score += passage.score;
    } else {
      groups.set(passage.sourceId, { sourceId: passage.sourceId, source: passage.source, passages: [passage], score: passage.score });
    }
  }
  return [...groups.values()].sort((a, b) => b.score - a.score);
}

/** Retrieval for a whole outline: one evidence bundle per planned slide. */
export function planRetrieval(input: {
  passages: Passage[];
  slides: { title: string; purpose?: string }[];
  sourceIds?: string[];
  perSlide?: number;
}): { title: string; passages: RetrievedPassage[]; coverage: number }[] {
  return input.slides.map((slide) => {
    const query = `${slide.title} ${slide.purpose ?? ""}`;
    const passages = searchPassages(input.passages, query, { limit: input.perSlide ?? 3, sourceIds: input.sourceIds, minScore: 0.08 });
    const coverage = passages.length ? Math.min(1, passages.length / (input.perSlide ?? 3)) : 0;
    return { title: slide.title, passages, coverage };
  });
}

/**
 * Coverage report: which important source sections actually reached the deck.
 * Coverage measures presence of source material, NOT factual correctness — the report says so.
 */
export function buildCoverageReport(input: {
  sources: { sourceId: string; source: string; sections: { heading: string; locator: string; text: string }[] }[];
  slideTexts: { index: number; text: string }[];
}): CoverageReport {
  const rows: CoverageRow[] = [];
  for (const source of input.sources) {
    for (const section of source.sections) {
      const sectionTerms = unique(tokenize(`${section.heading} ${section.text}`), (term) => term).slice(0, 40);
      if (!sectionTerms.length) continue;
      const ranked = input.slideTexts
        .map((slide) => {
          const slideTokens = new Set(tokenize(slide.text));
          const matched = sectionTerms.filter((term) => slideTokens.has(term)).length;
          return { index: slide.index, score: matched / sectionTerms.length };
        })
        .sort((a, b) => b.score - a.score);
      const best = ranked[0];
      const strong = ranked.filter((entry) => entry.score >= 0.22).map((entry) => entry.index);
      const status: CoverageRow["status"] = !best || best.score < 0.08 ? "missing" : best.score >= 0.34 ? "covered" : "partial";
      rows.push({
        section: section.heading || `Section ${rows.length + 1}`,
        source: source.source,
        locator: section.locator,
        status,
        slides: strong.slice(0, 4),
        score: Number((best?.score ?? 0).toFixed(3)),
      });
    }
  }

  const total = rows.length || 1;
  const weighted = rows.reduce((sum, row) => sum + (row.status === "covered" ? 1 : row.status === "partial" ? 0.5 : 0), 0);
  const missing = rows.filter((row) => row.status === "missing").map((row) => `${row.source} · ${row.section}`);
  return {
    generatedAt: new Date().toISOString(),
    sources: input.sources.length,
    chunks: input.sources.reduce((sum, source) => sum + source.sections.length, 0),
    slides: input.slideTexts.length,
    score: Math.round((weighted / total) * 100),
    rows,
    missing,
    note:
      "Coverage measures whether source sections reached the deck. It is not a factual-correctness score, and a high score does not prove every claim is right.",
  };
}

/** Sections used for coverage + hierarchical retrieval: headings when available, else chunk windows. */
export function buildSections(input: {
  headings: string[];
  chunks: { id: string; text: string; locator: string }[];
  maxSections?: number;
}): { heading: string; locator: string; text: string }[] {
  const max = input.maxSections ?? 12;
  if (input.headings.length >= 2) {
    const sections: { heading: string; locator: string; text: string }[] = [];
    for (const [index, heading] of input.headings.slice(0, max).entries()) {
      const chunk = input.chunks[index] ?? input.chunks[0];
      if (!chunk) break;
      sections.push({ heading, locator: chunk.locator, text: `${heading}. ${chunk.text}` });
    }
    return sections;
  }
  return input.chunks.slice(0, max).map((chunk, index) => ({
    heading: `Section ${index + 1}`,
    locator: chunk.locator,
    text: chunk.text,
  }));
}

export function passageStats(passages: Passage[]) {
  return {
    passages: passages.length,
    sources: unique(passages.map((passage) => passage.sourceId), (id) => id).length,
    words: passages.reduce((sum, passage) => sum + wordCount(passage.text), 0),
  };
}
