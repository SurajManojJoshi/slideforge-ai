/**
 * Document summary for the summarizer tool. Extractive and deterministic: it reuses the deck engine's knowledge
 * extraction (selected, shortened source sentences with their slide/page locators) and adds a short summary per slide or
 * page. Nothing is paraphrased into a new claim.
 */
import type { DocumentChunk } from "@/lib/documents/extract";
import { buildKnowledge, compressSentence } from "@/lib/generate/summarize";
import { normalizeForCompare, splitSentences, unique, wordCount } from "@/lib/text";

export type SummaryPoint = { text: string; where: string };

export type DocumentSummary = {
  title: string;
  kind: string;
  overview: string | null;
  keyPoints: SummaryPoint[];
  sections: { label: string; title: string; summary: string }[];
  steps: SummaryPoint[];
  examples: SummaryPoint[];
  challenges: SummaryPoint[];
  benefits: SummaryPoint[];
  milestones: SummaryPoint[];
  stats: { words: number; sections: number; readingMinutes: number };
  markdown: string;
  text: string;
};

const STOP = new Set(
  "the and for are but not you all any can had her was one our out day get has him his how man new now old see two way who boy did its let put say she too use that with have this will your from they know want been good much some time very when come here just like long make many more only over such take than them well were what which their there these those into about would could should other after first also because between through during before under while where being both each most same then while upon slide slides page".split(" "),
);

/** The most frequent meaningful words: they steer which sentences count as central. */
export function topKeywords(text: string, max = 8): string[] {
  const counts = new Map<string, number>();
  for (const word of normalizeForCompare(text).split(/\s+/)) {
    if (word.length < 4 || STOP.has(word) || /^\d+$/.test(word)) continue;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts.entries()].filter(([, count]) => count > 1).sort((a, b) => b[1] - a[1]).slice(0, max).map(([word]) => word);
}

/** "deck.pptx slide 3" → "Slide 3", "report.pdf p.2" → "Page 2". */
export function whereFrom(locator: string, filename: string): string {
  const rest = locator.startsWith(filename) ? locator.slice(filename.length).trim() : locator;
  const slide = rest.match(/slide\s*(\d+)/i);
  if (slide) return `Slide ${slide[1]}`;
  const page = rest.match(/p\.\s*(\d+)/i);
  if (page) return `Page ${page[1]}`;
  return rest.replace(/^§\s*/, "") || "Document";
}

function sectionSummary(text: string, keywords: string[]): { title: string; summary: string } {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const title = (lines[0] ?? "").slice(0, 100);
  const body = lines.slice(1).join(" ");
  if (!body) return { title, summary: "" };
  const sentences = splitSentences(body).filter((sentence) => wordCount(sentence) >= 4);
  if (!sentences.length) {
    // Bullet fragments without full stops: list the first few as they are.
    const fragments = lines.slice(1, 4).map((line) => line.replace(/[.;,]+$/, ""));
    return { title, summary: `${fragments.join("; ")}${lines.length > 4 ? "; …" : ""}.` };
  }
  const scored = sentences.map((sentence, index) => {
    const normal = normalizeForCompare(sentence);
    const hits = keywords.filter((keyword) => normal.includes(keyword)).length;
    return { sentence, score: hits * 2 - index * 0.3 + (wordCount(sentence) >= 8 && wordCount(sentence) <= 30 ? 1 : 0) };
  });
  const best = scored.sort((a, b) => b.score - a.score)[0].sentence;
  return { title, summary: compressSentence(best, 28) };
}

/**
 * One chunk per slide for the sentence extractor. Slide text is line-based (title, then bullets without full stops), and
 * the extractor only splits on punctuation, so the raw text would fuse "Slide 1: Title Bullet one Bullet two" into one
 * fake sentence. Here the title becomes the section name (so key points spread across slides) and every line ends as
 * its own sentence. PDF pages keep the extractor's chunks: their line breaks are wrapping, not sentence ends.
 */
export function slideChunks(filename: string, slides: string[]): DocumentChunk[] {
  return slides.flatMap((raw, index) => {
    const lines = raw.split("\n").map((line) => line.replace(/^[-•*▪◦‣]\s*/, "").trim()).filter(Boolean);
    const [title = "", ...body] = lines;
    if (!body.length) return [];
    const text = body.map((line) => (/[.!?…:]$/.test(line) ? line : `${line}.`)).join(" ");
    const section = title.replace(/§/g, "").slice(0, 80);
    return [{ id: `slide-${index + 1}`, text, locator: `${filename} slide ${index + 1}${section ? ` § ${section}` : ""}`, tokens: Math.ceil(text.length / 4) }];
  });
}

