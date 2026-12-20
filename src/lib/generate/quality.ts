import { isMeaningfulToken, normalizeForCompare, similarity, wordCount } from "@/lib/text";
import { findContradictions } from "@/lib/generate/consistency";
import type { GenerationSettings, SlideDraft } from "@/lib/types";

/**
 * Stage 5: content quality gate.
 * Distinct from the layout reviewer: this checks whether the *writing* earns its place —
 * relevance, repetition, unsupported claims, density, one-idea-per-slide, conclusion logic.
 * It can regenerate/repair individual slides; it never rewrites the whole deck silently.
 */

export type ContentIssue = {
  code:
    | "off-topic"
    | "repetition"
    | "unsupported-claim"
    | "missing-citation"
    | "text-density"
    | "one-idea"
    | "weak-conclusion"
    | "missing-example"
    | "empty-slide"
    | "contradiction"
    | "untraced-number";
  severity: "critical" | "major" | "minor";
  slideIndex: number;
  title: string;
  message: string;
  fix: string;
};

export type ContentAudit = {
  checkedAt: string;
  score: number;
  issues: ContentIssue[];
  perSlide: { slideIndex: number; title: string; status: "pass" | "review" | "fail"; reasons: string[] }[];
  summary: { critical: number; major: number; minor: number; slides: number };
};

function slideText(slide: SlideDraft): string {
  const content = slide.content ?? ({} as SlideDraft["content"]);
  return [
    slide.title,
    content.subtitle,
    content.body,
    ...(content.bullets ?? []),
    ...(content.cards ?? []).flatMap((card) => [card.title, card.body]),
    ...(content.columns ?? []).flatMap((column) => [column.title, column.body ?? "", ...(column.points ?? [])]),
    ...(content.steps ?? []).flatMap((step) => [step.title, step.detail ?? ""]),
    ...(content.findings ?? []).flatMap((finding) => [finding.finding, finding.evidence ?? ""]),
    ...(content.table?.rows ?? []).flat(),
    content.quote?.text ?? "",
    // These carry a slide's words too: without them a source list or a timeline read as "only 1 word".
    ...(content.references ?? []).map((reference) => reference.label),
    ...(content.timeline ?? []).flatMap((item) => [item.title, item.detail ?? ""]),
    ...(content.metrics ?? []).flatMap((metric) => [metric.label, metric.value, metric.note ?? ""]),
  ]
    .filter(Boolean)
    .join(" ");
}

/** Numbers as written ("10,000", "17.9", "2026"), compared without thousands separators or trailing ".0". */
const numbersIn = (text: string) => (text.match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, "").replace(/\.0+$/, ""));
/** Slides that carry no claims of their own: the cover's date, the source list, the closing questions. */
const NO_CLAIMS = new Set(["title", "references", "qa", "agenda", "section"]);

/**
 * Figures that appear in no source text: the "numbers" check of slides_maker's source_check (MIT), simplified to what
 * SlideForge has (the researched and uploaded text). A number found nowhere in the sources was mistyped, worked out or
 * invented on the way to the slide; only the person can say which, so it is flagged and never changed. As there, bare
 * counts 0–10 and footnotes (source lines) are not claims. Without sources there is nothing to trace against.
 */
export function untracedNumbers(slide: SlideDraft, known: Set<string>): string[] {
  if (NO_CLAIMS.has(slide.layout)) return [];
  const found = numbersIn(slideText(slide)).filter((n) => !(Number(n) <= 10 && !n.includes(".")));
  return [...new Set(found)].filter((n) => !known.has(n));
}

