/**
 * Content consistency + professional language, applied across the whole deck.
 *
 *  - polishText: acronym casing ("ai" → "AI"), "a AI" → "an AI", filler words, doubled words, stray spacing/punctuation.
 *    English only; other languages are returned untouched because these rules would damage them.
 *  - dedupeDeck: the same point repeated on several slides is kept where it first appears and removed later, as long as
 *    the later list keeps at least two points (a slide is never emptied to satisfy the rule).
 *  - findContradictions: the same labelled metric shown with different values on different slides.
 */
import type { SlideContent, SlideDraft } from "@/lib/types";
import { normalizeForCompare, similarity } from "@/lib/text";

// "ml" is deliberately absent: in science decks it means millilitres.
const ACRONYM_FIX: [RegExp, string][] = [
  [/\bai\b/g, "AI"], [/\biot\b/g, "IoT"], [/\bapis?\b/g, "API"], [/\bkpis?\b/g, "KPI"], [/\bceo\b/g, "CEO"],
  [/\bcfo\b/g, "CFO"], [/\bcto\b/g, "CTO"], [/\besg\b/g, "ESG"], [/\bgdp\b/g, "GDP"], [/\bllms?\b/g, "LLM"], [/\bsaas\b/g, "SaaS"],
  [/\broi\b/g, "ROI"], [/\bdna\b/g, "DNA"], [/\bnasa\b/g, "NASA"], [/\bcovid\b/g, "COVID"], [/\bdevops\b/g, "DevOps"], [/\bux\b/g, "UX"],
];

const FILLERS: [RegExp, string][] = [
  // Only words that carry no meaning. "just", "simply", "quite" are excluded: "not just X" ≠ "not X".
  [/\b(really|basically|actually|literally) (?=\w)/gi, ""],
  [/\bvery (?=(important|useful|good|big|large|small|clear|easy|hard|difficult|fast|slow|high|low)\b)/gi, ""],
  [/\bin order to\b/gi, "to"],
  [/\bdue to the fact that\b/gi, "because"],
  [/\bat this point in time\b/gi, "now"],
  [/\bin the event that\b/gi, "if"],
  [/\ba (?=(?:[aeiouAEIOU]\w|AI|FDA|HR|ML|SQL|LLM|NLP|MRI|ESG|SME|NGO|X-ray|8|11|18)\b)/g, "an "],
  [/\bA (?=(?:[aeiouAEIOU]\w|AI|FDA|HR|ML|SQL|LLM|NLP|MRI|ESG|SME|NGO)\b)/g, "An "],
];

export function polishText(value: string, language = "en"): string {
  if (!value || language !== "en") return value;
  let text = value;
  // Acronyms: only fix all-lower-case tokens (a deliberate "Ai" or "AI" is already fine).
  for (const [pattern, replacement] of ACRONYM_FIX) {
    // A plural match ("apis") is one letter longer than its replacement ("API") → "APIs".
    text = text.replace(pattern, (match) => (match === match.toLowerCase() ? (match.length > replacement.length ? `${replacement}s` : replacement) : match));
  }
  for (const [pattern, replacement] of FILLERS) text = text.replace(pattern, replacement);
  text = text
    .replace(/\b([A-Za-z]+) \1\b/gi, (match, word: string) => (/^(that|had|is)$/i.test(word) ? match : word)) // "the the" → "the"
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([,;:])(?=[^\s\d/])/g, "$1 ")
    .replace(/(?<!\.)\.\.(?!\.)/g, ".")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return text;
}

/** Applies a string transform to every human-readable field of a slide (never to numbers, ids or URLs). */
export function mapSlideText(slide: SlideDraft, fn: (value: string) => string): SlideDraft {
  const c = slide.content;
  const map = (value: string | undefined) => (typeof value === "string" ? fn(value) : value);
  const content: SlideContent = {
    ...c,
    title: fn(c.title ?? slide.title),
    eyebrow: map(c.eyebrow),
    subtitle: map(c.subtitle),
    kicker: map(c.kicker),
    body: map(c.body),
    bullets: c.bullets?.map(fn),
    columns: c.columns?.map((column) => ({ ...column, title: fn(column.title), body: map(column.body), points: column.points?.map(fn) })),
    cards: c.cards?.map((card) => ({ ...card, title: fn(card.title), body: fn(card.body) })),
    timeline: c.timeline?.map((item) => ({ ...item, title: fn(item.title), detail: map(item.detail) })),
    steps: c.steps?.map((step) => ({ ...step, title: fn(step.title), detail: map(step.detail) })),
    // findings, quotes, tables and code are verbatim source material and are never rewritten.
    footnote: map(c.footnote),
  };
  for (const key of Object.keys(content) as (keyof SlideContent)[]) if (content[key] === undefined) delete content[key];
  return { ...slide, title: fn(slide.title), notes: slide.notes ? fn(slide.notes) : slide.notes, content };
}