export function summarizeDocument(input: { filename: string; kind: string; content: string; chunks: DocumentChunk[]; sections: string[]; title?: string }): DocumentSummary {
  const keywords = topKeywords(input.content);
  const chunks = input.kind === "pptx" && input.sections.length ? slideChunks(input.filename, input.sections) : input.chunks;
  const knowledge = buildKnowledge([{ filename: input.filename, content: input.content, chunks, numericSeries: [] }], keywords);
  const point = (item: { text: string; locator: string }): SummaryPoint => ({ text: item.text, where: whereFrom(item.locator, input.filename) });
  // The deck engine files sentences into steps/benefits/examples before choosing key points, so a short document can be
  // left with almost none. A summary's key points must stand on their own: top them up from those groups (in source
  // order) so even a three-slide deck gets at least three.
  const primary = [...(knowledge.definition ? [knowledge.definition] : []), ...knowledge.keyPoints];
  const topUp = primary.length >= 3 ? [] : [...knowledge.benefits, ...knowledge.challenges, ...knowledge.steps, ...knowledge.examples];
  const keyPoints = unique([...primary, ...topUp].map(point), (item) => normalizeForCompare(item.text)).slice(0, primary.length >= 3 ? 7 : Math.max(3, primary.length));
  // A point already listed as a key point is not repeated under steps/benefits/….
  const inKeyPoints = new Set(keyPoints.map((item) => normalizeForCompare(item.text)));
  const rest = (items: { text: string; locator: string }[], max: number) => items.map(point).filter((item) => !inKeyPoints.has(normalizeForCompare(item.text))).slice(0, max);
  const label = input.kind === "pptx" ? "Slide" : "Page";
  const sections = input.sections
    .slice(0, 40)
    .map((text, index) => ({ label: `${label} ${index + 1}`, ...sectionSummary(text, keywords) }))
    .filter((section) => section.title || section.summary);
  const words = wordCount(input.content);
  const title = (input.title?.trim() || input.filename.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ")).slice(0, 120);
  const summary: Omit<DocumentSummary, "markdown" | "text"> = {
    title,
    kind: input.kind,
    overview: knowledge.definition?.text ?? keyPoints[0]?.text ?? null,
    keyPoints,
    sections,
    steps: rest(knowledge.steps, 6),
    examples: rest(knowledge.examples, 5),
    challenges: rest(knowledge.challenges, 5),
    benefits: rest(knowledge.benefits, 5),
    milestones: knowledge.milestones.slice(0, 6).map((item) => ({ text: item.text, where: whereFrom(item.locator, input.filename) })),
    stats: { words, sections: input.sections.length, readingMinutes: Math.max(1, Math.round(words / 220)) },
  };
  return { ...summary, ...renderSummary(summary) };
}

function renderSummary(summary: Omit<DocumentSummary, "markdown" | "text">): { markdown: string; text: string } {
  const groups: [string, SummaryPoint[]][] = [
    ["Key points", summary.keyPoints],
    ["Steps", summary.steps],
    ["Examples", summary.examples],
    ["Challenges", summary.challenges],
    ["Benefits", summary.benefits],
    ["Dates", summary.milestones],
  ];
  const md: string[] = [`# Summary: ${summary.title}`, ""];
  const txt: string[] = [`Summary: ${summary.title}`, ""];
  if (summary.overview) {
    md.push(`**In one line:** ${summary.overview}`, "");
    txt.push(`In one line: ${summary.overview}`, "");
  }
  for (const [heading, items] of groups) {
    if (!items.length) continue;
    md.push(`## ${heading}`, ...items.map((item) => `- ${item.text} *(${item.where})*`), "");
    txt.push(heading.toUpperCase(), ...items.map((item) => `- ${item.text} (${item.where})`), "");
  }
  if (summary.sections.length) {
    md.push(`## ${summary.kind === "pptx" ? "Slide by slide" : "Page by page"}`, ...summary.sections.map((section) => `- **${section.label}: ${section.title}**${section.summary ? ` ${section.summary}` : ""}`), "");
    txt.push(summary.kind === "pptx" ? "SLIDE BY SLIDE" : "PAGE BY PAGE", ...summary.sections.map((section) => `- ${section.label}: ${section.title}${section.summary ? `. ${section.summary}` : ""}`), "");
  }
  const footer = "Extractive summary: every point is a shortened sentence from the document, with its slide or page.";
  md.push(`*${footer}*`);
  txt.push(footer);
  return { markdown: md.join("\n"), text: txt.join("\n") };
}
