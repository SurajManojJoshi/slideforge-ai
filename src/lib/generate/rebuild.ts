import type { LayoutId, Reference, SlideDraft } from "@/lib/types";
import type { SourceDocument } from "@/lib/generate/evidence";
import { suggestTitle } from "@/lib/documents/title";

/**
 * "Edit presentation" / PPT redesign / PDF to PPT: rebuild the uploaded file as slides, keeping its own structure and
 * words. A PowerPoint keeps one slide per source slide; a PDF or Word file gets one slide per heading. Nothing is added
 * that the file does not say. Pure (no I/O), so it is unit-tested.
 */

export type SourceSection = { heading: string; points: string[]; locator: string };
export type SourceOutline = { title: string; subtitle: string; sections: SourceSection[] };

const MAX_POINTS = 6;
const MAX_POINT_CHARS = 240;
/** Short line with no closing punctuation: a heading, a slide title or a list item. */
const isShortLine = (line: string) => line.length <= 80 && line.split(" ").length <= 12 && !/[.!?;:,]$/.test(line);
const clean = (line: string) =>
  line
    .replace(/^[\s•▪◦‣●○■□\-–—*·>]+/, "")
    .replace(/^\(?\d{1,2}[.)]\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
const norm = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** A bullet at the start of a line (before `clean` removes it). Numbers are not counted: "1. Introduction" is often a heading. */
const LIST_MARKER = /^\s*([•▪◦‣●○■□*·]|[-–—]\s)/;

/** Long paragraphs become one point per sentence; very long sentences are cut at a word. */
function toPoints(line: string): string[] {
  const sentences = line.length > 160 ? line.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g)?.map((part) => part.trim()).filter(Boolean) ?? [line] : [line];
  return sentences.map((sentence) => {
    if (sentence.length <= MAX_POINT_CHARS) return sentence;
    const cut = sentence.slice(0, MAX_POINT_CHARS);
    return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), MAX_POINT_CHARS * 0.6)).trim()}…`;
  });
}

function locate(document: SourceDocument, heading: string, fallback: string): string {
  const needle = heading.toLowerCase();
  return document.chunks.find((chunk) => chunk.text.toLowerCase().includes(needle))?.locator ?? fallback;
}

/** Reads one stored document back into title + sections. */
export function outlineFromDocument(document: SourceDocument): SourceOutline {
  const content = document.content ?? "";
  const filename = document.filename;
  const slideBlocks = content.split(/\n*^Slide \d+:\s*/m).filter((block) => block.trim());
  const isDeck = /^Slide 1:/m.test(content) && slideBlocks.length > 0;

  if (isDeck) {
    // PowerPoint: one section per slide, its first line as the heading.
    const slides = slideBlocks.map((block, index) => {
      const lines = block.split("\n").map(clean).filter(Boolean);
      return { heading: lines[0] ?? `Slide ${index + 1}`, points: lines.slice(1).flatMap(toPoints), locator: `${filename} slide ${index + 1}` };
    });
    const [first, ...rest] = slides;
    return { title: first?.heading ?? suggestTitle({ content, filename }), subtitle: (first?.points ?? []).slice(0, 2).join(" · "), sections: rest };
  }

  // PDF, Word, text. Word heading styles mark the sections exactly. Otherwise a heading is a short line with no closing
  // punctuation and no bullet; short lines straight after a heading, or after each other, are list items.
  const title = suggestTitle({ content, filename });
  const titleKey = norm(title.replace(/…$/, ""));
  const styled = new Set(((document.meta?.docHeadings as string[] | undefined) ?? []).map(norm).filter(Boolean));
  const sections: SourceSection[] = [];
  let current: SourceSection | null = null;
  let previousShortPoint = false;
  let titleSkipped = false;
  let subtitle = "";
  for (const raw of content.split("\n")) {
    const marked = LIST_MARKER.test(raw);
    const line = clean(raw);
    if (line.length <= 1 || /^(page\s*)?\d+(\s*of\s*\d+)?$/i.test(line)) continue;
    if (!titleSkipped && !current && !subtitle && titleKey && norm(line).startsWith(titleKey)) {
      titleSkipped = true;
      continue;
    }
    const heading = styled.size
      ? styled.has(norm(line))
      : !marked && isShortLine(line) && (!current || (current.points.length > 0 && !previousShortPoint));
    if (heading) {
      current = { heading: line, points: [], locator: locate(document, line, filename) };
      sections.push(current);
      previousShortPoint = false;
      continue;
    }
    if (!current) {
      // Text before the first heading: a one-line intro becomes the subtitle; more starts an "Overview" section.
      if (!subtitle && !marked && line.length <= 160) {
        subtitle = line;
        continue;
      }
      current = { heading: "Overview", points: [], locator: locate(document, line, filename) };
      sections.push(current);
    }
    previousShortPoint = !styled.size && !marked && isShortLine(line);
    current.points.push(...(isShortLine(line) ? [line] : toPoints(line)));
  }  return { title, subtitle, sections };
}

const STEP_HEADING = /\b(how|steps?|process|stages?|phases?|procedure|next steps|plan)\b/i;

function slideFor(section: SourceSection, filename: string, part: number, parts: number): SlideDraft {
  const title = parts > 1 ? `${section.heading} (${part}/${parts})` : section.heading;
  const points = section.points;
  let layout: LayoutId = "bullets";
  let content: SlideDraft["content"] = { title, bullets: points };
  if (!points.length) {
    layout = "section";
    content = { title };
  } else if (parts === 1 && points.length >= 3 && points.length <= 6 && STEP_HEADING.test(section.heading) && points.every((point) => point.length <= 90)) {
    layout = "process";
    content = { title, steps: points.map((point) => ({ title: point })) };
  }
  return {
    key: `source-${section.locator}-${part}`,
    layout,
    title,
    purpose: "Rebuilt from your file",
    notes: "",
    content,
    sources: [{ label: filename, kind: "document", locator: section.locator, detail: "Your uploaded file" }],
  };
}

/**
 * Builds the slides: a title slide, then the file's own sections in order (long sections continue on a second slide).
 * Several files are rebuilt one after another under the first file's title.
 */
export function rebuildFromSources(input: { documents: SourceDocument[]; topic: string; audience: string; maxSlides?: number }): {
  title: string;
  slides: SlideDraft[];
  sectionsFound: number;
  sectionsDropped: number;
} {
  const maxSlides = Math.max(2, Math.min(24, input.maxSlides ?? 24));
  const outlines = input.documents.map((document) => ({ document, outline: outlineFromDocument(document) }));
  const title = input.topic.trim() || outlines[0]?.outline.title || "Your presentation";
  const subtitle = outlines[0]?.outline.subtitle || input.audience;
  const firstSources: Reference[] = outlines[0] ? [{ label: outlines[0].document.filename, kind: "document", locator: `${outlines[0].outline.sections.length} sections rebuilt` }] : [];
  const slides: SlideDraft[] = [
    {
      key: "title",
      layout: "title",
      title,
      purpose: "Rebuilt from your file",
      notes: "",
      content: { title, subtitle },
      sources: firstSources,
    },
  ];
  let sectionsFound = 0;
  let sectionsDropped = 0;
  for (const { document, outline } of outlines) {
    for (const section of outline.sections) {
      sectionsFound += 1;
      const parts = Math.max(1, Math.ceil(section.points.length / MAX_POINTS));
      for (let part = 1; part <= parts; part += 1) {
        if (slides.length >= maxSlides) {
          if (part === 1) sectionsDropped += 1;
          continue;
        }
        const points = section.points.slice((part - 1) * MAX_POINTS, part * MAX_POINTS);
        slides.push(slideFor({ ...section, points }, document.filename, part, parts));
      }
    }
  }
  return { title, slides, sectionsFound, sectionsDropped };
}
