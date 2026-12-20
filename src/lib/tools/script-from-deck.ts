/**
 * Slides from an uploaded deck (or pasted slide text) → presentation script, for the script writer tool.
 * The talk track is written by the same script engine the editor uses, from each slide's own text.
 */
import { buildPresentationScript, type PresentationScript, type ScriptSlide } from "@/lib/generate/script";
import type { AudienceStyle } from "@/lib/generate/understand";

export const SCRIPT_TOOL_LIMITS = { slides: 60, chars: 60_000 } as const;

const BULLET = /^\s*(?:[-*•▪◦–]|\d{1,2}[.)])\s+/;

/** Pasted text → one block per slide: blank lines, "---" rules or "Slide 3:" markers separate slides. */
export function splitPastedSlides(text: string): string[] {
  const normalised = text.replace(/\r/g, "").slice(0, SCRIPT_TOOL_LIMITS.chars);
  const marked = normalised.replace(/^\s*(?:slide\s*\d+\s*[:.)-]|-{3,}|={3,})\s*/gim, "\n\n");
  return marked
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .slice(0, SCRIPT_TOOL_LIMITS.slides);
}

/** One slide's text (first line = title, the rest = points) → a script slide. */
export function slideFromText(text: string, index: number, total: number): ScriptSlide | null {
  const lines = text
    .split("\n")
    .map((line) => line.replace(/^\s*slide\s*\d+\s*[:.)-]\s*/i, "").trim())
    .filter(Boolean);
  if (!lines.length) return null;
  const title = lines[0].replace(BULLET, "").slice(0, 160);
  const points = lines.slice(1).map((line) => line.replace(BULLET, "").trim()).filter((line) => line.length > 1).slice(0, 8);
  const isLast = index === total - 1;
  if (index === 0 && points.length <= 2) return { layout: "title", title, content: { title, subtitle: points.join(" · ") || undefined } };
  if (isLast && /\b(questions?|q\s*&\s*a|thank(s| you))\b/i.test(title)) {
    // Only real questions become discussion prompts; other closing lines are dropped.
    return { layout: "qa", title, content: { title, bullets: points.filter((point) => /\?$/.test(point)) } };
  }
  const long = points.length === 1 && points[0].split(/\s+/).length > 25;
  return { layout: "bullets", title, content: long ? { title, body: points[0] } : { title, bullets: points } };
}

export function scriptFromSections(input: { title: string; sections: string[]; style: AudienceStyle; audience?: string }): PresentationScript | null {
  const blocks = input.sections.map((section) => section.trim()).filter(Boolean).slice(0, SCRIPT_TOOL_LIMITS.slides);
  const slides = blocks.map((block, index) => slideFromText(block, index, blocks.length)).filter((slide): slide is ScriptSlide => Boolean(slide));
  if (!slides.length) return null;
  const title = input.title.trim() || slides[0].title;
  return buildPresentationScript({ title: title.slice(0, 160), slides, style: input.style, audience: input.audience });
}
