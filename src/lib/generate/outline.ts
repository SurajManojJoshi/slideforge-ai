import type { DeckBlueprint } from "@/lib/generate/blueprint";
import { LAYOUT_MAP, resolveLayoutId } from "@/lib/layouts";
import { sharesKeyword } from "@/lib/generate/evidence";
import type { LayoutId, OutlineItem, SlideDraft } from "@/lib/types";

/**
 * The outline is the contract between the Content engine and the Design engine.
 * It is produced deterministically, can be edited/approved by a human, and is then
 * applied to the fixed slide structure before any expensive copywriting happens.
 */
export function buildOutline(blueprint: DeckBlueprint): OutlineItem[] {
  return blueprint.slides.map((slide, index) => ({
    key: slide.key ?? `slide-${index}`,
    layout: slide.layout,
    title: slide.title,
    purpose: slide.purpose ?? LAYOUT_MAP[slide.layout]?.purpose ?? "Support the narrative",
  }));
}

export function normalizeOutline(input: unknown): OutlineItem[] | null {
  if (!Array.isArray(input)) return null;
  const items: OutlineItem[] = [];
  for (const [index, raw] of input.entries()) {
    if (!raw || typeof raw !== "object") continue;
    const candidate = raw as Record<string, unknown>;
    const title = typeof candidate.title === "string" ? candidate.title.trim().slice(0, 140) : "";
    if (!title) continue;
    const layout = resolveLayoutId(candidate.layout);
    items.push({
      key: typeof candidate.key === "string" && candidate.key.trim() ? candidate.key.trim().slice(0, 60) : `custom-${index}`,
      layout,
      title,
      purpose: typeof candidate.purpose === "string" && candidate.purpose.trim() ? candidate.purpose.trim().slice(0, 180) : LAYOUT_MAP[layout].purpose,
    });
  }
  if (items.length < 2) return null;
  return items.slice(0, 24);
}

const ROLE_TITLE = /^(conclusions?|summary|in summary|recap|wrap[- ]?up|key (takeaways|points|lessons)|takeaways|final thoughts|next steps|overview|introduction|agenda)[.!?]?$/i;

function synthesizeSlide(item: OutlineItem, deckTitle: string): SlideDraft {
  return {
    key: item.key,
    layout: item.layout,
    title: item.title,
    purpose: item.purpose,
    named: true,
    // Only what the user wrote. The purpose is a note to the writer ("Land three sharp points with context"), never slide
    // text: as the body it was printed on four slides of a deck (2026-12-11). The writer fills the layout's fields.
    content: { title: item.title },
    sources: [],
  };
}

export function applyApprovedOutline(
  blueprint: DeckBlueprint,
  approved: OutlineItem[],
): { slides: SlideDraft[]; renamed: number; dropped: number; added: number } {
  const byKey = new Map(blueprint.slides.map((slide, index) => [slide.key ?? `slide-${index}`, slide]));
  const slides: SlideDraft[] = [];
  let renamed = 0;
  let added = 0;

  for (const item of approved) {
    const source = byKey.get(item.key);
    if (!source) {
      added += 1;
      slides.push(synthesizeSlide(item, blueprint.title));
      continue;
    }
    const titleChanged = source.title !== item.title;
    if (titleChanged) renamed += 1;
    // Retitled to another subject ("Planning and decision-making" → "AI in healthcare"): the old statement and points
    // were about the old title and stayed on the slide (an agent's definition on a healthcare slide, 2026-12-11). The
    // dated, stepped or carded items stay for the writer to rewrite under the new title.
    // A role name ("Key takeaways" → "Conclusion") is the same slide, not a new subject: its points stay.
    const unrelated = titleChanged && !sharesKeyword(source.title, item.title) && !ROLE_TITLE.test(item.title.trim());
    const { body: _body, bullets: _bullets, ...kept } = source.content;
    slides.push({
      ...source,
      key: item.key,
      title: item.title,
      purpose: item.purpose || source.purpose,
      ...(titleChanged ? { named: true } : {}),
      content: { ...(unrelated ? kept : source.content), title: item.title },
    });
  }

  const keptKeys = new Set(approved.map((item) => item.key));
  const dropped = blueprint.slides.filter((slide, index) => !keptKeys.has(slide.key ?? `slide-${index}`)).length;

  return { slides, renamed, dropped, added };
}
