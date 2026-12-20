import type { LayoutId, PresentationValidation, SlideDraft, ThemeTokens, ValidationIssue } from "@/lib/types";
import { contrastRatio } from "@/lib/themes";
import { estimateTextHeight, normalizeForCompare, similarity, truncate, wordCount } from "@/lib/text";
import { describeLayoutGap } from "@/lib/layout-intelligence";

export type ReviewableSlide = {
  id?: string;
  layout: LayoutId | string;
  title: string;
  content: SlideDraft["content"];
  sources?: { label: string; kind: string; locator?: string }[];
};

const SLIDE_W = 960;
const SLIDE_H = 540;

function collectText(slide: ReviewableSlide): string {
  const content = slide.content;
  return [
    slide.title,
    content.subtitle,
    content.body,
    content.footnote,
    ...(content.bullets ?? []),
    ...(content.cards ?? []).flatMap((card) => [card.title, card.body]),
    ...(content.columns ?? []).flatMap((column) => [column.title, column.body ?? "", ...(column.points ?? [])]),
    ...(content.findings ?? []).flatMap((finding) => [finding.finding, finding.evidence ?? ""]),
    ...(content.steps ?? []).flatMap((step) => [step.title, step.detail ?? ""]),
    ...(content.timeline ?? []).flatMap((item) => [item.title, item.detail ?? ""]),
    ...(content.table?.rows ?? []).flat(),
    // A chart's categories and source caption are its words: a sourced donut was reported as a 2-word slide.
    ...(content.chart?.data ?? []).map((point) => point.label),
    content.chart?.caption ?? "",
    ...(content.references ?? []).map((reference) => reference.label),
    content.quote?.text ?? "",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * `checkLayoutContent` (opt-in, off by default so existing fixtures and diagnostics are unaffected) reports slides
 * whose layout renders content the slide does not have — they export as a title over an empty body.
 */
export function reviewDeck(
  slides: ReviewableSlide[],
  theme: ThemeTokens,
  options?: { checkLayoutContent?: boolean },
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const margin = theme.spacing.margin;
  const contentWidth = (SLIDE_W - margin * 2) / 72;
  const bodyPt = theme.type.body;
  const titleLines = Math.max(1, Math.round(estimateTextHeight("x", { widthInches: contentWidth, fontSizePt: theme.type.title }) / bodyPt));
  void titleLines;

  const inkContrast = contrastRatio(theme.colors.ink, theme.colors.bg);
  if (inkContrast < 4.5) {
    issues.push({
      code: "contrast-body",
      severity: "critical",
      message: `Body text contrast is ${inkContrast.toFixed(2)}:1 against the background (WCAG AA needs 4.5:1).`,
      fix: "Darken the ink token or lighten the background in theme customisation.",
    });
  }
  const accentContrast = contrastRatio(theme.colors.accent, theme.colors.bg);
  if (accentContrast < 3) {
    issues.push({
      code: "contrast-accent",
      severity: "minor",
      message: `Accent contrast is ${accentContrast.toFixed(2)}:1 on the background (3:1 recommended for graphic elements).`,
      fix: "Pick a stronger accent for small accent text and rules.",
    });
  }

  slides.forEach((slide, index) => {
    const slideIndex = index + 1;
    const base = { slideId: slide.id, slideIndex };
    const content = slide.content ?? { title: slide.title };
    const words = wordCount(collectText(slide));

    if (!slide.title?.trim() && !content.title?.trim()) {
      issues.push({ ...base, code: "blank-slide", severity: "critical", message: `Slide ${slideIndex} has no title and no content.`, fix: "Add a title and content, or delete the slide." });
      return;
    }

    if (options?.checkLayoutContent) {
      const gap = describeLayoutGap(slide.layout as LayoutId, content);
      if (gap) {
        issues.push({
          ...base,
          code: "layout-content-mismatch",
          severity: "major",
          message: `Slide ${slideIndex}: ${gap} As it stands the slide exports as a title over an empty body.`,
          fix: "Add that content, or switch to a layout that fits what the slide says (the Design tab suggests some).",
        });
      }
    }

    const titleText = slide.title || content.title || "";
    if (titleText.length > 88) {
      issues.push({
        ...base,
        code: "title-overflow",
        severity: "major",
        message: `Slide ${slideIndex} title is ${titleText.length} characters; it will wrap past the heading band.`,
        fix: "Shorten the title to a single idea under ~80 characters.",
      });
    }

    if (words < 6) {
      issues.push({ ...base, code: "sparse-slide", severity: "minor", message: `Slide ${slideIndex} carries only ${words} words and may look accidental.`, fix: "Add a specific supporting point, or merge with a neighbouring slide." });
    }
    if (words > 150) {
      issues.push({ ...base, code: "text-density", severity: "major", message: `Slide ${slideIndex} carries ${words} words — above the 150-word readability budget.`, fix: "Split the slide, or keep only the strongest points." });
    }

    const bullets = content.bullets ?? [];
    if (bullets.length > 4) {
      issues.push({ ...base, code: "too-many-bullets", severity: "major", message: `Slide ${slideIndex} has ${bullets.length} bullets (max 4).`, fix: "Keep the four strongest points." });
    }
    const longestBullet = Math.max(0, ...bullets.map((bullet) => wordCount(bullet)));
    if (longestBullet > 26) {
      issues.push({ ...base, code: "bullet-length", severity: "minor", message: `Slide ${slideIndex} has a ${longestBullet}-word bullet that will clip or shrink.`, fix: "Trim bullets to 26 words or fewer." });
    }

    if ((content.columns ?? []).length > 3) {
      issues.push({ ...base, code: "column-overflow", severity: "major", message: `Slide ${slideIndex} has ${content.columns?.length} columns; only three fit the grid.`, fix: "Reduce to two or three columns." });
    }
    if ((content.cards ?? []).length > 4) {
      issues.push({ ...base, code: "card-overflow", severity: "major", message: `Slide ${slideIndex} has ${content.cards?.length} cards; the grid holds four.`, fix: "Reduce to four cards maximum." });
    }
    const longestCard = Math.max(0, ...(content.cards ?? []).map((card) => wordCount(card.body)));
    if (longestCard > 32) {
      issues.push({ ...base, code: "card-density", severity: "minor", message: `Slide ${slideIndex} has a ${longestCard}-word card body.`, fix: "Trim card copy to about 25 words." });
    }
    if ((content.timeline ?? []).length > 5) {
      issues.push({ ...base, code: "timeline-overflow", severity: "major", message: `Slide ${slideIndex} has ${content.timeline?.length} timeline phases; the band fits five.`, fix: "Merge phases to five or fewer." });
    }
    if ((content.steps ?? []).length > 5) {
      issues.push({ ...base, code: "process-overflow", severity: "major", message: `Slide ${slideIndex} has ${content.steps?.length} process steps; the flow fits five.`, fix: "Group steps into five stages." });
    }
    if ((content.tiers ?? []).length > 4) {
      issues.push({ ...base, code: "architecture-overflow", severity: "major", message: `Slide ${slideIndex} has ${content.tiers?.length} architecture tiers.`, fix: "Collapse to four layers." });
    }
    if ((content.findings ?? []).length > 4) {
      issues.push({ ...base, code: "findings-overflow", severity: "major", message: `Slide ${slideIndex} has ${content.findings?.length} findings (max 4).`, fix: "Keep the four highest-confidence findings." });
    }

    const table = content.table;
    if (table) {
      if (table.rows.length > 6) {
        issues.push({ ...base, code: "table-rows", severity: "major", message: `Slide ${slideIndex} table has ${table.rows.length} rows; legibility drops past six.`, fix: "Trim rows or split the table across slides." });
      }
      if (table.headers.length > 4) {
        issues.push({ ...base, code: "table-columns", severity: "major", message: `Slide ${slideIndex} table has ${table.headers.length} columns (max 4).`, fix: "Keep the four columns that carry the argument." });
      }
      table.rows.forEach((row, rowIndex) => {
        if (row.length !== table.headers.length) {
          issues.push({ ...base, code: "table-shape", severity: "critical", message: `Slide ${slideIndex} table row ${rowIndex + 1} has ${row.length} cells for ${table.headers.length} headers.`, fix: "Align every row with the header count." });
        }
        row.forEach((cell) => {
          if (wordCount(cell) > 12) {
            issues.push({ ...base, code: "table-cell-density", severity: "minor", message: `Slide ${slideIndex} has a dense table cell (${wordCount(cell)} words).`, fix: "Shorten cells to short phrases." });
          }
        });
      });
    }

    const chart = content.chart;
    if (chart) {
      if (!chart.data?.length) {
        issues.push({ ...base, code: "chart-empty", severity: "critical", message: `Slide ${slideIndex} has a chart with no data.`, fix: "Attach a data series or switch to a qualitative layout." });
      }
      if (chart.data?.some((point) => !Number.isFinite(point.value))) {
        issues.push({ ...base, code: "chart-invalid", severity: "critical", message: `Slide ${slideIndex} chart contains non-numeric values.`, fix: "Use numeric values only; never pass formatted strings." });
      }
      if ((chart.data?.length ?? 0) > 10) {
        issues.push({ ...base, code: "chart-density", severity: "major", message: `Slide ${slideIndex} chart has ${chart.data?.length} points; labels will collide.`, fix: "Aggregate or show the ten most meaningful points." });
      }
      if (!chart.caption?.trim()) {
        issues.push({ ...base, code: "chart-caption", severity: "minor", message: `Slide ${slideIndex} chart has no source caption.`, fix: "State where the values came from." });
      }
    }

    const references = content.references ?? [];
    if (references.length > 7) {
      issues.push({ ...base, code: "references-overflow", severity: "major", message: `Slide ${slideIndex} lists ${references.length} references; the column fits seven.`, fix: "Split references or keep the seven cited on slides." });
    }
    const text = collectText(slide);
    const numericClaims = text.match(/\b\d+(?:\.\d+)?\s?%/g) ?? [];
    if (numericClaims.length > 0 && (slide.sources?.length ?? 0) === 0 && !/source|illustrative|framework|placeholder/i.test(text)) {
      issues.push({ ...base, code: "unsourced-statistic", severity: "major", message: `Slide ${slideIndex} contains ${numericClaims.length} percentage claim(s) with no source attached.`, fix: "Attach the source reference or mark the figure as illustrative." });
    }

  });

  const seen: { title: string; signature: string; index: number }[] = [];
  slides.forEach((slide, index) => {
    const title = normalizeForCompare(slide.title ?? "");
    if (!title) return;
    // Titles may legitimately share the deck subject, so duplication is judged on the
    // supporting content, not on the title words alone.
    const signature = normalizeForCompare(
      collectText({ ...slide, title: "", content: { ...slide.content, title: "" } }),
    );
    const duplicate = seen.find(
      (entry) => entry.title === title || (entry.signature.length > 40 && signature.length > 40 && similarity(entry.signature, signature) > 0.9),
    );
    if (duplicate) {
      issues.push({
        slideId: slide.id,
        slideIndex: index + 1,
        code: "duplicate-slide",
        severity: "major",
        message: `Slide ${index + 1} repeats the narrative position of slide ${duplicate.index + 1} (“${truncate(slide.title, 40)}”).`,
        fix: "Merge the slides or give this one a distinct job.",
      });
    } else {
      seen.push({ title, signature, index });
    }
  });

  return issues;
}

export function scoreIssues(issues: ValidationIssue[]): number {
  const penalty = issues.reduce((total, issue) => {
    if (issue.resolved) return total;
    if (issue.severity === "critical") return total + 18;
    if (issue.severity === "major") return total + 7;
    return total + 2;
  }, 0);
  return Math.max(0, Math.min(100, 100 - penalty));
}

/** Deterministic repair: tightens the specific slide that failed, never its neighbours. */
export function repairSlide(slide: ReviewableSlide): { slide: ReviewableSlide; changed: boolean } {
  const next: ReviewableSlide = {
    ...slide,
    title: truncate(slide.title ?? "", 84),
    content: { ...slide.content },
  };
  let changed = (slide.title ?? "") !== next.title;
  const content = next.content;

  const capList = <T>(items: T[] | undefined, max: number): T[] | undefined => {
    if (!items || items.length <= max) return items;
    changed = true;
    return items.slice(0, max);
  };

  if (content.bullets) {
    const trimmed = capList(content.bullets, 4)?.map((bullet) => (wordCount(bullet) > 26 ? truncate(bullet, 150) : bullet));
    if (JSON.stringify(trimmed) !== JSON.stringify(content.bullets)) changed = true;
    content.bullets = trimmed;
  }
  if (content.body && wordCount(content.body) > 46) {
    content.body = truncate(content.body, 260);
    changed = true;
  }
  if (content.columns) {
    content.columns = capList(content.columns, 3)?.map((column) => ({
      ...column,
      points: capList(column.points, 4)?.map((point) => truncate(point, 120)),
    }));
  }
  if (content.cards) {
    content.cards = capList(content.cards, 4)?.map((card) => ({
      ...card,
      body: wordCount(card.body) > 32 ? truncate(card.body, 160) : card.body,
    }));
  }
  content.timeline = capList(content.timeline, 5);
  content.steps = capList(content.steps, 5);
  content.tiers = capList(content.tiers, 4);
  content.findings = capList(content.findings, 4)?.map((finding) => ({
    ...finding,
    finding: truncate(finding.finding, 165),
  }));
  content.references = capList(content.references, 7);
  if (content.table) {
    const headers = content.table.headers.slice(0, 4);
    const rows = content.table.rows.slice(0, 6).map((row) => {
      const normalized = [...row];
      while (normalized.length < headers.length) normalized.push("—");
      return normalized.slice(0, headers.length).map((cell) => truncate(cell, 48));
    });
    if (headers.length !== content.table.headers.length || rows.length !== content.table.rows.length) changed = true;
    content.table = { ...content.table, headers, rows };
  }
  if (content.chart?.data && content.chart.data.length > 10) {
    content.chart = { ...content.chart, data: content.chart.data.slice(0, 10) };
    changed = true;
  }
  if (content.chart && !content.chart.caption) {
    content.chart = { ...content.chart, caption: "Values from supplied source data" };
    changed = true;
  }
  const plain = collectText(next);
  if (/\b\d+(?:\.\d+)?\s?%/.test(plain) && (!next.sources?.length || next.sources.length === 0)) {
    content.footnote = content.footnote
      ? content.footnote
      : "Figures reproduced from the planning brief — attach a source before external use.";
    changed = true;
  }
  return { slide: next, changed };
}

export function buildValidation(input: {
  issues: ValidationIssue[];
  repaired: number;
  renderer: PresentationValidation["renderer"];
  integrity?: PresentationValidation["integrity"];
}): PresentationValidation {
  return {
    score: scoreIssues(input.issues),
    checkedAt: new Date().toISOString(),
    issues: input.issues.map((issue, index) => ({ ...issue, id: issue.id ?? `issue-${index + 1}-${issue.code}` })),
    repaired: input.repaired,
    renderer: input.renderer,
    integrity: input.integrity,
  };
}
