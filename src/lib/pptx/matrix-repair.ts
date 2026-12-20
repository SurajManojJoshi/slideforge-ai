/**
 * Matrix-driven repair: builds the deck, measures the built file (matrix.ts), fixes the slides the measurement
 * failed (too many words, text shrunk below the readable size, text boxes on top of each other), rebuilds and
 * measures again (at most `passes` times). The fix follows the brief: a slide carries ONE visual form, so side
 * points next to a timeline/steps/cards/table are removed; then long lines are cut at a natural break.
 * Speaker notes are never used (the user does not want them), so every change is visible on the slide and listed
 * in the matrix row's `fixed`. Locked slides are never touched.
 */
import { buildDeckMatrix, crowdLimit, visibleText, type DeckMatrix } from "@/lib/pptx/matrix";
import type { LayoutId, SlideContent, ValidationIssue } from "@/lib/types";
import { isContentCompatible } from "@/lib/layout-intelligence";
import { shortenAtBreak } from "@/lib/text";

const FIXABLE = new Set(["crowding", "font-size", "overlap"]);
const PRIMARY = ["timeline", "steps", "cards", "table", "metrics", "columns", "comparison", "chart", "diagram", "findings", "tiers", "hierarchy"] as const;

const words = (text?: string) => (text?.match(/\S+/g) ?? []).length;

/** shortenAtBreak, else a word cut with "…" that never ends on "the", "of", "by"… (last resort: it reads as broken). */
export function shorten(text: string, max: number): string {
  const natural = shortenAtBreak(text, max);
  if (natural !== null) return natural;
  const cutWords = text.trim().replace(/\s+/g, " ").split(" ").slice(0, max);
  while (cutWords.length > 3 && TRAILING.test(cutWords[cutWords.length - 1])) cutWords.pop();
  return `${cutWords.join(" ").replace(/[,;:—–-]+$/, "")}…`;
}
const TRAILING = /^(the|a|an|of|by|to|in|on|at|for|with|and|or|but|from|into|as|is|are|was|were|has|have|had|that|which|who|its|their|our|this|these)$/i;

const visualName = (content: SlideContent) => {
  const key = PRIMARY.find((name) => {
    const value = content[name as keyof SlideContent];
    return Array.isArray(value) ? value.length > 0 : Boolean(value);
  });
  return key === "steps" ? "steps" : key === "metrics" ? "key figures" : key;
};

/**
 * Cuts about `over` words from one slide's copy, the least important first. `visibleText` is what the built slide
 * shows: content the layout does not draw is left alone (removing it would change nothing on the slide).
 */
