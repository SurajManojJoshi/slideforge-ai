import type { Reference } from "@/lib/types";
import type { DocumentChunk, NumericSeries } from "@/lib/documents/extract";
import type { PdfFigure } from "@/lib/documents/figures";
import { detectLanguage } from "@/lib/i18n/languages";
import { isMeaningfulToken, normalizeForCompare, sentenceSplit, truncate, unique, wordCount } from "@/lib/text";

export type SourceDocument = {
  id?: string;
  filename: string;
  content: string;
  chunks: DocumentChunk[];
  numericSeries: NumericSeries[];
  pageCount?: number | null;
  meta?: Record<string, unknown>;
  /** A PDF's figures and tables, cropped at upload (documents/figures.ts). */
  figures?: PdfFigure[];
};

export type EvidenceFact = {
  text: string;
  locator: string;
  document: string;
  kind: "statistic" | "definition" | "claim";
  score: number;
};

export type Conflict = {
  subject: string;
  values: string[];
  locators: string[];
};

export type Evidence = {
  facts: EvidenceFact[];
  series: NumericSeries[];
  references: Reference[];
  conflicts: Conflict[];
  documents: string[];
  headings: string[];
  coverage: number;
  hasResearch: boolean;
  /** Sources whose language differs from the topic's; topic-word relevance filtering is skipped for them. */
  crossLingual?: { document: string; documentLanguage: string; topicLanguage: string }[];
  code: { language: string; content: string } | null;
};

const TOPIC_STOP = new Set([
  "the","and","for","with","that","this","from","into","your","their","about","presentation","slides","slide","create",
  "overview","introduction","using","use","how","what","why","when","will","can","are","was","were","has","have",
  "not","但","our","you","they","them","its","all","any","more","most","than","then","also","one","two","three",
]);

export function topicKeywords(topic: string): string[] {
  return unique(
    normalizeForCompare(topic)
      .split(" ")
      .filter((word) => isMeaningfulToken(word, 3) && !TOPIC_STOP.has(word)),
    (word) => word,
  ).slice(0, 12);
}

/**
 * Two titles about the same thing share a key word or acronym ("Challenges and the future" / "Challenges and
 * limitations"). Words of `ignore` (the deck's subject) do not count: every slide of an AI deck says "AI".
 */
export function sharesKeyword(a: string, b: string, ignore = ""): boolean {
  const words = (text: string) => new Set([...topicKeywords(text), ...(text.match(/\b[A-Z]{2,}\b/g) ?? []).map((word) => word.toLowerCase())].map((word) => word.slice(0, 5)));
  // "Artificial Intelligence and …" is also "AI": initials of each pair of adjacent subject words are subject words too.
  const subject = topicKeywords(ignore);
  const skip = new Set([...words(ignore), ...subject.slice(1).map((word, at) => `${subject[at][0]}${word[0]}`)]);
  const other = words(b);
  return [...words(a)].some((word) => other.has(word) && !skip.has(word));
}

/* ── Figures stated in prose ────────────────────────────────────────────── */

// "Finland (25.1%), Luxembourg (23.1%), Ireland (21.5%)…": a name, then its share in brackets.
const NAMED_SHARE = /([A-Z][\p{L}.'’-]*(?:\s+(?:[A-Z][\p{L}.'’-]*|of|and|the))*)\s*\((\d{1,3}(?:\.\d+)?)\s?%\)/gu;
// "75% was CO2, 18% was methane, 4% was nitrous oxide, and 2% was fluorinated gases."
const SHARE_THEN_LABEL = /(\d{1,3}(?:\.\d+)?)\s?(?:%|per ?cent\b)\s+(?:(?:was|were|is|are|worked|lived|came|went|used|of)\s+)?(?:(?:from|in|to|as)\s+)?(?:the\s+|a\s+)?([\p{L}][\p{L}\d'’-]*(?:\s+[\p{L}][\p{L}\d'’-]*){0,3}?)(?=\s*(?:,|;|\.|\)|\band\b|\bor\b|\bwhile\b|$))/giu;
// A label that is a connective or a comparison is not a category: "10% to 64%", "3% higher", "5% each year".
const NOT_A_LABEL = /^(to|than|in|by|on|at|for|over|under|between|from|of|per|more|less|higher|lower|increase|decrease|rise|fall|annual|annually|each|every|year|years|the|a|an|and|or|which|that|this|these|those|it|its|who|whom)$/i;
const GENERIC_HEADING = /^(overview|statistics|data|figures|history|background|summary|research|demographics|by country|impact|effects?)$/i;

