/**
 * Deck matrix: what each slide of the BUILT .pptx actually contains (headline and where it sits, content type,
 * visual, images, fonts, every shape's position) plus pass/fail checks. Read from the archive itself, never from
 * the builder's intent, so it verifies the file people download. Runs after every generation and every export.
 */
import JSZip from "jszip";
import { LAYOUT_MAP, LAYOUTS } from "@/lib/layouts";
import { PLACEHOLDER, TO_FILL } from "@/lib/generate/arcs";
import type { LayoutId, SlideContent, ValidationIssue } from "@/lib/types";

export type MatrixCheck = { id: string; label: string; pass: boolean; detail?: string };
export type MatrixShape = { kind: "text" | "image" | "table" | "chart" | "shape"; x: number; y: number; w: number; h: number; text?: string };
export type MatrixRow = {
  slide: number;
  slideId: string;
  layout: string;
  headline: string;
  headlinePlacement: string;
  contentType: string;
  visual: string;
  images: { alt: string; position: string }[];
  fonts: string[];
  fontSizes: { min: number; max: number } | null;
  words: number;
  /** Text, picture, table and chart frames in % of the slide (decorative shapes are left out). */
  positions: MatrixShape[];
  checks: MatrixCheck[];
  pass: boolean;
  /** What matrix-repair.ts changed on this slide before the final measurement. */
  fixed?: string[];
};
export type DeckMatrix = {
  checkedAt: string;
  slides: number;
  passed: number;
  fonts: string[];
  layouts: string[];
  visuals: string[];
  images: number;
  deckChecks: MatrixCheck[];
  rows: MatrixRow[];
  verdict: "pass" | "attention";
};

/** Everything a built slide shows, per matrix row: for the repair step, never stored (positions keep only 60 characters). */
export const visibleText = new WeakMap<MatrixRow, string>();

type SlideIn ={ id?: string; layout: string; title: string; eyebrow?: string; content: SlideContent };

// A slide's reading budget: footer excluded, title and source line included. slides_maker warns above ~70 words on a
// presented deck, but 70 cut whole process steps to "…" here: three steps cannot lose one (2026-12-18), so 90 stays.
const MAX_WORDS = 90;
/** Frames starting below this (% of slide height) are the running footer. */
const FOOTER_Y = 93;
/** Words a slide may carry in the built file. A source list is read, not presented, so it may hold more. */
export const crowdLimit = (layout: string) => (layout === "references" ? 150 : MAX_WORDS);
const MIN_FONT_PT = 8;
const MAX_HEADLINE_WORDS = 14;

const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");
const norm = (s: string) => decode(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const wordCount = (s: string) => (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’.,%$-]*/gu) ?? []).length;

export function contentTypeOf(c: SlideContent): string {
  const parts: string[] = [];
  if (c.table?.rows?.length) parts.push("Table");
  if (c.chart) parts.push("Chart");
  if (c.diagram) parts.push("Diagram");
  if (c.timeline?.length) parts.push(`Timeline (${c.timeline.length})`);
  if (c.steps?.length) parts.push(`Steps (${c.steps.length})`);
  if (c.metrics?.length) parts.push(`Key figures (${c.metrics.length})`);
  if (c.comparison) parts.push("Comparison");
  if (c.cards?.length) parts.push(`Cards (${c.cards.length})`);
  if (c.columns?.length) parts.push(`Columns (${c.columns.length})`);
  if (c.tiers?.length || c.hierarchy?.length) parts.push("Hierarchy");
  if (c.quote?.text) parts.push("Quote");
  if (c.references?.length) parts.push(`Sources (${c.references.length})`);
  if (c.bullets?.length) parts.push(`Points (${c.bullets.length})`);
  if (c.body) parts.push(wordCount(c.body) > 30 ? "Paragraph" : "Statement");
  if (!parts.length) parts.push(c.subtitle ? "Title + subtitle" : "Title only");
  return parts.join(" + ");
}