export function repairCrowding(content: SlideContent, over: number, visibleText?: string, layout?: string): { content: SlideContent; actions: string[] } {
  const next = structuredClone(content);
  const actions: string[] = [];
  let cut = 0;
  const visual = visualName(next);
  const shown = (text: string) => visibleText === undefined || visibleText.includes(text.trim().slice(0, 24));

  // 1. Side points beside a visual: the visual carries the slide.
  if (visual && next.bullets?.length && next.bullets.some(shown)) {
    cut += words(next.bullets.join(" "));
    actions.push(`Removed ${next.bullets.length} side point(s) competing with the ${visual}: “${next.bullets.join("” / “")}”`);
    delete next.bullets;
  }
  // 2. A lead paragraph above a visual: its first sentence.
  if (cut < over && visual && next.body && words(next.body) > 18 && shown(next.body)) {
    const short = shortenAtBreak(next.body, 18);
    if (short) {
      cut += words(next.body) - words(short);
      next.body = short;
      actions.push("Shortened the lead line to one sentence");
    }
  }
  // 3. Lines cut at a sentence or clause break only (16, then 11 words): never a broken sentence here.
  const tightenAll = (max: number, cutter: (text: string, max: number) => string | null, label: string) => {
    let shortened = 0;
    const tighten = (text: string | undefined) => {
      if (!text || cut >= over || words(text) <= max || !shown(text)) return text;
      const short = cutter(text, max);
      if (!short) return text;
      cut += words(text) - words(short);
      shortened += 1;
      return short;
    };
    next.steps = next.steps?.map((step) => ({ ...step, detail: tighten(step.detail) }));
    next.timeline = next.timeline?.map((item) => ({ ...item, detail: tighten(item.detail) }));
    next.cards = next.cards?.map((card) => ({ ...card, body: tighten(card.body) ?? card.body }));
    next.columns = next.columns?.map((column) => ({ ...column, body: tighten(column.body), points: column.points?.map((point) => tighten(point) ?? point) }));
    next.bullets = next.bullets?.map((bullet) => tighten(bullet) ?? bullet);
    if (!visual) next.body = tighten(next.body);
    if (shortened) actions.push(`${label} ${shortened} line(s) to ${max} words or fewer`);
  };
  for (const max of [16, 11]) if (cut < over) tightenAll(max, shortenAtBreak, "Shortened");
  // 4. Still too long: a list of more than three items loses its last items, whole (first items lead).
  const titleOf = (item: unknown) => (typeof item === "string" ? item : String((item as { title?: string; finding?: string }).title ?? (item as { finding?: string }).finding ?? ""));
  const sizeOf = (item: unknown) => words(typeof item === "string" ? item : Object.values(item as Record<string, unknown>).filter((v) => typeof v === "string").join(" "));
  // Then lists of points, cards or findings go down to two whole items before any sentence is cut with "…": two whole
  // points read better than three broken ones (the "split, don't squeeze" rule of slides_maker's lint; a statement
  // slide's three points were cut mid-word on two business decks, 2026-12-18). Steps and timelines keep three.
  // Under a lead paragraph, one whole point and then none before any cut: a statement slide's point read "…employees
  // who split…" (hybrid work policy, 2026-12-18). The paragraph says what the slide is about on its own.
  const floors: [readonly ("bullets" | "cards" | "steps" | "timeline" | "findings")[], number][] = [
    [["bullets", "cards", "steps", "timeline", "findings"], 3],
    [["bullets", "cards", "findings"], 2],
    ...(next.body ? ([[["bullets"], 1], [["bullets"], 0]] as [readonly "bullets"[], number][]) : []),
  ];
  for (const [keys, floor] of floors)
    for (const key of keys) {
      const list = next[key] as unknown[] | undefined;
      if (!list || list.length <= floor || cut >= over || !list.some((item) => shown(titleOf(item)))) continue;
      const dropped: unknown[] = [];
      let saved = 0;
      while (cut + saved < over && list.length - dropped.length > floor) {
        const item = list[list.length - 1 - dropped.length];
        dropped.push(item);
        saved += sizeOf(item);
      }
      // Never below what the layout draws: a hub left with two cards exported empty (Newton's laws, 2026-12-18).
      if (layout && !isContentCompatible(layout as LayoutId, { ...next, [key]: list.slice(0, list.length - dropped.length) })) continue;
      cut += saved;
      (next as Record<string, unknown>)[key] = list.slice(0, list.length - dropped.length);
      actions.push(`Removed the last ${dropped.length} ${key === "bullets" ? "point" : "item"}(s): “${dropped.reverse().map(titleOf).join("” / “")}”`);
    }
  // 5. Last resort: a word cut with "…".
  if (cut < over) tightenAll(11, shorten, "Cut");
  return { content: next, actions };
}

type Slide = { id?: string; layout: string; title: string; content: SlideContent; locked?: boolean };

export async function verifyAndRepair<S extends Slide, B extends { buffer: Buffer }>(input: {
  slides: S[];
  /** The content review, re-run after each repair so the reported issues describe the repaired slides. */
  review: (slides: S[]) => ValidationIssue[];
  build: (slides: S[]) => Promise<B>;
  /** 0 = measure only (a plain export never changes the user's slides). */
  passes: number;
}): Promise<{ slides: S[]; built: B; matrix: DeckMatrix; issues: ValidationIssue[]; changed: { id: string; content: SlideContent; actions: string[] }[] }> {
  let slides = input.slides;
  let issues = input.review(slides);
  let built = await input.build(slides);
  let matrix = await buildDeckMatrix(built.buffer, slides, issues);
  const log = new Map<string, string[]>();
  for (let pass = 0; pass < input.passes; pass += 1) {
    let any = false;
    slides = slides.map((slide, index) => {
      const row = matrix.rows[index];
      if (!row || row.pass || slide.locked || !row.checks.some((check) => !check.pass && FIXABLE.has(check.id))) return slide;
      // Cut what is over the limit plus a small margin; shrunk or clashing text (not over) needs about a tenth less.
      const over = row.words > crowdLimit(slide.layout) ? row.words - crowdLimit(slide.layout) + 4 : Math.ceil(row.words * 0.1);
      const fixed = repairCrowding(slide.content, over, visibleText.get(row), slide.layout);
      if (!fixed.actions.length) return slide;
      any = true;
      log.set(row.slideId, [...(log.get(row.slideId) ?? []), ...fixed.actions]);
      return { ...slide, content: fixed.content };
    });
    if (!any) break;
    issues = input.review(slides);
    built = await input.build(slides);
    matrix = await buildDeckMatrix(built.buffer, slides, issues);
  }
  for (const row of matrix.rows) {
    const actions = log.get(row.slideId);
    if (actions) row.fixed = actions;
  }
  const changed = slides.flatMap((slide, index) => {
    const id = matrix.rows[index]?.slideId;
    const actions = id ? log.get(id) : undefined;
    return actions && slide.id ? [{ id: slide.id, content: slide.content, actions }] : [];
  });
  return { slides, built, matrix, issues, changed };
}