export function auditContent(input: {
  slides: SlideDraft[];
  topic: string;
  settings: GenerationSettings;
  sourceCount: number;
  hasNumericEvidence: boolean;
  /** All source text (research and uploads); when given, every figure on a slide must be found in it. */
  sourceText?: string;
}): ContentAudit {
  const issues: ContentIssue[] = [];
  const known = input.sourceText ? new Set(numbersIn(`${input.sourceText}\n${input.topic}`)) : null;
  const topicTerms = normalizeForCompare(input.topic).split(" ").filter((term) => isMeaningfulToken(term, 3));
  const push = (issue: ContentIssue) => issues.push(issue);

  const seen: { index: number; signature: string }[] = [];

  input.slides.forEach((slide, index) => {
    const text = slideText(slide);
    const words = wordCount(text);
    const title = slide.title || `Slide ${index + 1}`;
    const base = { slideIndex: index + 1, title };

    if (!slide.title.trim() && words < 8) {
      push({ ...base, code: "empty-slide", severity: "critical", message: "Slide has neither a title nor substantive content.", fix: "Write the single point this slide makes, or remove it." });
      return;
    }
    // A sources list is as long as the sources: one uploaded file is a complete References slide.
    if (index > 1 && words < 10 && !["section", "qa", "references"].includes(slide.layout)) {
      push({ ...base, code: "empty-slide", severity: "major", message: `Slide carries only ${words} words — it will read as a placeholder.`, fix: "Add one evidence-backed point or merge it into the previous slide." });
    }
    if (words > 165) {
      push({ ...base, code: "text-density", severity: "major", message: `${words} words is beyond what an audience can read and listen to at once.`, fix: "Split the slide, or keep four points on it." });
    }
    const topicHits = topicTerms.filter((term) => normalizeForCompare(text).includes(term)).length;
    if (index > 0 && topicTerms.length >= 2 && topicHits === 0 && ["bullets", "cards", "two-column", "problem-solution", "case-study"].includes(slide.layout)) {
      push({ ...base, code: "off-topic", severity: "minor", message: "Slide never mentions the deck subject, so it may read as generic filler.", fix: "Name the subject explicitly in the title or first sentence." });
    }

    const percentageClaims = text.match(/\b\d+(?:[.,]\d+)?\s?%/g) ?? [];
    const claimsAreSourced = (slide.sources?.length ?? 0) > 0 || /source|illustrative|framework|placeholder|baseline to set/i.test(text);
    if (percentageClaims.length && !claimsAreSourced) {
      push({
        ...base,
        code: "missing-citation",
        severity: "major",
        message: `${percentageClaims.length} percentage claim(s) with no attached source.`,
        fix: "Attach the document reference or label the figure as a framework target.",
      });
    }
    const untraced = known ? untracedNumbers(slide, known) : [];
    if (untraced.length) {
      push({
        ...base,
        code: "untraced-number",
        severity: "major",
        message: `${untraced.length} figure(s) appear in no source: ${untraced.slice(0, 4).join(", ")}.`,
        fix: "Check each figure against its source and correct it, or remove it.",
      });
    }
    const numericClaim = /\b\d{2,}\b/.test(text);
    if (input.settings.includeReferences && numericClaim && (slide.sources?.length ?? 0) === 0 && input.sourceCount > 0 && slide.layout !== "kpi") {
      push({ ...base, code: "unsupported-claim", severity: "minor", message: "Figure appears without a source reference on a source-grounded deck.", fix: "Attach the passage this figure came from." });
    }

    if (slide.layout === "bullets" && (slide.content.bullets?.length ?? 0) > 0 && wordCount(slide.content.body ?? "") > 60) {
      push({ ...base, code: "one-idea", severity: "minor", message: "Thesis paragraph competes with the bullet list for the same idea.", fix: "Keep the thesis to two sentences and let the bullets carry the detail." });
    }

    if (input.settings.includeExamples && ["cards", "two-column", "case-study"].includes(slide.layout) && !/example|case|for instance|in practice|pilot|scenario/i.test(text)) {
      push({ ...base, code: "missing-example", severity: "minor", message: "Examples are enabled but this slide stays abstract.", fix: "Add one concrete example or a worked scenario." });
    }

    if (index > 0) {
      const signature = normalizeForCompare(text);
      const duplicate = seen.find((entry) => similarity(entry.signature, signature) > 0.88);
      if (duplicate) {
        push({ ...base, code: "repetition", severity: "major", message: `Repeats slide ${duplicate.index + 1} almost word for word.`, fix: "Give this slide a different job, or merge it." });
      } else {
        seen.push({ index, signature });
      }
    }
  });

  // Contradictions: the same metric shown with different values on different slides. Flagged, never auto-resolved —
  // only the presenter knows which value is right.
  for (const contradiction of findContradictions(input.slides)) {
    const listing = contradiction.values.map((entry) => `${entry.value} (slide ${entry.slide})`).join(" vs ");
    for (const entry of contradiction.values.slice(1)) {
      push({
        slideIndex: entry.slide,
        title: input.slides[entry.slide - 1]?.title ?? `Slide ${entry.slide}`,
        code: "contradiction",
        severity: "major",
        message: `“${contradiction.label}” has different values across the deck: ${listing}.`,
        fix: "Use one value everywhere, or explain why they differ (date, scope, source).",
      });
    }
  }

  const closing = input.slides[input.slides.length - 1];
  const conclusion = input.slides.find((slide) => slide.layout === "conclusion");
  if (conclusion) {
    const text = slideText(conclusion);
    if (wordCount(text) < 20) {
      push({ slideIndex: input.slides.indexOf(conclusion) + 1, title: conclusion.title, code: "weak-conclusion", severity: "major", message: "Conclusion is too thin to close the argument.", fix: "State the decision requested, the owner and the next step." });
    }
    if (!/(next step|decide|decision|owner|review)/i.test(text)) {
      push({ slideIndex: input.slides.indexOf(conclusion) + 1, title: conclusion.title, code: "weak-conclusion", severity: "minor", message: "Conclusion does not ask for a decision or name a next step.", fix: "Add the action you want the audience to take." });
    }
  } else if (!closing) {
    push({ slideIndex: 0, title: "Deck", code: "weak-conclusion", severity: "critical", message: "Deck has no closing slide.", fix: "Add a conclusion slide." });
  }

  const perSlide = input.slides.map((slide, index) => {
    const slideIssues = issues.filter((issue) => issue.slideIndex === index + 1);
    const critical = slideIssues.some((issue) => issue.severity === "critical");
    const major = slideIssues.some((issue) => issue.severity === "major");
    return {
      slideIndex: index + 1,
      title: slide.title || `Slide ${index + 1}`,
      status: critical ? ("fail" as const) : major || slideIssues.length > 2 ? ("review" as const) : ("pass" as const),
      reasons: slideIssues.map((issue) => issue.code),
    };
  });

  const penalty = issues.reduce((sum, issue) => sum + (issue.severity === "critical" ? 16 : issue.severity === "major" ? 7 : 2), 0);
  return {
    checkedAt: new Date().toISOString(),
    score: Math.max(0, Math.min(100, 100 - penalty)),
    issues,
    perSlide,
    summary: {
      critical: issues.filter((issue) => issue.severity === "critical").length,
      major: issues.filter((issue) => issue.severity === "major").length,
      minor: issues.filter((issue) => issue.severity === "minor").length,
      slides: input.slides.length,
    },
  };
}