/**
 * Category shares a source states in one sentence, as a chartable series. Keyless decks drew no chart at all because
 * researched pages carry no spreadsheet (presentation-forge's quality check flags exactly this: numeric facts in the
 * research, zero data slides). Only clean lists qualify: 3–8 short labels, every percentage of the sentence in the list,
 * values of one kind (no "rose from 10% to 64%").
 */
export function proseSeries(document: SourceDocument, keywords: string[] = []): (NumericSeries & { score: number })[] {
  const out: (NumericSeries & { score: number })[] = [];
  for (const chunk of document.chunks) {
    for (const sentence of sentenceSplit(chunk.text)) {
      const percents = (sentence.match(/\d(?:\.\d+)?\s?(?:%|per ?cent\b)/gi) ?? []).length;
      if (percents < 3) continue;
      const named = [...sentence.matchAll(NAMED_SHARE)].map((m) => ({ label: m[1].trim(), value: Number(m[2]) }));
      const listed = [...sentence.matchAll(SHARE_THEN_LABEL)].map((m) => ({ label: m[2].trim(), value: Number(m[1]) }));
      const items = (named.length >= 3 ? named : listed).filter((item) => item.value <= 100 && item.label.length <= 30 && !NOT_A_LABEL.test(item.label.split(/\s+/)[0]));
      const labels = unique(items.map((item) => item.label.toLowerCase()), (label) => label);
      if (items.length < 3 || items.length > 8 || labels.length !== items.length || items.length < percents - 1) continue;
      const parts = chunk.locator.split("§");
      const section = parts.pop()!.split("›").pop()!.trim();
      // A place alone ("United States", under Statistics) does not say what was counted: name the article with it.
      const article = parts.length ? parts[0].replace(/^[^:]*:\s*/, "").trim() : "";
      const heading = !chunk.locator.includes("§") || GENERIC_HEADING.test(section) ? "" : /^(?:[A-Z][\p{L}.'’-]*\s?){1,3}$/u.test(section) && article && !section.includes(article) ? `${article}: ${section}` : section;
      const overlap = keywords.filter((keyword) => normalizeForCompare(sentence).includes(keyword)).length;
      const total = items.reduce((sum, item) => sum + item.value, 0);
      out.push({
        name: heading,
        labels: items.map((item) => item.label.charAt(0).toUpperCase() + item.label.slice(1)),
        values: items.map((item) => item.value),
        unit: "%",
        locator: chunk.locator,
        // Topic words first, then a whole split into parts (shares summing to about 100), then fuller lists.
        score: overlap * 2 + (total > 97 && total < 103 ? 2 : 0) + Math.min(items.length, 6) / 3,
      });
    }
  }
  return out;
}

export function extractEvidence(input: {
  topic: string;
  documents: SourceDocument[];
}): Evidence {
  const keywords = topicKeywords(input.topic);
  const facts: EvidenceFact[] = [];
  const headings: string[] = [];
  const allSeries: NumericSeries[] = [];
  const crossLingual: { document: string; documentLanguage: string; topicLanguage: string }[] = [];
  const topicLanguage = detectLanguage(input.topic).code;
  // A spreadsheet's own columns come first; shares stated in prose fill in only where a source has none.
  const stated = input.documents
    .filter((document) => !document.numericSeries.length)
    .flatMap((document) => proseSeries(document, keywords))
    .sort((a, b) => b.score - a.score)
    .map(({ score: _score, ...series }) => ({ ...series, name: series.name || `${input.topic.trim().replace(/^\p{Ll}/u, (c) => c.toUpperCase())} in figures` }));

  for (const document of input.documents) {
    allSeries.push(...document.numericSeries);
    // Topic words cannot match text written in another language, so relevance gating would drop every extract.
    const documentLanguage = detectLanguage(document.content.slice(0, 6000)).code;
    const gateByTopic = keywords.length > 0 && documentLanguage === topicLanguage;
    if (keywords.length > 0 && !gateByTopic) crossLingual.push({ document: document.filename, documentLanguage, topicLanguage });
    const docHeadings = (document.meta?.headings as string[] | undefined) ?? [];
    headings.push(...docHeadings.map((heading) => `${heading} — ${document.filename}`));
    for (const chunk of document.chunks) {
      const sentences = sentenceSplit(chunk.text);
      for (const sentence of sentences) {
        const normalized = normalizeForCompare(sentence);
        const overlaps = keywords.filter((keyword) => normalized.includes(keyword)).length;
        const hasNumber = /\d/.test(sentence);
        const isDefinition = /\b(is|are|refers to|defined as|means)\b/i.test(sentence) && sentence.length < 220;
        const kind: EvidenceFact["kind"] = hasNumber ? "statistic" : isDefinition ? "definition" : "claim";
        const score = overlaps * 2 + (hasNumber ? 2 : 0) + (kind === "definition" ? 1 : 0) + Math.min(2, wordCount(sentence) / 14);
        if (score < 2 && gateByTopic) continue;
        facts.push({
          text: truncate(sentence, 260),
          locator: chunk.locator,
          document: document.filename,
          kind,
          score,
        });
      }
    }
  }

  const ranked = unique(facts, (fact) => normalizeForCompare(fact.text).slice(0, 90))
    .sort((a, b) => b.score - a.score)
    .slice(0, 32);

  const conflicts = detectConflicts(ranked);
  const references: Reference[] = input.documents.map((document) => {
    const meta = document.meta as { sourceType?: string; provider?: string; url?: string; license?: string; retrievedAt?: string } | undefined;
    if (meta?.sourceType === "web") {
      const retrieved = meta.retrievedAt ? ` · retrieved ${meta.retrievedAt.slice(0, 10)}` : "";
      return {
        label: document.filename,
        kind: "web" as const,
        locator: meta.url ?? document.filename,
        // Other sites (web-pages.ts) are quoted for reference; their copyright is noted once in the slide footnote.
        detail: meta.provider === "web" ? `Web page${retrieved}` : `Wikipedia contributors · ${meta.license ?? "CC BY-SA 4.0"}${retrieved}`,
      };
    }
    return {
      label: document.filename,
      kind: "document" as const,
      locator: document.pageCount ? `${document.pageCount} page${document.pageCount === 1 ? "" : "s"} processed` : `${document.chunks.length} section${document.chunks.length === 1 ? "" : "s"} processed`,
      detail: `Uploaded source · ${document.content.length.toLocaleString()} characters extracted`,
    };
  });

  const codeBlock = findCode(input.documents);
  const relevantFacts = ranked.filter((fact) => fact.score >= 3).length;

  return {
    facts: ranked,
    series: [...allSeries, ...stated].slice(0, 8),
    references,
    conflicts,
    documents: input.documents.map((document) => document.filename),
    headings: unique(headings, (heading) => heading.toLowerCase()).slice(0, 20),
    coverage: ranked.length ? Math.min(1, relevantFacts / Math.max(4, ranked.length)) : 0,
    hasResearch: input.documents.length > 0,
    crossLingual,
    code: codeBlock,
  };
}

function detectConflicts(facts: EvidenceFact[]): Conflict[] {
  const groups = new Map<string, EvidenceFact[]>();
  for (const fact of facts) {
    if (fact.kind !== "statistic") continue;
    const subject = normalizeForCompare(fact.text)
      .replace(/\b\d[\d.,]*\b/g, " ")
      .split(" ")
      .filter((word) => isMeaningfulToken(word, 4))
      .slice(0, 4)
      .join(" ");
    if (!subject) continue;
    groups.set(subject, [...(groups.get(subject) ?? []), fact]);
  }
  const conflicts: Conflict[] = [];
  for (const [subject, group] of groups) {
    if (group.length < 2) continue;
    const numbers = group.map((fact) => fact.text.match(/\b\d[\d.,]*\s?%?/)?.[0] ?? "").filter(Boolean);
    const distinct = unique(numbers, (value) => value);
    if (distinct.length > 1) {
      conflicts.push({
        subject: truncate(subject, 60),
        values: distinct.slice(0, 4),
        locators: unique(group.map((fact) => fact.locator), (locator) => locator).slice(0, 4),
      });
    }
  }
  return conflicts.slice(0, 3);
}

/**
 * A code excerpt from the user's own files. Researched web text is prose, and a keyword alone is not code: the word
 * "class" in "…in its class.\n\nHistory › 2020s…" made an "Implementation detail that matters" slide in a scooter
 * launch deck (2026-12-13). A definition needs a name and a bracket; SQL is written in capitals.
 */
function findCode(documents: SourceDocument[]): { language: string; content: string } | null {
  const combined = documents.filter((document) => document.meta?.sourceType !== "web").map((document) => document.content).join("\n");
  const fenced = combined.match(/```(\w+)?\n([\s\S]{20,600}?)```/);
  if (fenced) return { language: (fenced[1] ?? "text").toLowerCase(), content: fenced[2].trim() };
  const fn = combined.match(/(?:^|\n)[ \t]*((?:export (?:default )?)?(?:async )?(?:def|function|class|interface)\s+\w+\s*[(:{<][\s\S]{10,420}?)(?:\n\s*\n|$)/);
  if (fn) return { language: /^(def|class \w+[(:])/.test(fn[1]) ? "python" : "typescript", content: fn[1].trim() };
  const sql = combined.match(/(?:^|\n)[ \t]*((?:CREATE TABLE|SELECT)\s[\s\S]{10,420}?)(?:\n\s*\n|$)/);
  if (sql) return { language: "sql", content: sql[1].trim() };
  return null;
}

export function evidenceDigest(evidence: Evidence, limit = 12): string {
  if (!evidence.facts.length) return "No uploaded sources. Do not invent statistics, citations or quotes.";
  return evidence.facts
    .slice(0, limit)
    .map((fact, index) => `[${index + 1}] (${fact.locator}) ${fact.text}`)
    .join("\n");
}

export function seriesSummary(series: NumericSeries[]): string {
  return series
    .slice(0, 4)
    .map(
      (item) =>
        `${item.name} (${item.locator}): ${item.labels
          .map((label, index) => `${label}=${item.values[index]}`)
          .join(", ")}`,
    )
    .join("\n");
}

export function findQuotes(documents: SourceDocument[]): { text: string; locator: string } | null {
  for (const document of documents) {
    for (const chunk of document.chunks) {
      // A quotation opens after a space or colon on a capital and closes on its own punctuation. A looser match paired
      // one quotation's closing mark with the next one's opening mark: “was filed by Ogden Bolton Jr. … another patent
      // application for an” was a deck's "In the source's own words" slide (2026-12-13).
      const match = chunk.text.match(/(?:^|[\s:(—–])[“"](\p{Lu}[^“”"]{44,219}[.!?,…])[”"]/u);
      if (match) return { text: truncate(match[1], 200), locator: chunk.locator };
    }
  }
  return null;
}