/* ── Repetition across slides ───────────────────────────────────────────── */

type PointRef = { slide: number; list: "bullets" | "column" | "card" | "step"; index: number; sub?: number; text: string };

function pointsOf(slide: SlideDraft, slideIndex: number): PointRef[] {
  const refs: PointRef[] = [];
  slide.content.bullets?.forEach((text, index) => refs.push({ slide: slideIndex, list: "bullets", index, text }));
  slide.content.columns?.forEach((column, index) => column.points?.forEach((text, sub) => refs.push({ slide: slideIndex, list: "column", index, sub, text })));
  // A card's body is its point: with the title in front, "Evaporation The cycle starts when water…" no longer matched
  // the same sentence on the definition slide (2026-12-13).
  slide.content.cards?.forEach((card, index) => refs.push({ slide: slideIndex, list: "card", index, text: card.body || card.title }));
  slide.content.steps?.forEach((step, index) => refs.push({ slide: slideIndex, list: "step", index, text: step.detail || step.title }));
  return refs;
}

/** Fixed slides whose job is to restate (agenda, summary, Q&A) are allowed to repeat earlier points. */
const RESTATING = new Set(["title", "agenda", "conclusion", "qa", "references", "section"]);

/** The same point, also when one copy was shortened ("The ocean plays a key role in the water cycle…"). */
function samePoint(a: string, b: string, threshold: number): boolean {
  if (similarity(a, b) >= threshold) return true;
  const x = normalizeForCompare(a.replace(/…$/, ""));
  const y = normalizeForCompare(b.replace(/…$/, ""));
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.split(" ").length >= 6 && long.includes(short);
}

