/**
 * Pure (database-free) apply-preview report. Kept separate from template-apply.ts so the diagnostics and the lab can import it
 * without a DATABASE_URL.
 */
import { LAYOUT_MAP } from "@/lib/layouts";
import { recordSlideGeometry, type BuildSlide } from "@/lib/pptx/build";
import { auditGeometry } from "@/lib/render/analyze";
import { checkSpecContrast, fontWarnings, ignoredVariantKeys, applyLayoutVariant, type ContrastIssue, type TemplateSpecV1 } from "@/lib/template-spec";
import { reviewDeck } from "@/lib/validation/review";
import type { LayoutId, ThemeTokens } from "@/lib/types";

export type DeckSlide = { id: string; layout: string; title: string; eyebrow?: string | null; content: BuildSlide["content"]; notes?: string | null };

export type ApplyReport = {
  template: { id: string; name: string; version: number };
  slideCount: number;
  review: { before: number; after: number; introduced: { slideIndex?: number; code: string; severity: string; message: string }[]; resolved: number };
  geometry: { before: IssueCounts; after: IssueCounts; introduced: { slide: number; title: string; code: string; message: string }[] };
  contrast: ContrastIssue[];
  fonts: string[];
  /** Variant options the renderers ignore for that layout; the base behaviour is used instead. */
  ignoredVariants: { layout: string; options: string[] }[];
  /** Layouts used by this deck that have a variant defined (so the reader knows where the template changes things). */
  variantLayoutsInDeck: string[];
  blocking: boolean;
  summary: string;
};

type IssueCounts = { overflow: number; belowLegible: number; outsideSafeArea: number; critical: number; total: number };

function toBuild(slide: DeckSlide): BuildSlide {
  return {
    id: slide.id,
    layout: (LAYOUT_MAP[slide.layout as LayoutId] ? slide.layout : "bullets") as LayoutId,
    title: slide.title,
    eyebrow: slide.eyebrow ?? undefined,
    content: slide.content,
  };
}

function geometryIssues(slidesIn: DeckSlide[], theme: ThemeTokens, deckTitle: string) {
  const counts: IssueCounts = { overflow: 0, belowLegible: 0, outsideSafeArea: 0, critical: 0, total: 0 };
  const issues: { slide: number; title: string; code: string; message: string }[] = [];
  slidesIn.forEach((slide, index) => {
    const geometry = recordSlideGeometry(toBuild(slide), theme, index + 1, slidesIn.length, deckTitle);
    // Audit against the tokens that slide is actually rendered with (variant-resolved).
    for (const issue of auditGeometry(geometry, applyLayoutVariant(theme, String(slide.layout)))) {
      counts.total += 1;
      if (issue.code === "text-overflow") counts.overflow += 1;
      if (issue.code === "below-legible-size") counts.belowLegible += 1;
      if (issue.code === "outside-safe-area") counts.outsideSafeArea += 1;
      if (issue.severity === "critical") counts.critical += 1;
      issues.push({ slide: index + 1, title: slide.title, code: issue.code, message: issue.message });
    }
  });
  return { counts, issues };
}

/** Deterministic review, evaluated per slide so each slide is judged with its layout's resolved tokens. */
function reviewWithVariants(slidesIn: DeckSlide[], theme: ThemeTokens) {
  return slidesIn.flatMap((slide, index) =>
    reviewDeck([{ id: slide.id, layout: slide.layout, title: slide.title, content: slide.content, notes: slide.notes ?? "" } as never], applyLayoutVariant(theme, String(slide.layout))).map((issue) => ({ ...issue, slideIndex: index + 1 })),
  );
}

/** Pure and synchronous so it can be unit-tested without a database. */
export function buildApplyReport(input: { slides: DeckSlide[]; deckTitle: string; before: ThemeTokens; after: ThemeTokens; spec: TemplateSpecV1; template: { id: string; name: string; version: number } }): ApplyReport {
  const { slides: deck, before, after, spec } = input;
  const reviewBefore = reviewWithVariants(deck, before);
  const reviewAfter = reviewWithVariants(deck, after);
  const known = new Set(reviewBefore.map((issue) => `${issue.slideIndex}:${issue.code}`));
  const introduced = reviewAfter.filter((issue) => !known.has(`${issue.slideIndex}:${issue.code}`)).map((issue) => ({ slideIndex: issue.slideIndex, code: issue.code, severity: issue.severity, message: issue.message }));
  const afterKeys = new Set(reviewAfter.map((issue) => `${issue.slideIndex}:${issue.code}`));
  const resolved = reviewBefore.filter((issue) => !afterKeys.has(`${issue.slideIndex}:${issue.code}`)).length;

  const geoBefore = geometryIssues(deck, before, input.deckTitle);
  const geoAfter = geometryIssues(deck, after, input.deckTitle);
  const seen = new Set(geoBefore.issues.map((issue) => `${issue.slide}:${issue.code}`));
  const geoIntroduced = geoAfter.issues.filter((issue) => !seen.has(`${issue.slide}:${issue.code}`));

  const contrast = checkSpecContrast(spec);
  const ignoredVariants = Object.entries(spec.layoutVariants)
    .map(([layout, variant]) => ({ layout, options: ignoredVariantKeys(layout as LayoutId, variant ?? {}) }))
    .filter((entry) => entry.options.length > 0);
  const usedLayouts = new Set(deck.map((slide) => slide.layout));
  const variantLayoutsInDeck = Object.keys(spec.layoutVariants).filter((layout) => usedLayouts.has(layout));

  const blocking = contrast.some((issue) => issue.severity === "block");
  const criticalIntroduced = geoAfter.counts.critical - geoBefore.counts.critical;
  const summary = blocking
    ? "This template fails the minimum text-contrast rule and cannot be applied until it is fixed."
    : `${introduced.length + geoIntroduced.length} new issue(s), ${resolved} resolved. ${criticalIntroduced > 0 ? `${criticalIntroduced} more critical layout problem(s) than today — review before applying.` : "No new critical layout problems."} No slide content is changed.`;

  return {
    template: input.template,
    slideCount: deck.length,
    review: { before: reviewBefore.length, after: reviewAfter.length, introduced, resolved },
    geometry: { before: geoBefore.counts, after: geoAfter.counts, introduced: geoIntroduced.slice(0, 30) },
    contrast,
    fonts: fontWarnings(spec),
    ignoredVariants,
    variantLayoutsInDeck,
    blocking,
    summary,
  };
}