/** Targeted repair: only slides that failed are changed. */
export function repairContent(
  slide: SlideDraft,
  issues: ContentIssue[],
  settings: GenerationSettings,
): { slide: SlideDraft; changed: boolean } {
  let changed = false;
  const content = { ...slide.content };
  const codes = new Set(issues.map((issue) => issue.code));

  // A real credit only; never an instruction to the presenter on the slide. Unsourced figures stay flagged for the editor.
  if (codes.has("missing-citation") && slide.sources?.length && !content.footnote) {
    content.footnote = `Source: ${slide.sources[0].label}`;
    changed = true;
  }
  if (codes.has("text-density")) {
    if (content.bullets && content.bullets.length > 4) {
      content.bullets = content.bullets.slice(0, 4);
      changed = true;
    }
    if ((content.body?.length ?? 0) > 240) {
      content.body = `${content.body!.slice(0, 220).trim()}…`;
      changed = true;
    }
  }
  if (codes.has("one-idea") && (content.body?.length ?? 0) > 260) {
    content.body = `${content.body!.slice(0, 200).trim()}…`;
    changed = true;
  }
  // Off-topic slides, contradictions and thin conclusions stay flagged for the person (quality panel): writing
  // "⚠ Check: …", "connects back to the core question" or "Owner: to be named" on the slide is meta text, not content.
  return { slide: { ...slide, content }, changed };
}