export function dedupeDeck(slides: SlideDraft[], threshold = 0.8): { slides: SlideDraft[]; removed: { slide: number; text: string; firstSeen: number }[] } {
  const seen: PointRef[] = [];
  const removed: { slide: number; text: string; firstSeen: number }[] = [];
  const next: (SlideDraft | null)[] = [];
  /**
   * A card or step that repeats a bullet of an earlier slide keeps its place and the bullet goes, when that slide keeps
   * two points: "Second law" is a core idea on the concepts slide, the same sentence on "Why it matters" is a side point
   * (Newton's laws, 2026-12-18). Returns whether the earlier copy was removed.
   */
  const removeEarlier = (earlier: PointRef, laterSlide: number): boolean => {
    const target = next[earlier.slide];
    const bullets = target?.content.bullets;
    if (!target || earlier.list !== "bullets" || !bullets || !(bullets.length >= 3 || target.content.body)) return false;
    const kept = bullets.filter((text) => text !== earlier.text);
    if (kept.length === bullets.length) return false;
    next[earlier.slide] = { ...target, content: { ...target.content, bullets: kept.length ? kept : undefined } };
    removed.push({ slide: earlier.slide + 1, text: earlier.text, firstSeen: laterSlide + 1 });
    seen.splice(seen.indexOf(earlier), 1);
    return true;
  };
  slides.forEach((slide, slideIndex) => next.push(dedupeSlide(slide, slideIndex)));
  function dedupeSlide(slide: SlideDraft, slideIndex: number): SlideDraft | null {
    if (RESTATING.has(slide.layout)) return slide;
    const repeats = new Map<string, { ref: PointRef; firstSeen: number; earlier: PointRef }>();
    const refs = pointsOf(slide, slideIndex).filter((ref) => normalizeForCompare(ref.text).split(" ").length >= 4); // short labels legitimately recur
    const fresh: PointRef[] = [];
    for (const ref of refs) {
      const earlier = seen.find((entry) => samePoint(entry.text, ref.text, threshold));
      if (earlier) repeats.set(`${ref.list}:${ref.index}:${ref.sub ?? -1}`, { ref, firstSeen: earlier.slide + 1, earlier });
      else fresh.push(ref);
    }
    // A slide made mostly of points already shown says nothing new: "Benefits and drawbacks" was "Why it matters" and
    // "Challenges" again, line for line (water cycle, Newton, 2026-12-13). It is left out, not shown twice.
    // A slide whose lead (a definition, a statement) is new keeps it and loses only the repeated points.
    const freshBody = Boolean(slide.content.body) && !seen.some((entry) => samePoint(entry.text, slide.content.body!, threshold));
    if (!freshBody && refs.length >= 3 && repeats.size / refs.length >= 0.6) {
      for (const { ref, firstSeen } of repeats.values()) removed.push({ slide: slideIndex + 1, text: ref.text, firstSeen });
      return null;
    }
    // Only a slide that stays may take a point from an earlier one: else the point left both (2026-12-18).
    for (const [key, entry] of [...repeats]) {
      if ((entry.ref.list === "card" || entry.ref.list === "step") && removeEarlier(entry.earlier, slideIndex)) {
        repeats.delete(key);
        fresh.push(entry.ref);
      }
    }
    seen.push(...fresh);
    if (!repeats.size) return slide;
    const content = { ...slide.content };
    const record = (key: string) => {
      const entry = repeats.get(key);
      if (entry) removed.push({ slide: slideIndex + 1, text: entry.ref.text, firstSeen: entry.firstSeen });
    };
    if (content.bullets) {
      const keys = content.bullets.map((_, index) => `bullets:${index}:-1`);
      const kept = content.bullets.filter((_, index) => !repeats.has(keys[index]));
      if ((kept.length >= 2 || freshBody) && kept.length < content.bullets.length) {
        keys.forEach(record);
        if (kept.length) content.bullets = kept;
        else delete content.bullets;
      }
    }
    if (content.columns) {
      content.columns = content.columns.map((column, index) => {
        if (!column.points) return column;
        const keys = column.points.map((_, sub) => `column:${index}:${sub}`);
        const kept = column.points.filter((_, sub) => !repeats.has(keys[sub]));
        if (kept.length < 2 || kept.length === column.points.length) return column;
        keys.forEach(record);
        return { ...column, points: kept };
      });
    }
    // A repeated card or step goes too, while the slide keeps a grid (two cards) or a process (three steps). Before,
    // cards were left for the quality gate, which compares whole slides and so never saw one repeated card (2026-12-18).
    if (content.cards) {
      const keys = content.cards.map((_, index) => `card:${index}:-1`);
      const kept = content.cards.filter((_, index) => !repeats.has(keys[index]));
      if (kept.length >= 2 && kept.length < content.cards.length) {
        keys.forEach(record);
        content.cards = kept.map((card, index) => (/^\d{2}$/.test(card.icon ?? "") ? { ...card, icon: String(index + 1).padStart(2, "0") } : card));
      }
    }
    if (content.steps) {
      const keys = content.steps.map((_, index) => `step:${index}:-1`);
      const kept = content.steps.filter((_, index) => !repeats.has(keys[index]));
      if (kept.length >= 3 && kept.length < content.steps.length) {
        keys.forEach(record);
        content.steps = kept;
      }
    }
    return { ...slide, content };
  }
  return { slides: next.filter((slide): slide is SlideDraft => slide !== null), removed };
}

/* ── Contradictions ─────────────────────────────────────────────────────── */

export type Contradiction = { label: string; values: { slide: number; value: string }[] };

/** Same metric label, different numeric values, on different slides. Labels like "Baseline to set" are not numbers. */
export function findContradictions(slides: SlideDraft[]): Contradiction[] {
  const byLabel = new Map<string, { slide: number; value: string }[]>();
  slides.forEach((slide, index) => {
    for (const metric of slide.content.metrics ?? []) {
      if (!/\d/.test(metric.value)) continue;
      const label = normalizeForCompare(metric.label);
      if (!label) continue;
      byLabel.set(label, [...(byLabel.get(label) ?? []), { slide: index + 1, value: metric.value.trim() }]);
    }
  });
  const out: Contradiction[] = [];
  for (const [label, values] of byLabel) {
    const distinct = new Set(values.map((entry) => entry.value.replace(/\s+/g, "")));
    const slidesInvolved = new Set(values.map((entry) => entry.slide));
    if (distinct.size > 1 && slidesInvolved.size > 1) out.push({ label, values });
  }
  return out;
}