function placement(x: number, y: number, w: number, h: number): string {
  const cy = y + h / 2;
  const cx = x + w / 2;
  const v = cy < 34 ? "Top" : cy > 66 ? "Bottom" : "Middle";
  const hz = w > 70 ? "full width" : cx < 40 ? "left" : cx > 60 ? "right" : "centre";
  return `${v}, ${hz}`;
}

const box = (xml: string, sw: number, sh: number) => {
  const off = xml.match(/<a:off x="(-?\d+)" y="(-?\d+)"\s*\/>/);
  const ext = xml.match(/<a:ext cx="(\d+)" cy="(\d+)"\s*\/>/);
  if (!off || !ext) return null;
  const r = (v: number, of: number) => Math.round((v / of) * 1000) / 10;
  return { x: r(Number(off[1]), sw), y: r(Number(off[2]), sh), w: r(Number(ext[1]), sw), h: r(Number(ext[2]), sh) };
};

const overlap = (a: MatrixShape, b: MatrixShape) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.max(0.01, Math.min(a.w * a.h, b.w * b.h));
};

export async function buildDeckMatrix(buffer: Buffer, slides: SlideIn[], issues: ValidationIssue[] = []): Promise<DeckMatrix> {
  const zip = await JSZip.loadAsync(buffer);
  const presentation = (await zip.file("ppt/presentation.xml")?.async("string")) ?? "";
  const size = presentation.match(/<p:sldSz cx="(\d+)" cy="(\d+)"/);
  const sw = Number(size?.[1] ?? 12192000);
  const sh = Number(size?.[2] ?? 6858000);
  const rows: MatrixRow[] = [];

  for (let index = 0; index < slides.length; index += 1) {
    const slide = slides[index];
    const xml = (await zip.file(`ppt/slides/slide${index + 1}.xml`)?.async("string")) ?? "";
    const shapes: MatrixShape[] = [];
    const images: MatrixRow["images"] = [];
    const visualParts = new Set<string>();

    for (const m of xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)) {
      const b = box(m[1], sw, sh);
      const text = [...m[1].matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => decode(t[1])).join(" ").trim();
      if (b && text) shapes.push({ kind: "text", ...b, text });
    }
    for (const m of xml.matchAll(/<p:pic>([\s\S]*?)<\/p:pic>/g)) {
      const b = box(m[1], sw, sh);
      if (!b) continue;
      shapes.push({ kind: "image", ...b });
      images.push({ alt: decode(m[1].match(/descr="([^"]*)"/)?.[1] ?? ""), position: placement(b.x, b.y, b.w, b.h) });
    }
    for (const m of xml.matchAll(/<p:graphicFrame>([\s\S]*?)<\/p:graphicFrame>/g)) {
      const b = box(m[1], sw, sh);
      const kind = /<a:tbl>/.test(m[1]) ? "table" : /chart"/.test(m[1]) || /<c:chart/.test(m[1]) ? "chart" : "shape";
      if (b) shapes.push({ kind, ...b, ...(kind === "table" ? { text: [...m[1].matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => decode(t[1])).join(" ") } : {}) });
      if (kind === "table") visualParts.add("Table");
      if (kind === "chart") visualParts.add("Chart");
    }
    if (images.length) visualParts.add(images.length > 1 ? `Images (${images.length})` : "Image");
    const diagramType = (slide.content.diagram as { type?: string } | undefined)?.type;
    if (diagramType) visualParts.add(`Diagram: ${diagramType}`);
    // Timelines, staircases, icon grids… are drawn from native shapes: count the text-free shapes that draw them.
    const drawn = [...xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)].filter((m) => !/<a:t>[^<]/.test(m[1])).length;
    const definition = LAYOUT_MAP[slide.layout as LayoutId];
    if (!visualParts.size && drawn >= 3 && definition && (["diagram", "evidence"].includes(definition.category) || slide.layout === "icon-grid")) visualParts.add(`Drawn ${definition.label.toLowerCase()} (${drawn} shapes)`);
    const visual = visualParts.size ? [...visualParts].join(" + ") : "Text only";

    const fonts = [...new Set([...xml.matchAll(/<a:latin typeface="([^"]+)"/g)].map((f) => decode(f[1])))];
    const sizes = [...xml.matchAll(/<a:(?:rPr|defRPr)[^>]*\ssz="(\d+)"/g)].map((s) => Number(s[1]) / 100);
    const fontSizes = sizes.length ? { min: Math.min(...sizes), max: Math.max(...sizes) } : null;
    const allText = shapes.map((s) => s.text ?? "").join(" ");
    // The running footer (deck name, page number) repeats on every slide and is not read as content.
    const words = wordCount(shapes.filter((s) => s.y < FOOTER_Y).map((s) => s.text ?? "").join(" "));

    const wanted = norm(slide.title);
    const titleShape =
      shapes.find((s) => s.kind === "text" && norm(s.text ?? "") === wanted) ??
      shapes.find((s) => s.kind === "text" && wanted.length > 3 && norm(s.text ?? "").includes(wanted));
    const headline = titleShape?.text ?? "";
    const headlinePlacement = titleShape ? placement(titleShape.x, titleShape.y, titleShape.w, titleShape.h) : "Not found";

    const texts = shapes.filter((s) => s.kind === "text");
    const clashes: string[] = [];
    for (let a = 0; a < texts.length; a += 1)
      for (let b = a + 1; b < texts.length; b += 1)
        if (overlap(texts[a], texts[b]) > 0.2) clashes.push(`"${(texts[a].text ?? "").slice(0, 24)}" / "${(texts[b].text ?? "").slice(0, 24)}"`);
    const outside = shapes.filter((s) => s.kind !== "shape" && (s.x < -0.5 || s.y < -0.5 || s.x + s.w > 100.5 || s.y + s.h > 100.5));
    const open = issues.filter((issue) => (issue.slideId ? issue.slideId === slide.id : issue.slideIndex === index + 1)).filter((issue) => !issue.resolved);

    const maxWords = crowdLimit(slide.layout);
    const raw = JSON.stringify(slide.content ?? {});
    // A layout with all its own fields empty is a headline over nothing (a blank "How AI works" process slide), and a
    // layout's purpose is a note to the writer, never slide text ("Land three sharp points with context"). Both scored
    // 100 on 2026-12-11.
    const fields: readonly string[] = LAYOUT_MAP[slide.layout as LayoutId]?.fields ?? [];
    const content = (slide.content ?? {}) as Record<string, unknown>;
    const has = (value: unknown) => (Array.isArray(value) ? value.length > 0 : typeof value === "string" ? value.trim().length > 0 : Boolean(value));
    // Diagram layouts also draw their items from other lists (a hub's spokes from bullets), so any list counts.
    const filled = !fields.length || fields.some((field) => has(content[field])) || ["bullets", "cards", "steps", "timeline", "columns", "metrics", "table"].some((field) => has(content[field]));
    const note = LAYOUTS.find((layout) => raw.includes(layout.purpose));
    const checks: MatrixCheck[] = [
      { id: "content", label: "Layout filled, no notes to the writer", pass: filled && !note, detail: !filled ? `nothing in its ${fields.join("/")}` : note ? `“${note.purpose}” shown as text` : undefined },
      { id: "headline", label: "Headline present and short", pass: Boolean(headline) && wordCount(headline) <= MAX_HEADLINE_WORDS, detail: headline ? `${wordCount(headline)} words` : "no headline found in the file" },
      { id: "crowding", label: `Not overcrowded (max ${maxWords} words)`, pass: words <= maxWords, detail: `${words} words` },
      { id: "font-size", label: `Readable text (min ${MIN_FONT_PT} pt)`, pass: !fontSizes || fontSizes.min >= MIN_FONT_PT, detail: fontSizes ? `${fontSizes.min}-${fontSizes.max} pt` : "no sized text" },
      { id: "overlap", label: "No text boxes on top of each other", pass: !clashes.length, detail: clashes.slice(0, 2).join("; ") || undefined },
      { id: "bounds", label: "Everything inside the slide", pass: !outside.length, detail: outside.length ? `${outside.length} frame(s) cross the edge` : undefined },
      { id: "alt-text", label: "Every image has a description", pass: images.every((image) => image.alt.trim()), detail: images.length ? `${images.length} image(s)` : "no images" },
      { id: "review", label: "No open review issues", pass: !open.some((issue) => issue.severity !== "minor"), detail: open.map((issue) => issue.message).slice(0, 2).join(" ") || undefined },
      // Template guidance or an empty figure slot reads as finished but says nothing about the subject. Read from the
      // content: some layouts do not draw the footnote that carries the guidance marker.
      { id: "facts", label: "Real content, no template text", pass: !raw.includes(TO_FILL) && !raw.includes(PLACEHOLDER), detail: raw.includes(PLACEHOLDER) ? `${raw.split(PLACEHOLDER).length - 1} figure(s) to add` : raw.includes(TO_FILL) ? "template guidance: add your facts" : undefined },
    ];
    rows.push({
      slide: index + 1,
      slideId: slide.id ?? String(index + 1),
      layout: slide.layout,
      headline,
      headlinePlacement,
      contentType: contentTypeOf(slide.content),
      visual,
      images,
      fonts,
      fontSizes,
      words,
      positions: shapes.filter((s) => s.kind !== "shape").map((s) => ({ ...s, ...(s.text ? { text: s.text.slice(0, 60) } : {}) })),
      checks,
      pass: checks.every((check) => check.pass),
    });
    visibleText.set(rows[rows.length - 1], allText);
  }

  const fonts = [...new Set(rows.flatMap((row) => row.fonts))];
  const headlines = rows.map((row) => norm(row.headline)).filter(Boolean);
  const repeated = headlines.filter((h, i) => headlines.indexOf(h) !== i);
  let run = 1;
  let longestRun = 1;
  for (let i = 1; i < rows.length; i += 1) {
    run = rows[i].layout === rows[i - 1].layout ? run + 1 : 1;
    longestRun = Math.max(longestRun, run);
  }
  const deckChecks: MatrixCheck[] = [
    { id: "fonts", label: "Consistent type (max 3 font families)", pass: fonts.length <= 3, detail: fonts.join(", ") },
    { id: "unique-headlines", label: "No repeated headline", pass: !repeated.length, detail: repeated.length ? `${repeated.length} repeated` : undefined },
    { id: "layout-variety", label: "No layout used 3 slides in a row", pass: longestRun < 3, detail: `longest run ${longestRun}` },
    { id: "slides", label: "Every slide verified", pass: rows.length === slides.length, detail: `${rows.length}/${slides.length}` },
  ];
  const passed = rows.filter((row) => row.pass).length;
  return {
    checkedAt: new Date().toISOString(),
    slides: rows.length,
    passed,
    fonts,
    layouts: [...new Set(rows.map((row) => row.layout))],
    visuals: [...new Set(rows.map((row) => row.visual).filter((v) => v !== "Text only"))],
    images: rows.reduce((total, row) => total + row.images.length, 0),
    deckChecks,
    rows,
    verdict: passed === rows.length && deckChecks.every((check) => check.pass) ? "pass" : "attention",
  };
}

/** One line for notices and run logs: "Matrix 11/12 slides pass Â· fonts Inter, Georgia Â· 1 image Â· 3 visuals". */
export function matrixSummary(matrix: DeckMatrix): string {
  const failed = matrix.deckChecks.filter((check) => !check.pass).map((check) => check.label.toLowerCase());
  return `Matrix ${matrix.passed}/${matrix.slides} slides pass Â· fonts ${matrix.fonts.join(", ") || "none"} Â· ${matrix.images} image(s) Â· ${matrix.visuals.length} visual type(s)${failed.length ? ` Â· deck: ${failed.join(", ")}` : ""}`;
}
