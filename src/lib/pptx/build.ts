import PptxGenJS from "pptxgenjs";
import type { LayoutId, SlideContent, ThemeTokens } from "@/lib/types";
import { MEASURED_SAFETY, truncate, wordWidthEm } from "@/lib/text";
import type { RecordedBox, SlideGeometry } from "@/lib/render/types";
import { layoutDiagram, readDiagram } from "@/lib/visuals/diagram";
import { WIDE_FIGURE } from "@/lib/visuals/image-crop";
import { applyExportSettings, applyLayoutVariant } from "@/lib/template-spec";
import { blend, fitFontSize, pathBounds, type PathCmd } from "@/lib/design/scene";
import { onPhoto } from "@/lib/themes";
import { iconPath, iconStroke } from "@/lib/design/icons";
import { PROCESS_BELOW_H, SCENE_SPECS, buildScene, cardsBodySize, conclusionBulletSize, isSceneLayout, processBare, processBelowSize, timelineSizes } from "@/lib/design/visual-layouts";

const W = 13.333;
const H = 7.5;
const PX = 1 / 72; // design px -> inches (960px canvas == 13.333in)

export type BuildSlide = {
  id?: string;
  imageData?: { dataUrl: string; credit?: string; licence?: string; alt?: string; width?: number; height?: number } | null;
  /** Rasterised PNG for a diagram whose `render` is "image" (see visuals/diagram-image.ts), or why it is unavailable. */
  diagramImage?: { dataUrl: string; alt?: string } | { error: string } | null;
  /** Full-slide background picture (already sized for the slide) and how strongly it shows through the veil. */
  backgroundData?: { dataUrl: string; opacity: number; alt?: string } | null;
  layout: LayoutId | string;
  title: string;
  content: SlideContent;
  eyebrow?: string;
  sources?: { label: string; locator?: string }[];
};

export type BuildResult = {
  buffer: Buffer;
  bytes: number;
  slideCount: number;
  warnings: string[];
  engineNotes: string[];
  /** 1-based slide numbers by how their diagram was exported. */
  nativeDiagrams: number[];
  pictureDiagrams: number[];
};

const hex = (value: string) => value.replace("#", "").replace(/^(.{6}).*$/, "$1");

function font(theme: ThemeTokens, kind: "heading" | "body" | "mono"): string {
  return theme.fonts[kind].split(",")[0].replace(/["']/g, "").trim();
}

type Ctx = {
  pptx: PptxGenJS;
  slide: PptxGenJS.Slide;
  theme: ThemeTokens;
  page: number;
  total: number;
  deckTitle: string;
  record?: RecordedBox[];
  warnings?: string[];
  /** A background picture is already on this slide: layouts must not paint an opaque full-slide panel over it. */
  backdrop?: boolean;
};

// One fitting algorithm for the exporter, validation and the scenes (it was a copy of scene.ts's).
export { fitFontSize };

function panel(
  ctx: Ctx,
  opts: { x: number; y: number; w: number; h: number; fill?: string; line?: string; radius?: number; transparency?: number; role?: string },
) {
  const { theme, pptx, slide } = ctx;
  ctx.record?.push({ kind: "panel", x: opts.x, y: opts.y, w: opts.w, h: opts.h, fill: opts.fill ?? theme.colors.surface, line: opts.line, role: opts.role });
  const radius = opts.radius ?? theme.spacing.radius;
  slide.addShape(radius > 0 ? pptx.ShapeType.roundRect : pptx.ShapeType.rect, {
    x: opts.x * PX,
    y: opts.y * PX,
    w: opts.w * PX,
    h: opts.h * PX,
    rectRadius: radius > 0 ? Math.min(0.2, radius / 72) : undefined,
    fill: opts.fill ? { color: hex(opts.fill), transparency: opts.transparency ?? 0 } : { color: hex(theme.colors.surface), transparency: 100 },
    line: opts.line ? { color: hex(opts.line), width: 0.75 } : { color: hex(opts.fill ?? theme.colors.surface), width: 0.1 },
  });
}

function text(
  ctx: Ctx,
  value: string,
  opts: Partial<PptxGenJS.TextPropsOptions> & {
    x: number;
    y: number;
    w: number;
    h: number;
    size?: number;
    color?: string;
    bold?: boolean;
    align?: "left" | "center" | "right";
    kind?: "heading" | "body" | "mono";
    valign?: "top" | "middle" | "bottom";
    italic?: boolean;
    spacing?: number;
  },
) {
  const { theme, slide } = ctx;
  const { x, y, w, h, size, color, bold, align, kind, valign, italic, spacing, ...rest } = opts;
  const requested = size ?? theme.type.body;
  // Measured in the theme font's own glyph widths (font-metrics.ts). A font without a table keeps the average-glyph
  // estimate, where bold runs about 10% wider: a bold "Renewable milestone" judged to fit on one line wrapped.
  // A bulleted line starts after its hanging indent, and the space between paragraphs takes height (1 px = 1 pt).
  const face = theme.fonts[kind ?? "body"];
  const measured = wordWidthEm(" ", face, bold) !== null;
  const indent = rest.bullet ? (typeof rest.bullet === "object" && rest.bullet.indent) || 27 : 0;
  const gaps = (rest.paraSpaceAfter ?? 0) * (value.split("\n").length - 1);
  const fitted = fitFontSize({ text: value, width: (bold && !measured ? w * 0.9 : w) - indent, height: h - gaps, size: requested, font: face, bold });
  if (ctx.record) {
    ctx.record.push({
      kind: "text",
      x,
      y,
      w,
      h,
      text: value,
      size: requested,
      fittedSize: fitted.size,
      bold: bold ?? false,
      color: color ?? theme.colors.ink,
      align: align ?? "left",
      measuredHeight: fitted.measuredHeight,
      overflow: fitted.overflow,
      words: value.split(/\s+/).filter(Boolean).length,
      maxLines: Math.max(1, Math.floor(h / (fitted.size * 1.22))),
    });
  }
  slide.addText(value, {
    ...rest,
    x: x * PX,
    y: y * PX,
    w: w * PX,
    h: h * PX,
    fontFace: font(theme, kind ?? "body"),
    fontSize: fitted.size,
    color: hex(color ?? theme.colors.ink),
    bold: bold ?? false,
    italic: italic ?? false,
    align: align ?? "left",
    valign: valign ?? "top",
    charSpacing: spacing,
    lineSpacingMultiple: 1.08,
    fit: "shrink",
    margin: 0,
  });
}

function chip(ctx: Ctx, label: string, x: number, y: number, opts?: { fill?: string; color?: string; w?: number }) {
  const { theme } = ctx;
  // Bold capitals with 1.2 pt tracking: "TYPESCRIPT" needs ~66 pt, more than the 6.4 pt a letter this used to allow.
  const em = wordWidthEm(label.toUpperCase(), theme.fonts.body, true);
  const width = opts?.w ?? Math.max(56, em === null ? label.length * 6.4 : Math.ceil((em * 8 + label.length * 1.2) / MEASURED_SAFETY) + 18);
  panel(ctx, { x, y, w: width, h: 22, fill: opts?.fill ?? theme.colors.surfaceAlt, radius: 4 });
  text(ctx, label.toUpperCase(), {
    x: x + 8,
    y: y + 4,
    w: width - 16,
    h: 14,
    size: 8,
    color: opts?.color ?? theme.colors.muted,
    bold: true,
    spacing: 1.2,
  });
}

function header(ctx: Ctx, eyebrow: string | undefined, title: string, opts?: { wide?: boolean }) {
  const { theme } = ctx;
  const m = theme.spacing.margin;
  if (eyebrow) {
    if (theme.signature?.accentUsage === "block") {
      // Bold capitals at 8.5 pt with 1.2 pt tracking take ~7.6 pt a character: at 6.2 the chip was too narrow and
      // "WHY IT MATTERS" wrapped out of it, "IN PRACTICE" was cut (rendered check, 2026-12-13).
      const chip = Math.min(W * 72 - m * 2, Math.max(54, eyebrow.length * 7.6 + 6));
      panel(ctx, { x: m, y: 42, w: chip + 16, h: 19, fill: theme.colors.accent, radius: 2 });
      text(ctx, eyebrow.toUpperCase(), {
        x: m + 8,
        y: 46,
        w: chip,
        h: 14,
        size: 8.5,
        bold: true,
        spacing: 1.2,
        color: theme.colors.onPrimary,
      });
    } else {
      text(ctx, eyebrow.toUpperCase(), {
        x: m,
        y: 44,
        w: W * 72 - m * 2,
        h: 18,
        size: 9.5,
        bold: true,
        spacing: 1.6,
        color: theme.colors.accent,
      });
    }
  }
  text(ctx, title, {
    x: m,
    y: 68,
    w: W * 72 - m * 2,
    h: opts?.wide ? 96 : 84,
    size: theme.type.title,
    kind: "heading",
    bold: true,
    color: theme.colors.ink,
  });
  if (theme.chrome.eyebrowRule) {
    panel(ctx, { x: m, y: 160, w: 46, h: 4, fill: theme.colors.accent, radius: 2 });
  }
}

function footer(ctx: Ctx) {
  const { theme } = ctx;
  const m = theme.spacing.margin;
  if (!theme.chrome.footer) return;
  slideLine(ctx, m, 508, W * 72 - m * 2, theme.colors.line);
  text(ctx, truncate(ctx.deckTitle, 64), { x: m, y: 514, w: 500, h: 16, size: 9, color: theme.colors.muted });
  if (theme.chrome.pageNumbers) {
    text(ctx, `${String(ctx.page).padStart(2, "0")} / ${String(ctx.total).padStart(2, "0")}`, {
      x: 960 - m - 120,
      y: 514,
      w: 120,
      h: 16,
      size: 9,
      align: "right",
      color: theme.colors.muted,
    });
  }
}

function slideLine(ctx: Ctx, x: number, y: number, w: number, color: string) {
  ctx.record?.push({ kind: "line", x, y, w, h: 1, line: color });
  ctx.slide.addShape(ctx.pptx.ShapeType.line, {
    x: x * PX,
    y: y * PX,
    w: w * PX,
    h: 0,
    line: { color: hex(color), width: 0.75 },
  });
}

function contentBox(theme: ThemeTokens) {
  const m = theme.spacing.margin;
  return { x: m, y: 190, w: 960 - m * 2, h: 300 };
}

function bulletLines(ctx: Ctx, bullets: string[], x: number, y: number, w: number, h: number, opts?: { size?: number; color?: string }) {
  const { theme } = ctx;
  const size = opts?.size ?? theme.type.body;
  // Real PowerPoint bullets: a wrapped line hangs under its text, not under a typed "•" at the margin (2026-12-11).
  return text(ctx, bullets.join("\n"), {
    x,
    y,
    w,
    h,
    size,
    color: opts?.color ?? theme.colors.ink,
    bullet: { indent: Math.round(size * 1.1) },
    paraSpaceAfter: Math.round(size * 0.45),
  });
}

/** A plain shape that never holds text (decorative): ellipse, right triangle. Not recorded as a text backdrop. */
function shape(ctx: Ctx, kind: "ellipse" | "rtTriangle", opts: { x: number; y: number; w: number; h: number; fill?: string; line?: string; transparency?: number; flipH?: boolean; lineWidth?: number }) {
  const { slide, pptx } = ctx;
  slide.addShape(kind === "ellipse" ? pptx.ShapeType.ellipse : pptx.ShapeType.rtTriangle, {
    x: opts.x * PX,
    y: opts.y * PX,
    w: opts.w * PX,
    h: opts.h * PX,
    flipH: opts.flipH,
    fill: opts.fill ? { color: hex(opts.fill), transparency: opts.transparency ?? 0 } : { color: "FFFFFF", transparency: 100 },
    line: opts.line ? { color: hex(opts.line), width: opts.lineWidth ?? 0.75, transparency: opts.transparency ?? 0 } : { color: hex(opts.fill ?? "#FFFFFF"), width: 0, transparency: 100 },
  });
}

function decoration(ctx: Ctx, variant: ThemeTokens["chrome"]["decoration"]) {
  const { theme, slide, pptx } = ctx;
  if (theme.signature?.accentUsage === "sidebar") {
    panel(ctx, { x: 0, y: 0, w: 8, h: 540, fill: theme.colors.accent, radius: 0 });
  }
  if (variant === "none") return;
  if (variant === "orb") {
    // The preview's soft glow fades out by y≈130. A hard 300 px disc down to y=220 with a hairline edge cut through the
    // first bullets and cards on the right (rendered check, 2026-12-13): here it stays in the header corner, edgeless.
    slide.addShape(pptx.ShapeType.ellipse, {
      x: 770 * PX,
      y: -110 * PX,
      w: 260 * PX,
      h: 260 * PX,
      fill: { color: hex(theme.colors.accent), transparency: 88 },
      line: { color: hex(theme.colors.accent), width: 0, transparency: 100 },
    });
  } else if (variant === "grid") {
    for (let i = 1; i < 8; i += 1) {
      slideLine(ctx, i * 120, 0, 0.01, theme.colors.line);
    }
  } else if (variant === "arc") {
    // The studio's thin, faint ring (right -160, bottom -200, 520 across). It was a filled quarter wedge here, which
    // cut through text and cards in the bottom-right corner and did not match the preview (audit 2026-12-11).
    slide.addShape(pptx.ShapeType.ellipse, {
      x: (960 + 160 - 520) * PX,
      y: (540 + 200 - 520) * PX,
      w: 520 * PX,
      h: 520 * PX,
      fill: { color: "FFFFFF", transparency: 100 },
      line: { color: hex(theme.colors.accent), width: 1, transparency: 78 },
    });
  } else if (variant === "bars") {
    for (let i = 0; i < 4; i += 1) {
      panel(ctx, {
        x: 960 - 56 - i * 18,
        y: 540 - 90 - i * 26,
        w: 8,
        h: 60 + i * 22,
        fill: theme.colors.accent,
        radius: 2,
      });
    }
  } else if (variant === "dots") {
    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 11; col += 1) shape(ctx, "ellipse", { x: 960 - 28 - 150 + col * 14, y: 26 + row * 14, w: 3.4, h: 3.4, fill: theme.colors.accent, transparency: 58 });
    }
  } else if (variant === "diagonal") {
    shape(ctx, "rtTriangle", { x: 714, y: 294, w: 246, h: 246, fill: theme.colors.accent, flipH: true, transparency: 90 });
  } else if (variant === "corner") {
    // 8 px from the edge: at 18 the lower bar ran through the page number (2026-12-19).
    panel(ctx, { x: 8, y: 8, w: 46, h: 3, fill: theme.colors.accent, radius: 0 });
    panel(ctx, { x: 8, y: 8, w: 3, h: 46, fill: theme.colors.accent, radius: 0 });
    panel(ctx, { x: 960 - 54, y: 540 - 11, w: 46, h: 3, fill: theme.colors.accent, radius: 0 });
    panel(ctx, { x: 960 - 11, y: 540 - 54, w: 3, h: 46, fill: theme.colors.accent, radius: 0 });
  } else if (variant === "rings") {
    for (const size of [260, 196, 132]) shape(ctx, "ellipse", { x: 960 + 90 - 260 + (260 - size) / 2, y: -90 + (260 - size) / 2, w: size, h: size, line: theme.colors.accent, lineWidth: 1, transparency: 70 });
  } else if (variant === "frame") {
    panel(ctx, { x: 14, y: 14, w: 932, h: 512, line: theme.colors.accent, radius: Math.min(theme.spacing.radius, 10) });
  }
}

function renderTitle(ctx: Ctx, content: SlideContent) {
  const theme = ctx.backdrop ? onPhoto(ctx.theme) : ctx.theme;
  const cover = theme.signature?.coverStyle ?? "stacked";
  const headingWeightBold = true;
  if (!ctx.backdrop) panel(ctx, { x: 0, y: 0, w: 960, h: 540, fill: theme.colors.bg, radius: 0 });

  if (cover === "split") {
    panel(ctx, { x: 600, y: 0, w: 360, h: 540, fill: theme.colors.primary, radius: 0 });
    panel(ctx, { x: 690, y: 300, w: 200, h: 200, fill: theme.colors.accent, radius: 100, transparency: 45 });
    text(ctx, (content.eyebrow ?? "").toUpperCase(), { x: 64, y: 150, w: 500, h: 18, size: 10, bold: true, spacing: 2, color: theme.colors.accent });
    text(ctx, content.title, { x: 64, y: 184, w: 500, h: 190, size: theme.type.display, kind: "heading", bold: headingWeightBold, color: theme.colors.ink });
    if (content.subtitle) text(ctx, content.subtitle, { x: 64, y: 384, w: 480, h: 60, size: 14, color: theme.colors.muted });
    text(ctx, [content.body, content.footnote].filter(Boolean).join("   ·   "), { x: 64, y: 452, w: 480, h: 36, size: theme.type.small, color: theme.colors.muted });
    return;
  }
  if (cover === "band") {
    panel(ctx, { x: 0, y: 0, w: 960, h: 96, fill: theme.colors.primary, radius: 0 });
    text(ctx, (content.eyebrow ?? "").toUpperCase(), { x: theme.spacing.margin, y: 40, w: 600, h: 18, size: 10, bold: true, spacing: 2, color: theme.colors.onPrimary });
    text(ctx, content.footnote ?? "", { x: 640, y: 42, w: 960 - theme.spacing.margin - 640, h: 16, size: 9, align: "right", color: theme.colors.onPrimary });
    text(ctx, content.title, { x: theme.spacing.margin, y: 176, w: 820, h: 170, size: theme.type.display, kind: "heading", bold: true, color: theme.colors.ink });
    panel(ctx, { x: theme.spacing.margin, y: 362, w: 64, h: 4, fill: theme.colors.accent, radius: 2 });
    if (content.subtitle) text(ctx, content.subtitle, { x: theme.spacing.margin + 80, y: 348, w: 620, h: 40, size: 14, color: theme.colors.muted });
    text(ctx, content.body ?? "", { x: theme.spacing.margin, y: 402, w: 760, h: 32, size: theme.type.small, color: theme.colors.muted });
    return;
  }
  if (cover === "editorial") {
    panel(ctx, { x: theme.spacing.margin, y: 120, w: 960 - theme.spacing.margin * 2, h: 1, fill: theme.colors.ink, radius: 0 });
    text(ctx, (content.eyebrow ?? "").toUpperCase(), { x: theme.spacing.margin, y: 134, w: 700, h: 18, size: 10, bold: true, spacing: 2, color: theme.colors.accent });
    text(ctx, content.title, { x: theme.spacing.margin, y: 176, w: 820, h: 180, size: theme.type.display, kind: "heading", bold: true, color: theme.colors.ink });
    if (content.subtitle) text(ctx, content.subtitle, { x: theme.spacing.margin, y: 362, w: 700, h: 50, size: 15, italic: true, color: theme.colors.muted });
    panel(ctx, { x: theme.spacing.margin, y: 430, w: 960 - theme.spacing.margin * 2, h: 1, fill: theme.colors.line, radius: 0 });
    text(ctx, [content.body, content.footnote].filter(Boolean).join("   ·   "), { x: theme.spacing.margin, y: 442, w: 760, h: 32, size: theme.type.small, color: theme.colors.muted });
    return;
  }
  if (cover === "panel") {
    panel(ctx, { x: theme.spacing.margin, y: 120, w: 10, h: 300, fill: theme.colors.accent, radius: 0 });
    text(ctx, (content.eyebrow ?? "").toUpperCase(), { x: theme.spacing.margin + 30, y: 130, w: 520, h: 18, size: 10, bold: true, spacing: 2, color: theme.colors.accent });
    text(ctx, content.title, { x: theme.spacing.margin + 30, y: 164, w: 520, h: 170, size: theme.type.display, kind: "heading", bold: true, color: theme.colors.ink });
    if (content.subtitle) text(ctx, content.subtitle, { x: theme.spacing.margin + 30, y: 340, w: 500, h: 50, size: 14, color: theme.colors.muted });
    text(ctx, [content.body, content.footnote].filter(Boolean).join("   ·   "), { x: theme.spacing.margin + 30, y: 402, w: 500, h: 30, size: theme.type.small, color: theme.colors.muted });
    // A quiet motif, never text: the cover carries only the deck's own words.
    panel(ctx, { x: 720, y: 180, w: 180, h: 180, fill: theme.colors.surfaceAlt, line: theme.colors.line, radius: theme.spacing.radius });
    shape(ctx, "ellipse", { x: 755, y: 215, w: 110, h: 110, fill: theme.colors.accent, transparency: 50 });
    panel(ctx, { x: 738, y: 334, w: 60, h: 4, fill: theme.colors.primary, radius: 0 });
    return;
  }
  const m = theme.spacing.margin;
  const coverMeta = [content.body, content.footnote].filter(Boolean).join("   ·   ");
  if (cover === "centered") {
    text(ctx, (content.eyebrow ?? "").toUpperCase(), { x: 100, y: 128, w: 760, h: 18, size: 10, bold: true, spacing: 2, align: "center", color: theme.colors.accent });
    text(ctx, content.title, { x: 100, y: 156, w: 760, h: 180, size: theme.type.display, kind: "heading", bold: true, align: "center", color: theme.colors.ink });
    panel(ctx, { x: 444, y: 346, w: 72, h: 3, fill: theme.colors.accent, radius: 0 });
    if (content.subtitle) text(ctx, content.subtitle, { x: 140, y: 362, w: 680, h: 50, size: 15, align: "center", color: theme.colors.muted });
    text(ctx, coverMeta, { x: 140, y: 428, w: 680, h: 30, size: theme.type.small, align: "center", color: theme.colors.muted });
    return;
  }
  if (cover === "frame") {
    panel(ctx, { x: 30, y: 30, w: 900, h: 480, line: theme.colors.ink, radius: Math.min(theme.spacing.radius, 6) });
    panel(ctx, { x: 30, y: 30, w: 16, h: 16, fill: theme.colors.accent, radius: 0 });
    text(ctx, (content.eyebrow ?? "").toUpperCase(), { x: m + 30, y: 140, w: 700, h: 18, size: 10, bold: true, spacing: 2, color: theme.colors.accent });
    text(ctx, content.title, { x: m + 30, y: 168, w: 960 - (m + 30) * 2, h: 170, size: theme.type.display, kind: "heading", bold: true, color: theme.colors.ink });
    if (content.subtitle) text(ctx, content.subtitle, { x: m + 30, y: 346, w: 620, h: 50, size: 15, color: theme.colors.muted });
    text(ctx, coverMeta, { x: m + 30, y: 410, w: 700, h: 30, size: theme.type.small, color: theme.colors.muted });
    return;
  }
  if (cover === "diagonal") {
    // A slanted colour block on the right: a rectangle plus a right triangle for the slant, and a thin accent edge.
    shape(ctx, "rtTriangle", { x: 400, y: 0, w: 200, h: 540, fill: theme.colors.accent, flipH: true, transparency: 15 });
    shape(ctx, "rtTriangle", { x: 420, y: 0, w: 200, h: 540, fill: theme.colors.primary, flipH: true });
    panel(ctx, { x: 619, y: 0, w: 341, h: 540, fill: theme.colors.primary, radius: 0 });
    text(ctx, (content.eyebrow ?? "").toUpperCase(), { x: m, y: 140, w: 420, h: 18, size: 10, bold: true, spacing: 2, color: theme.colors.accent });
    text(ctx, content.title, { x: m, y: 168, w: 400, h: 180, size: theme.type.display, kind: "heading", bold: true, color: theme.colors.ink });
    if (content.subtitle) text(ctx, content.subtitle, { x: m, y: 356, w: 380, h: 50, size: 14, color: theme.colors.muted });
    text(ctx, coverMeta, { x: m, y: 418, w: 380, h: 30, size: theme.type.small, color: theme.colors.muted });
    return;
  }
  if (cover === "circle") {
    shape(ctx, "ellipse", { x: 560, y: 20, w: 500, h: 500, fill: theme.colors.primary });
    shape(ctx, "ellipse", { x: 520, y: 372, w: 120, h: 120, fill: theme.colors.accent, transparency: 10 });
    text(ctx, (content.eyebrow ?? "").toUpperCase(), { x: m, y: 140, w: 460, h: 18, size: 10, bold: true, spacing: 2, color: theme.colors.accent });
    text(ctx, content.title, { x: m, y: 168, w: 450, h: 180, size: theme.type.display, kind: "heading", bold: true, color: theme.colors.ink });
    if (content.subtitle) text(ctx, content.subtitle, { x: m, y: 356, w: 440, h: 50, size: 14, color: theme.colors.muted });
    text(ctx, coverMeta, { x: m, y: 418, w: 440, h: 30, size: theme.type.small, color: theme.colors.muted });
    return;
  }
  if (cover === "bottom") {
    panel(ctx, { x: 0, y: 0, w: 960, h: 232, fill: theme.colors.primary, radius: 0 });
    panel(ctx, { x: m, y: 228, w: 120, h: 8, fill: theme.colors.accent, radius: 0 });
    text(ctx, (content.eyebrow ?? "").toUpperCase(), { x: m, y: 178, w: 960 - m * 2, h: 18, size: 10, bold: true, spacing: 2, color: theme.colors.onPrimary });
    text(ctx, content.title, { x: m, y: 258, w: 960 - m * 2, h: 140, size: theme.type.display, kind: "heading", bold: true, color: theme.colors.ink });
    if (content.subtitle) text(ctx, content.subtitle, { x: m, y: 404, w: 760, h: 44, size: 14, color: theme.colors.muted });
    text(ctx, coverMeta, { x: m, y: 456, w: 760, h: 30, size: theme.type.small, color: theme.colors.muted });
    return;
  }
  // stacked (default)
  panel(ctx, { x: 0, y: 0, w: 14, h: 540, fill: theme.colors.accent, radius: 0 });
  panel(ctx, { x: 70, y: 430, w: 78, h: 5, fill: theme.colors.accent, radius: 2 });
  text(ctx, (content.eyebrow ?? "").toUpperCase(), { x: 70, y: 118, w: 780, h: 20, size: 11, bold: true, spacing: 2, color: theme.colors.accent });
  text(ctx, content.title, { x: 70, y: 152, w: 820, h: 200, size: theme.type.display, kind: "heading", bold: true, color: theme.colors.ink });
  if (content.subtitle) text(ctx, content.subtitle, { x: 70, y: 360, w: 760, h: 56, size: theme.type.h2, color: theme.colors.muted });
  text(ctx, [content.body, content.footnote].filter(Boolean).join("   ·   "), { x: 70, y: 456, w: 820, h: 40, size: theme.type.small, color: theme.colors.muted });
}

function renderSection(ctx: Ctx, content: SlideContent, index: number) {
  const { theme } = ctx;
  if (!ctx.backdrop) panel(ctx, { x: 0, y: 0, w: 960, h: 540, fill: theme.colors.bg, radius: 0 });
  panel(ctx, { x: 620, y: 0, w: 340, h: 540, fill: theme.colors.surfaceAlt, radius: 0 });
  text(ctx, String(index).padStart(2, "0"), {
    x: 660,
    y: 180,
    w: 260,
    h: 190,
    size: 140,
    kind: "heading",
    bold: true,
    color: theme.colors.accent,
    align: "center",
    valign: "middle",
  });
  text(ctx, content.title, { x: 80, y: 210, w: 480, h: 120, size: theme.type.display * 0.8, kind: "heading", bold: true });
  if (content.subtitle ?? content.body) {
    text(ctx, content.subtitle ?? content.body ?? "", { x: 80, y: 330, w: 480, h: 70, size: theme.type.h2, color: theme.colors.muted });
  }
}

function renderAgenda(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const columns = content.columns?.slice(0, 4) ?? [];
  const m = theme.spacing.margin;
  const gap = 20;
  const colW = (960 - m * 2 - gap * (Math.max(1, columns.length) - 1)) / Math.max(1, columns.length);
  columns.forEach((column, index) => {
    const x = m + index * (colW + gap);
    text(ctx, String(index + 1).padStart(2, "0"), { x, y: 196, w: 40, h: 26, size: 20, kind: "heading", bold: true, color: theme.colors.accent });
    text(ctx, column.title, { x, y: 232, w: colW, h: 34, size: theme.type.h2, kind: "heading", bold: true });
    // Body size, not small: the points had half the slide to themselves and still read at 12pt (audit 2026-12-11).
    bulletLines(ctx, (column.points ?? []).slice(0, 3), x, 276, colW, 180, { size: theme.type.body, color: theme.colors.muted });
    if (index < columns.length - 1) slideLine(ctx, x + colW + gap / 2, 196, 0.01, theme.colors.line);
  });
  if (!columns.length) bulletLines(ctx, content.bullets ?? [], m, 200, 700, 240);
}

function renderBullets(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const box = contentBox(theme);
  const m = theme.spacing.margin;
  const { naturalWidth: imgW, naturalHeight: imgH } = content.image ?? {};
  if (content.image?.dataUrl && imgW && imgH && imgW / imgH >= WIDE_FIGURE) {
    // A wide figure (a method diagram, a results table) across the slide, its points below it.
    const full = 960 - m * 2;
    const figH = Math.min(200, full / (imgW / imgH));
    renderImageBlock(ctx, content, { x: m, y: 176, w: full, h: figH });
    bulletLines(ctx, content.bullets ?? [], m, 176 + figH + 16, full, 470 - (176 + figH + 16));
    if (content.footnote) text(ctx, content.footnote, { x: m, y: 474, w: full, h: 18, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
    return;
  }
  if (content.image?.assetId || content.image?.dataUrl) {
    // Smart placement: reserve the visual column first, then fit the text in what remains.
    // A document figure is shown whole (contain), so it gets a wider column than a photo.
    const visualWidth = content.image.fit === "contain" ? 400 : 330;
    const textWidth = 960 - m * 2 - visualWidth - 28;
    const bullets = content.bullets ?? [];
    renderImageBlock(ctx, content, { x: m + textWidth + 28, y: 196, w: visualWidth, h: 268 });
    if (content.body) {
      text(ctx, content.body, { x: m, y: 196, w: textWidth, h: 66, size: theme.type.small, color: theme.colors.muted });
    }
    bulletLines(ctx, bullets, m, content.body ? 274 : 210, textWidth, 190);
    if (content.footnote) {
      text(ctx, content.footnote, { x: m, y: 474, w: 960 - m * 2, h: 18, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
    }
    return;
  }
  if (content.body) {
    panel(ctx, { x: m, y: box.y, w: 320, h: 220, fill: theme.colors.surfaceAlt, radius: theme.spacing.radius });
    text(ctx, content.body, { x: m + 24, y: box.y + 24, w: 272, h: 172, size: theme.type.h2, color: theme.colors.ink });
    bulletLines(ctx, content.bullets ?? [], m + 360, box.y + 10, 960 - m * 2 - 360, 260);
  } else {
    bulletLines(ctx, content.bullets ?? [], m, box.y, 960 - m * 2, 280, { size: theme.type.h1 });
  }
}

function renderTwoColumn(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const columns = content.columns?.slice(0, 2) ?? [];
  const m = theme.spacing.margin;
  const gap = 28;
  const colW = (960 - m * 2 - gap) / 2;
  columns.forEach((column, index) => {
    const x = m + index * (colW + gap);
    panel(ctx, { x, y: 196, w: colW, h: 286, fill: index === 0 ? theme.colors.surfaceAlt : theme.colors.surface, line: theme.colors.line });
    panel(ctx, { x, y: 196, w: colW, h: 5, fill: index === 0 ? theme.colors.muted : theme.colors.accent, radius: 0 });
    text(ctx, column.title, { x: x + 24, y: 220, w: colW - 48, h: 40, size: theme.type.h2, kind: "heading", bold: true });
    if (column.body) text(ctx, column.body, { x: x + 24, y: 262, w: colW - 48, h: 44, size: theme.type.small, color: theme.colors.muted });
    bulletLines(ctx, (column.points ?? []).slice(0, 4), x + 24, column.body ? 316 : 274, colW - 48, 156, { size: theme.type.body });
  });
}

function renderCards(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const cards = content.cards?.slice(0, 4) ?? [];
  const m = theme.spacing.margin;
  const gap = 18;
  const cardW = (960 - m * 2 - gap * (Math.max(cards.length, 1) - 1)) / Math.max(cards.length, 1);
  cards.forEach((card, index) => {
    const x = m + index * (cardW + gap);
    panel(ctx, { x, y: 198, w: cardW, h: 272, fill: theme.colors.surface, line: theme.colors.line });
    panel(ctx, { x: x + 20, y: 220, w: 34, h: 34, fill: index === 0 ? theme.colors.accent : theme.colors.surfaceAlt, radius: theme.spacing.radius });
    text(ctx, card.icon ?? String(index + 1), {
      x: x + 20,
      y: 228,
      w: 34,
      h: 20,
      size: 11,
      bold: true,
      align: "center",
      color: index === 0 ? theme.colors.onPrimary : theme.colors.muted,
    });
    text(ctx, card.title, { x: x + 20, y: 268, w: cardW - 40, h: 48, size: theme.type.h2, kind: "heading", bold: true });
    text(ctx, card.body, { x: x + 20, y: 320, w: cardW - 40, h: 110, size: cardsBodySize(theme, content), color: theme.colors.muted });
    if (card.metric) text(ctx, card.metric, { x: x + 20, y: 434, w: cardW - 40, h: 24, size: theme.type.caption + 1, color: theme.colors.accent, bold: true });
  });
}

function renderTimeline(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const items = content.timeline?.slice(0, 5) ?? [];
  const m = theme.spacing.margin;
  const usable = 960 - m * 2;
  const gap = 16;
  const colW = (usable - gap * (Math.max(items.length, 1) - 1)) / Math.max(items.length, 1);
  const sizes = timelineSizes(theme, content);
  // Every entry reads date → what happened → detail in its own column under one line, as in the studio. Entries above
  // the line put the detail before its own date, and a two-line title ran into the detail under it (2026-12-11).
  slideLine(ctx, m, 200, usable, theme.colors.line);
  items.forEach((item, index) => {
    const x = m + index * (colW + gap);
    const w = colW - 36;
    panel(ctx, { x: x + 18, y: 193, w: 14, h: 14, fill: index === 0 ? theme.colors.accent : theme.colors.primary, radius: 7 });
    panel(ctx, { x, y: 220, w: colW, h: 250, fill: theme.colors.surface, line: theme.colors.line });
    text(ctx, item.period, { x: x + 18, y: 236, w, h: 20, size: theme.type.caption + 2, bold: true, color: theme.colors.accent });
    text(ctx, item.title, { x: x + 18, y: 260, w, h: sizes.titleH, size: sizes.title, kind: "heading", bold: true });
    text(ctx, item.detail ?? "", { x: x + 18, y: 324, w, h: 130, size: sizes.detail, color: theme.colors.muted });
  });
}

function renderProcess(ctx: Ctx, content: SlideContent) {
  const { theme, pptx, slide } = ctx;
  const steps = content.steps?.slice(0, 5) ?? [];
  const m = theme.spacing.margin;
  const gap = 12;
  const stepW = (960 - m * 2 - gap * (Math.max(steps.length, 1) - 1)) / Math.max(steps.length, 1);
  const bare = processBare(content);
  const below = processBelowSize(theme, content);
  steps.forEach((step, index) => {
    const x = m + index * (stepW + gap);
    slide.addShape(index === 0 ? pptx.ShapeType.roundRect : pptx.ShapeType.chevron, {
      x: x * PX,
      y: 205 * PX,
      w: stepW * PX,
      h: 58 * PX,
      fill: { color: hex(index === 0 ? theme.colors.primary : theme.colors.surfaceAlt) },
      line: { color: hex(theme.colors.line), width: 0.5 },
    });
    text(ctx, bare ? String(index + 1).padStart(2, "0") : step.title, {
      x: x + 14,
      y: 220,
      w: stepW - 26,
      h: 30,
      size: theme.type.body,
      bold: true,
      align: "center",
      color: index === 0 ? theme.colors.onPrimary : theme.colors.ink,
    });
    text(ctx, (bare ? step.title : step.detail) ?? "", { x, y: 282, w: stepW, h: PROCESS_BELOW_H, size: below, color: bare ? theme.colors.ink : theme.colors.muted, align: "center" });
  });
  if (content.footnote) text(ctx, content.footnote, { x: m, y: 430, w: 960 - m * 2, h: 24, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
}

function renderArchitecture(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const tiers = content.tiers?.slice(0, 4) ?? [];
  const m = theme.spacing.margin;
  const footnoteBand = content.footnote ? 32 : 0;
  const availableHeight = 502 - footnoteBand - 196;
  const gap = 8;
  const tierH = tiers.length ? Math.max(42, Math.min(70, availableHeight / tiers.length - gap)) : 60;
  tiers.forEach((tier, tierIndex) => {
    const y = 196 + tierIndex * (tierH + gap);
    panel(ctx, { x: m, y, w: 150, h: tierH, fill: theme.colors.surfaceAlt, radius: theme.spacing.radius });
    text(ctx, tier.label, { x: m + 14, y: y + tierH / 2 - 12, w: 126, h: 24, size: theme.type.small, bold: true, color: theme.colors.muted });
    const nodes = tier.nodes.slice(0, 4);
    const nodeGap = 10;
    const areaW = 960 - m * 2 - 162;
    const nodeW = (areaW - nodeGap * (Math.max(nodes.length, 1) - 1)) / Math.max(nodes.length, 1);
    nodes.forEach((node, nodeIndex) => {
      const x = m + 162 + nodeIndex * (nodeW + nodeGap);
      panel(ctx, {
        x,
        y: y + 4,
        w: nodeW,
        h: tierH - 8,
        fill: tierIndex === 0 ? theme.colors.primary : theme.colors.surface,
        line: theme.colors.line,
      });
      text(ctx, node, {
        x: x + 8,
        y: y + 4,
        w: nodeW - 16,
        h: tierH - 8,
        size: theme.type.small,
        bold: tierIndex === 0,
        align: "center",
        valign: "middle",
        color: tierIndex === 0 ? theme.colors.onPrimary : theme.colors.ink,
      });
    });
  });
  if (content.footnote) {
    const bottom = 196 + tiers.length * (tierH + gap);
    text(ctx, content.footnote, { x: m, y: Math.max(468, bottom + 2), w: 960 - m * 2, h: 20, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
  }
}

function renderOrgChart(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const levels = content.hierarchy?.slice(0, 3) ?? [];
  const m = theme.spacing.margin;
  levels.forEach((level, levelIndex) => {
    const y = 200 + levelIndex * 96;
    text(ctx, level.level.toUpperCase(), { x: m, y: y + 12, w: 90, h: 18, size: 8.5, bold: true, color: theme.colors.muted, spacing: 1 });
    const nodes = level.nodes.slice(0, 4);
    const areaW = 960 - m * 2 - 110;
    const gap = 14;
    const boxW = (areaW - gap * (Math.max(nodes.length, 1) - 1)) / Math.max(nodes.length, 1);
    nodes.forEach((node, nodeIndex) => {
      const x = m + 110 + nodeIndex * (boxW + gap);
      panel(ctx, {
        x,
        y,
        w: boxW,
        h: 58,
        fill: levelIndex === 0 ? theme.colors.primary : theme.colors.surface,
        line: theme.colors.line,
      });
      text(ctx, node, {
        x: x + 10,
        y,
        w: boxW - 20,
        h: 58,
        size: theme.type.small,
        bold: true,
        align: "center",
        valign: "middle",
        color: levelIndex === 0 ? theme.colors.onPrimary : theme.colors.ink,
      });
    });
  });
  if (content.footnote) text(ctx, content.footnote, { x: m, y: 476, w: 960 - m * 2, h: 20, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
}

function renderChart(ctx: Ctx, content: SlideContent) {
  const { theme, slide, pptx } = ctx;
  const chart = content.chart;
  if (!chart?.data?.length) {
    renderBullets(ctx, content);
    return;
  }
  const m = theme.spacing.margin;
  const chartW = 620;
  const values = chart.data.map((point) => point.value);
  const isPie = chart.type === "pie" || chart.type === "donut";
  // A pie's values go in its legend ("CO2 75%"): PowerPoint's own percent labels recompute shares of the total (75 of
  // 99 printed as 76%) and sit unreadable on dark slices.
  const total = values.reduce((sum, value) => sum + value, 0) || 1;
  const labels = chart.data.map((point) => truncate(point.label, 18) + (isPie ? `  ${chart.unit ? `${point.value}${chart.unit}` : `${Math.round((100 * point.value) / total)}%`}` : ""));
  const typeMap: Record<string, PptxGenJS.CHART_NAME> = {
    bar: pptx.ChartType.bar,
    line: pptx.ChartType.line,
    area: pptx.ChartType.area,
    pie: pptx.ChartType.pie,
    donut: pptx.ChartType.doughnut,
  };
  ctx.record?.push({ kind: "chart", x: m, y: 200, w: chartW, h: 262, role: `${chart.type} chart, ${values.length} points` });
  slide.addChart(typeMap[chart.type] ?? pptx.ChartType.bar, [{ name: content.title, labels, values }], {
    x: m * PX,
    y: 200 * PX,
    w: chartW * PX,
    h: 262 * PX,
    barDir: "col",
    chartColors: theme.colors.palette.map(hex),
    showLegend: isPie,
    legendPos: "r",
    legendColor: hex(theme.colors.muted),
    // 9 pt labels were unreadable once projected; keyless decks now draw sourced charts, so they must read at a distance.
    legendFontSize: 12,
    showValue: !isPie,
    dataLabelFontSize: 12,
    dataLabelColor: hex(theme.colors.ink),
    catAxisLabelFontSize: 11,
    valAxisLabelFontSize: 11,
    catAxisLabelColor: hex(theme.colors.muted),
    valAxisLabelColor: hex(theme.colors.muted),
    valGridLine: { style: "dash", color: hex(theme.colors.line) },
    catGridLine: { style: "none", color: hex(theme.colors.line) },
    showPercent: false,
    showTitle: false,
    border: { pt: 0, color: hex(theme.colors.bg) },
  });
  const sideX = m + chartW + 24;
  const sideW = 960 - m - sideX;
  text(ctx, chart.origin === "source" ? "SOURCE DATA" : "ILLUSTRATIVE", {
    x: sideX,
    y: 200,
    w: sideW,
    h: 18,
    size: 8.5,
    bold: true,
    spacing: 1.2,
    color: chart.origin === "source" ? theme.colors.positive : theme.colors.accent,
  });
  const stats = chart.data.slice(0, 3);
  stats.forEach((point, index) => {
    const y = 228 + index * 62;
    panel(ctx, { x: sideX, y, w: sideW, h: 52, fill: theme.colors.surfaceAlt, radius: theme.spacing.radius });
    text(ctx, truncate(point.label, 22), { x: sideX + 12, y: y + 8, w: sideW - 80, h: 16, size: theme.type.caption + 1, color: theme.colors.muted });
    text(ctx, `${point.value}${chart.unit ?? ""}`, { x: sideX + 12, y: y + 24, w: sideW - 24, h: 22, size: theme.type.h2, bold: true });
  });
  if (chart.caption) text(ctx, chart.caption, { x: m, y: 472, w: 760, h: 20, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
}

function renderTable(ctx: Ctx, content: SlideContent) {
  const { theme, slide } = ctx;
  const table = content.table;
  if (!table?.headers?.length) {
    renderBullets(ctx, content);
    return;
  }
  const m = theme.spacing.margin;
  const rows: PptxGenJS.TableRow[] = [
    table.headers.map((headerCell) => ({
      text: headerCell,
      options: {
        bold: true,
        color: hex(theme.colors.onPrimary),
        fill: { color: hex(theme.colors.primary) },
        fontSize: theme.type.small,
      },
    })),
    ...table.rows.slice(0, 6).map((row, rowIndex) =>
      row.map((cell) => ({
        text: cell,
        options: {
          color: hex(theme.colors.ink),
          fill: {
            color: hex(
              theme.signature?.tableStyle === "lines"
                ? theme.colors.bg
                : rowIndex % 2 === 0
                  ? theme.colors.surface
                  : theme.colors.surfaceAlt,
            ),
          },
          fontSize: theme.type.small,
        },
      })),
    ),
  ];
  const colCount = table.headers.length;
  const usable = 960 - m * 2;
  const firstCol = usable * (colCount > 2 ? 0.34 : 0.5);
  const remaining = (usable - firstCol) / (colCount - 1 || 1);
  ctx.record?.push({
    kind: "table",
    x: m,
    y: 200,
    w: usable,
    h: Math.min(286, 30 * (table.rows.slice(0, 6).length + 1)),
    role: `${table.rows.length}x${table.headers.length} table`,
  });
  slide.addTable(rows, {
    x: m * PX,
    y: 200 * PX,
    w: usable * PX,
    colW: [firstCol, ...Array.from({ length: colCount - 1 }, () => remaining)].map((value) => value * PX),
    rowH: 30 * PX,
    fontFace: font(theme, "body"),
    border: { type: "solid", color: hex(theme.colors.line), pt: 0.5 },
    valign: "middle",
    margin: 6,
    autoPage: false,
  });
  if (table.caption) text(ctx, table.caption, { x: m, y: 424, w: 820, h: 22, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
  if (content.footnote) text(ctx, content.footnote, { x: m, y: 448, w: 820, h: 22, size: theme.type.caption + 1, color: theme.colors.muted });
}

function renderKpi(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const metrics = content.metrics?.slice(0, 4) ?? [];
  const m = theme.spacing.margin;
  // Three figures side by side: a 2×2 grid would leave an empty quarter.
  const cols = metrics.length === 3 ? 3 : metrics.length > 2 ? 2 : 1;
  const cardW = (960 - m * 2 - 20 * (cols - 1)) / cols;
  const cardH = 116; // label, figure and note each have their own line (92 put the note over the figure)
  metrics.forEach((metric, index) => {
    const column = index % cols;
    const row = Math.floor(index / cols);
    const x = m + column * (cardW + 20);
    const y = 196 + row * (cardH + 14);
    panel(ctx, { x, y, w: cardW, h: cardH, fill: theme.colors.surface, line: theme.colors.line });
    panel(ctx, { x, y, w: 5, h: cardH, fill: theme.colors.accent, radius: 0 });
    text(ctx, metric.label.toUpperCase(), { x: x + 18, y: y + 14, w: cardW - 36, h: 18, size: 8.5, bold: true, color: theme.colors.muted, spacing: 1 });
    text(ctx, metric.value, { x: x + 18, y: y + 34, w: cardW - 36, h: 44, size: cols === 3 ? theme.type.h2 : theme.type.h1, kind: "heading", bold: true });
    text(ctx, [metric.delta, metric.note].filter(Boolean).join(" · "), {
      x: x + 18,
      y: y + cardH - 34,
      w: cardW - 36,
      h: 24,
      size: theme.type.caption + 1,
      color: theme.colors.muted,
    });
  });
  if (content.footnote) text(ctx, content.footnote, { x: m, y: 466, w: 820, h: 22, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
}

function renderProblemSolution(ctx: Ctx, content: SlideContent) {
  renderTwoColumn(ctx, { ...content, columns: content.columns?.slice(0, 2) });
  const { theme, pptx, slide } = ctx;
  slide.addShape(pptx.ShapeType.rightArrow, {
    x: 480 * PX - 16 * PX,
    y: 324 * PX,
    w: 32 * PX,
    h: 26 * PX,
    fill: { color: hex(theme.colors.accent) },
    line: { color: hex(theme.colors.accent), width: 0 },
  });
}

function renderCaseStudy(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const m = theme.spacing.margin;
  panel(ctx, { x: m, y: 196, w: 520, h: 286, fill: theme.colors.surface, line: theme.colors.line });
  text(ctx, content.subtitle ?? "", { x: m + 22, y: 216, w: 476, h: 52, size: theme.type.small, italic: true, color: theme.colors.muted });
  bulletLines(ctx, content.bullets ?? [], m + 22, content.subtitle ? 272 : 216, 476, 190);
  const metrics = content.metrics?.slice(0, 2) ?? [];
  metrics.forEach((metric, index) => {
    const y = 196 + index * 150;
    panel(ctx, { x: m + 544, y, w: 960 - m - (m + 544), h: 136, fill: index === 0 ? theme.colors.primary : theme.colors.surfaceAlt, radius: theme.spacing.radius });
    text(ctx, metric.value, {
      x: m + 566,
      y: y + 20,
      w: 960 - m * 2 - 580,
      h: 48,
      size: theme.type.h1,
      kind: "heading",
      bold: true,
      color: index === 0 ? theme.colors.onPrimary : theme.colors.ink,
    });
    text(ctx, metric.label, {
      x: m + 566,
      y: y + 74,
      w: 960 - m * 2 - 580,
      h: 40,
      size: theme.type.small,
      color: index === 0 ? theme.colors.onPrimary : theme.colors.muted,
    });
  });
  if (content.footnote) text(ctx, content.footnote, { x: m, y: 490, w: 840, h: 20, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
}

function renderQuote(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const m = theme.spacing.margin;
  if (!ctx.backdrop) panel(ctx, { x: 0, y: 0, w: 960, h: 540, fill: theme.colors.surfaceAlt, radius: 0 });
  text(ctx, "“", { x: m, y: 100, w: 120, h: 120, size: 110, kind: "heading", color: theme.colors.accent });
  text(ctx, content.quote?.text ?? content.body ?? "", {
    x: m + 50,
    y: 178,
    w: 960 - m * 2 - 100,
    h: 180,
    size: theme.type.h1,
    kind: "heading",
    color: theme.colors.ink,
  });
  if (content.quote?.attribution) {
    text(ctx, `— ${content.quote.attribution}`, { x: m + 50, y: 374, w: 720, h: 30, size: theme.type.body, color: theme.colors.muted });
  }
  if (content.footnote) text(ctx, content.footnote, { x: m + 50, y: 452, w: 720, h: 24, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
}

function renderImageFocus(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const m = theme.spacing.margin;
  panel(ctx, { x: 0, y: 0, w: 560, h: 540, fill: theme.colors.primary, radius: 0 });
  if (content.image?.dataUrl || content.image?.assetId) {
    renderImageBlock(ctx, content, { x: 40, y: 60, w: 480, h: 380 });
  } else {
    panel(ctx, { x: 40, y: 60, w: 480, h: 380, fill: theme.colors.accent, radius: theme.spacing.radius, transparency: 82 });
  }
  if (!content.image?.dataUrl && !content.image?.assetId) {
    text(ctx, (content.image?.prompt ?? content.eyebrow ?? "Visual").toUpperCase(), {
      x: 64,
      y: 200,
      w: 432,
      h: 120,
      size: theme.type.h1,
      kind: "heading",
      color: theme.colors.onPrimary,
    });
  }
  if (content.image?.caption) text(ctx, content.image.caption, { x: 64, y: 330, w: 432, h: 60, size: theme.type.small, color: theme.colors.onPrimary });
  text(ctx, content.title, { x: 620, y: 150, w: 960 - m - 620, h: 140, size: theme.type.h1, kind: "heading", bold: true });
  if (content.body) text(ctx, content.body, { x: 620, y: 300, w: 960 - m - 620, h: 140, size: theme.type.body, color: theme.colors.muted });
}

function renderCode(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const m = theme.spacing.margin;
  panel(ctx, { x: m, y: 190, w: 560, h: 292, fill: "#0B1219", radius: theme.spacing.radius });
  chip(ctx, content.code?.language ?? "text", m + 20, 208, { fill: "#1E2A36", color: theme.colors.accent });
  text(ctx, truncate(content.code?.content ?? "", 900), {
    x: m + 20,
    y: 240,
    w: 520,
    h: 210,
    size: 10.5,
    kind: "mono",
    color: "#E6EDF3",
  });
  bulletLines(ctx, content.bullets ?? [], m + 588, 196, 960 - m * 2 - 588, 200, { size: theme.type.small });
  if (content.code?.caption) text(ctx, content.code.caption, { x: m + 588, y: 402, w: 960 - m * 2 - 588, h: 40, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
  if (content.footnote) text(ctx, content.footnote, { x: m, y: 494, w: 840, h: 18, size: theme.type.caption, color: theme.colors.muted });
}

function renderMath(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const m = theme.spacing.margin;
  panel(ctx, { x: m, y: 198, w: 960 - m * 2, h: 120, fill: theme.colors.surfaceAlt, radius: theme.spacing.radius });
  text(ctx, content.formula?.expression ?? "", {
    x: m + 24,
    y: 222,
    w: 960 - m * 2 - 48,
    h: 72,
    size: theme.type.h1,
    kind: "heading",
    align: "center",
    valign: "middle",
  });
  text(ctx, content.formula?.explanation ?? content.body ?? "", { x: m, y: 334, w: 560, h: 100, size: theme.type.body, color: theme.colors.muted });
  const terms = content.formula?.terms ?? [];
  terms.slice(0, 4).forEach((term, index) => {
    const y = 338 + index * 36;
    text(ctx, term.symbol, { x: m + 580, y, w: 60, h: 28, size: theme.type.body, bold: true, color: theme.colors.accent });
    text(ctx, term.meaning, { x: m + 644, y, w: 960 - m * 2 - 644, h: 28, size: theme.type.small, color: theme.colors.muted });
  });
}

function renderFindings(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const m = theme.spacing.margin;
  const findings = content.findings?.slice(0, 4) ?? [];
  if (content.subtitle) {
    text(ctx, content.subtitle, { x: m, y: 186, w: 960 - m * 2, h: 34, size: theme.type.small, color: theme.colors.muted });
  }
  const startY = content.subtitle ? 222 : 194;
  const footnoteBand = content.footnote ? 34 : 0;
  const available = 500 - footnoteBand - startY;
  const rowH = findings.length ? Math.max(38, Math.min(84, available / findings.length - 6)) : 56;
  // A confidence level or a locator has a column only when the slide has one.
  const left = findings.some((finding) => finding.confidence) ? 86 : 18;
  const right = findings.some((finding) => finding.evidence) ? 214 : 18;
  findings.forEach((finding, index) => {
    const y = startY + index * (rowH + 6);
    panel(ctx, { x: m, y, w: 960 - m * 2, h: rowH, fill: index % 2 === 0 ? theme.colors.surface : theme.colors.surfaceAlt, line: theme.colors.line });
    const confidenceColor = finding.confidence === "high" ? theme.colors.positive : finding.confidence === "low" ? theme.colors.negative : theme.colors.accent;
    if (finding.confidence) chip(ctx, finding.confidence, m + 12, y + 10, { fill: confidenceColor, color: theme.mode === "dark" ? theme.colors.bg : "#FFFFFF", w: 62 });
    text(ctx, finding.finding, { x: m + left, y: y + 6, w: 960 - m * 2 - left - right, h: rowH - 12, size: theme.type.body, valign: "middle" });
    if (finding.evidence) text(ctx, finding.evidence, { x: m + 758, y: y + 12, w: 960 - m * 2 - 770, h: rowH - 20, size: theme.type.caption, color: theme.colors.muted, align: "right" });
  });
  if (content.footnote) {
    const rowsBottom = startY + findings.length * (rowH + 6);
    text(ctx, content.footnote, { x: m, y: Math.max(468, rowsBottom + 2), w: 860, h: 20, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
  }
}

function renderBeforeAfter(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const m = theme.spacing.margin;
  const comparison = content.comparison;
  const panels = [
    { label: comparison?.beforeLabel ?? "Before", points: comparison?.before ?? [], fill: theme.colors.surfaceAlt, accent: theme.colors.muted },
    { label: comparison?.afterLabel ?? "After", points: comparison?.after ?? [], fill: theme.colors.surface, accent: theme.colors.accent },
  ];
  const colW = (960 - m * 2 - 40) / 2;
  panels.forEach((item, index) => {
    const x = m + index * (colW + 40);
    panel(ctx, { x, y: 196, w: colW, h: 286, fill: item.fill, line: theme.colors.line });
    panel(ctx, { x, y: 196, w: colW, h: 5, fill: item.accent, radius: 0 });
    text(ctx, item.label.toUpperCase(), { x: x + 22, y: 214, w: colW - 44, h: 20, size: 9, bold: true, spacing: 1.2, color: item.accent });
    bulletLines(ctx, item.points.slice(0, 4), x + 22, 246, colW - 44, 220);
  });
  if (content.footnote) text(ctx, content.footnote, { x: m, y: 492, w: 840, h: 20, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
}

function renderProductShowcase(ctx: Ctx, content: SlideContent) {
  renderCards(ctx, content);
}

function renderConclusion(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const m = theme.spacing.margin;
  const cards = content.cards?.slice(0, 3) ?? [];
  const cardW = (960 - m * 2 - 32) / Math.max(cards.length, 1);
  cards.forEach((card, index) => {
    const x = m + index * (cardW + 16);
    panel(ctx, { x, y: 196, w: cardW, h: 168, fill: index === 0 ? theme.colors.primary : theme.colors.surface, line: theme.colors.line });
    text(ctx, card.icon ?? String(index + 1), {
      x: x + 18,
      y: 212,
      w: 32,
      h: 24,
      size: 13,
      bold: true,
      color: index === 0 ? theme.colors.onPrimary : theme.colors.accent,
    });
    text(ctx, card.title, {
      x: x + 18,
      y: 240,
      w: cardW - 36,
      h: 28,
      size: theme.type.h2,
      kind: "heading",
      bold: true,
      color: index === 0 ? theme.colors.onPrimary : theme.colors.ink,
    });
    text(ctx, card.body, {
      x: x + 18,
      y: 272,
      w: cardW - 36,
      h: 80,
      size: theme.type.small,
      color: index === 0 ? theme.colors.onPrimary : theme.colors.muted,
    });
  });
  // Without cards the takeaways ARE the slide: large lines from the top, not body-size lines under an empty band.
  if (cards.length) bulletLines(ctx, content.bullets ?? [], m, 384, 960 - m * 2, 100);
  else bulletLines(ctx, content.bullets ?? [], m, 206, 960 - m * 2, 250, { size: conclusionBulletSize(content) });
  if (content.footnote) text(ctx, content.footnote, { x: m, y: 486, w: 840, h: 20, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
}

function renderReferences(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const m = theme.spacing.margin;
  if (content.subtitle) text(ctx, content.subtitle, { x: m, y: 186, w: 840, h: 30, size: theme.type.small, color: theme.colors.muted });
  const references = content.references?.slice(0, 7) ?? [];
  references.forEach((reference, index) => {
    const y = 226 + index * 34;
    text(ctx, `[${index + 1}]`, { x: m, y, w: 34, h: 24, size: theme.type.small, bold: true, color: theme.colors.accent });
    text(ctx, reference.label, { x: m + 40, y, w: 520, h: 24, size: theme.type.small, color: theme.colors.ink });
    text(ctx, [reference.locator, reference.detail].filter(Boolean).join(" · "), {
      x: m + 566,
      y,
      w: 960 - m * 2 - 566,
      h: 32, // a long URL takes three lines; at 24 it ran past its box even at the 8.5pt floor
      size: theme.type.caption + 1,
      color: theme.colors.muted,
    });
  });
  if (content.footnote) text(ctx, content.footnote, { x: m, y: 490, w: 860, h: 22, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
}

function renderQa(ctx: Ctx, content: SlideContent) {
  const { theme } = ctx;
  const m = theme.spacing.margin;
  if (!ctx.backdrop) panel(ctx, { x: 0, y: 0, w: 960, h: 540, fill: theme.colors.bg, radius: 0 });
  // The band carries the closing line; without one it was an empty bar that read as a missing element.
  if (content.body?.trim()) panel(ctx, { x: 0, y: 420, w: 960, h: 120, fill: theme.colors.primary, radius: 0 });
  text(ctx, (content.eyebrow ?? "Q&A").toUpperCase(), { x: m, y: 120, w: 700, h: 20, size: 10, bold: true, spacing: 2, color: theme.colors.accent });
  text(ctx, content.title, { x: m, y: 154, w: 820, h: 100, size: theme.type.display * 0.82, kind: "heading", bold: true });
  if (content.subtitle) text(ctx, content.subtitle, { x: m, y: 262, w: 760, h: 42, size: theme.type.h2, color: theme.colors.muted });
  // Without the band the questions may use the space down to the footer: in 96 px, three questions shrank to ~9 pt above
  // an empty half slide (rendered check, 2026-12-13).
  bulletLines(ctx, content.bullets ?? [], m, 316, 780, content.body?.trim() ? 96 : 150, { size: theme.type.body, color: theme.colors.ink });
  text(ctx, content.body ?? "", { x: m, y: 444, w: 960 - m * 2, h: 64, size: theme.type.small, color: theme.colors.onPrimary });
}


const TONE_FILL: Record<string, "primary" | "accent" | "surface" | "surfaceAlt"> = {
  primary: "primary",
  accent: "accent",
  muted: "surfaceAlt",
  surface: "surface",
};

/**
 * Image diagram (Mermaid the native parser could not express): one embedded picture, NOT editable shapes.
 * A missing or unrenderable picture degrades to a labelled placeholder plus a warning; it never throws.
 */
function renderDiagramPicture(ctx: Ctx, content: SlideContent, diagram: NonNullable<ReturnType<typeof readDiagram>>, image: BuildSlide["diagramImage"]) {
  const { theme, slide } = ctx;
  const m = theme.spacing.margin;
  const box = { x: m, y: 196, w: 960 - m * 2, h: 292 };
  panel(ctx, { ...box, fill: theme.colors.surface, line: theme.colors.line, role: "diagram-image-frame" });
  if (image && "dataUrl" in image && image.dataUrl && typeof slide.addImage === "function") {
    slide.addImage({ data: image.dataUrl.replace(/^data:/, ""), ...sourceSize({ x: box.x + 6, y: box.y + 6, w: box.w - 12, h: box.h - 12 }, 1760, 600), altText: image.alt ?? diagram.title, sizing: { type: "contain", w: (box.w - 12) * PX, h: (box.h - 12) * PX } });
    ctx.record?.push({ kind: "panel", ...box, fill: theme.colors.surface, role: "diagram-image" });
  } else {
    const reason = image && "error" in image ? image.error : "No picture was supplied for this diagram.";
    ctx.warnings?.push(`A diagram picture could not be embedded (${reason}) — a placeholder was exported instead.`);
    ctx.record?.push({ kind: "panel", ...box, fill: theme.colors.surfaceAlt, role: "diagram-image-placeholder" });
    text(ctx, "Diagram picture unavailable — re-create it from its Mermaid source in the studio.", { x: box.x + 16, y: box.y + box.h / 2 - 12, w: box.w - 32, h: 24, size: 10, align: "center", color: theme.colors.muted });
  }
  if (diagram.caption ?? content.footnote) {
    text(ctx, diagram.caption ?? content.footnote ?? "", { x: m, y: 496, w: 960 - m * 2, h: 18, size: theme.type.caption + 1, italic: true, color: theme.colors.muted });
  }
}

/** Diagram → native PowerPoint shapes and arrows. Not an image: every node stays editable. */
function renderDiagram(ctx: Ctx, content: SlideContent, source?: BuildSlide) {
  const { theme, slide, pptx } = ctx;
  const diagram = readDiagram(content.diagram);
  if (!diagram) return;
  if (diagram.render === "image") {
    renderDiagramPicture(ctx, content, diagram, source?.diagramImage ?? null);
    return;
  }
  const m = theme.spacing.margin;
  const width = 960 - m * 2;
  const height = 292;
  const top = 196;
  const layout = layoutDiagram({ spec: diagram, width, height });

  // connectors first, so node fills sit on top of the arrow tails
  for (const link of layout.links) {
    // One native line per path segment (waypoints → several). Only the last carries the arrowhead.
    // OOXML extents must be non-negative: direction is expressed with flipH / flipV instead.
    link.path.slice(0, -1).forEach((start, index) => {
      const end = link.path[index + 1];
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const last = index === link.path.length - 2;
      slide.addShape(pptx.ShapeType.line, {
        x: (m + Math.min(start.x, end.x)) * PX,
        y: (top + Math.min(start.y, end.y)) * PX,
        w: Math.abs(dx) * PX,
        h: Math.abs(dy) * PX,
        flipH: dx < 0,
        flipV: dy < 0,
        line: {
          color: hex(theme.colors.muted),
          width: 1.25,
          ...(last ? { endArrowType: "triangle" as const } : {}),
          dashType: link.style === "dashed" ? "dash" : "solid",
        },
      });
    });
    ctx.record?.push({
      kind: "line",
      x: m + Math.min(...link.path.map((point) => point.x)),
      y: top + Math.min(...link.path.map((point) => point.y)),
      w: Math.abs(Math.max(...link.path.map((point) => point.x)) - Math.min(...link.path.map((point) => point.x))) || 1,
      h: Math.abs(Math.max(...link.path.map((point) => point.y)) - Math.min(...link.path.map((point) => point.y))) || 1,
      line: theme.colors.muted,
      role: "diagram-connector",
    });
    if (link.label) {
      text(ctx, link.label, {
        x: m + link.mid.x - 40,
        y: top + link.mid.y - 9,
        w: 80,
        h: 18,
        size: 8.5,
        align: "center",
        color: theme.colors.muted,
      });
    }
  }

  ctx.record?.push({ kind: "panel", x: m, y: top, w: width, h: height, fill: theme.colors.surface, role: `diagram:${diagram.type}` });
  for (const box of layout.boxes) {
    const fill =
      box.tone === "primary" ? theme.colors.primary : box.tone === "accent" ? theme.colors.accent : box.tone === "muted" ? theme.colors.surfaceAlt : theme.colors.surface;
    const ink = box.tone === "primary" || box.tone === "accent" ? theme.colors.onPrimary : theme.colors.ink;
    // Ellipses and diamonds are drawn as their own shape. (Previously a square panel was drawn first and its corners
    // poked out from behind them; the geometry record is kept so validation still sees the node's bounding box.)
    if (box.shape === "ellipse" || box.shape === "diamond") {
      ctx.record?.push({ kind: "panel", x: m + box.x, y: top + box.y, w: box.w, h: box.h, fill, line: theme.colors.line, role: "diagram-node" });
    } else {
      panel(ctx, { x: m + box.x, y: top + box.y, w: box.w, h: box.h, fill, line: theme.colors.line, radius: theme.spacing.radius, role: "diagram-node" });
    }
    if (box.shape === "ellipse" || box.shape === "diamond") {
      slide.addShape(box.shape === "ellipse" ? pptx.ShapeType.ellipse : pptx.ShapeType.diamond, {
        x: (m + box.x) * PX,
        y: (top + box.y) * PX,
        w: box.w * PX,
        h: box.h * PX,
        fill: { color: hex(fill) },
        line: { color: hex(theme.colors.line), width: 0.75 },
      });
    }
    text(ctx, box.lines.join("\n"), {
      x: m + box.x + 6,
      y: top + box.y + 6,
      w: box.w - 12,
      h: box.h - 12,
      size: box.fontSize,
      align: "center",
      valign: "middle",
      bold: box.tone === "primary" || box.tone === "accent",
      color: ink,
    });
  }

  if (diagram.caption ?? content.footnote) {
    text(ctx, diagram.caption ?? content.footnote ?? "", {
      x: m,
      y: 496,
      w: 960 - m * 2,
      h: 18,
      size: theme.type.caption + 1,
      italic: true,
      color: theme.colors.muted,
    });
  }
}

/** Image → embedded picture (base64 data when available so the PPTX is self-contained). */
function renderImageBlock(ctx: Ctx, content: SlideContent, box: { x: number; y: number; w: number; h: number }) {
  const { theme, slide } = ctx;
  const image = content.image;
  const data = image?.dataUrl?.startsWith("data:") ? image.dataUrl : undefined;
  if (data) {
    const [meta, base64] = data.split(",");
    const mime = meta?.match(/data:([^;]+)/)?.[1] ?? "image/png";
    try {
      slide.addImage({ data: `${mime};base64,${base64}`, ...sourceSize(box, image?.naturalWidth, image?.naturalHeight), ...(image?.alt ? { altText: image.alt } : {}), sizing: { type: image?.fit === "contain" ? "contain" : "cover", w: box.w * PX, h: box.h * PX } });
    } catch {
      panel(ctx, { ...box, fill: theme.colors.surfaceAlt, role: "image-placeholder" });
    }
    ctx.record?.push({ kind: "panel", ...box, fill: theme.colors.surfaceAlt, role: "image" });
    return;
  }
  panel(ctx, { ...box, fill: theme.colors.surfaceAlt, line: theme.colors.line, role: "image-placeholder" });
  ctx.record?.push({ kind: "panel", ...box, fill: theme.colors.surfaceAlt, role: "image-placeholder" });
  text(ctx, image?.alt ?? "Image slot", { x: box.x + 12, y: box.y + box.h / 2 - 10, w: box.w - 24, h: 20, size: 9.5, align: "center", color: theme.colors.muted });
  if (image?.credit) {
    text(ctx, `© ${image.credit} · ${image.licence ?? ""}`, { x: box.x + 8, y: box.y + box.h - 18, w: box.w - 16, h: 14, size: 7.5, color: theme.colors.muted, align: "right" });
  }
}

/**
 * pptxgenjs computes `cover`/`contain` from the w/h given to addImage (treated as the picture's own size) versus the box in
 * `sizing`. Passing the box for both makes the ratios equal, so nothing is cropped and the picture is STRETCHED. Giving it the
 * bitmap's real aspect ratio (at the box's width) lets it compute a proper crop/letterbox. Without a known size, behaviour is unchanged.
 */
function sourceSize(box: { x: number; y: number; w: number; h: number }, pxW?: number, pxH?: number) {
  const inches = toInches(box);
  if (!pxW || !pxH) return inches;
  return { x: inches.x, y: inches.y, w: inches.w, h: (inches.w * pxH) / pxW };
}

function toInches(box: { x: number; y: number; w: number; h: number }) {
  return { x: box.x * PX, y: box.y * PX, w: box.w * PX, h: box.h * PX };
}

/** Scene path (design px, absolute) → pptxgenjs custom-geometry points (inches, relative to the shape's box). */
function scenePoints(d: PathCmd[], origin: { x: number; y: number }): NonNullable<PptxGenJS.ShapeProps["points"]> {
  const px = (value: number, base: number) => Math.max(0, (value - base) * PX);
  const points: NonNullable<PptxGenJS.ShapeProps["points"]> = [];
  for (const cmd of d) {
    if (cmd[0] === "M") points.push({ x: px(cmd[1], origin.x), y: px(cmd[2], origin.y), moveTo: true });
    else if (cmd[0] === "L") points.push({ x: px(cmd[1], origin.x), y: px(cmd[2], origin.y) });
    else if (cmd[0] === "C") points.push({ x: px(cmd[5], origin.x), y: px(cmd[6], origin.y), curve: { type: "cubic", x1: px(cmd[1], origin.x), y1: px(cmd[2], origin.y), x2: px(cmd[3], origin.x), y2: px(cmd[4], origin.y) } });
    else points.push({ close: true });
  }
  return points;
}

function scenePath(ctx: Ctx, d: PathCmd[], paint: { fill?: string; opacity?: number; stroke?: string; strokeWidth?: number; dash?: boolean }) {
  const bounds = pathBounds(d);
  if (bounds.w <= 0 && bounds.h <= 0) return;
  const box = { x: bounds.x, y: bounds.y, w: Math.max(bounds.w, 0.5), h: Math.max(bounds.h, 0.5) };
  // pptxgenjs supports "custGeom" at runtime (ShapeType.custGeom) but its typings omit the member.
  ctx.slide.addShape("custGeom" as PptxGenJS.ShapeType, {
    ...toInches(box),
    points: scenePoints(d, box),
    fill: paint.fill ? { color: hex(paint.fill), transparency: Math.round((1 - (paint.opacity ?? 1)) * 100) } : { color: "FFFFFF", transparency: 100 },
    line: paint.stroke ? { color: hex(paint.stroke), width: paint.strokeWidth ?? 1, dashType: paint.dash ? "dash" : "solid" } : { color: hex(paint.fill ?? "#FFFFFF"), width: 0, transparency: 100 },
  });
}

/**
 * Visual layouts (cycle, funnel, Venn, SWOT, big number, split screen, …): the same scene the canvas draws, written as
 * native shapes, custom-geometry paths and text frames — every part stays editable in PowerPoint and is recorded for QA.
 */
function renderScene(ctx: Ctx, slide: BuildSlide, content: SlideContent) {
  const { theme } = ctx;
  const scene = buildScene({ layout: String(slide.layout), title: slide.title || content.title, eyebrow: content.eyebrow ?? slide.eyebrow, content, theme, page: ctx.page, total: ctx.total, deckTitle: ctx.deckTitle, chrome: false });
  if (!scene) return renderBullets(ctx, content);
  for (const node of scene.nodes) {
    switch (node.kind) {
      case "rect": {
        const opacity = node.opacity ?? 1;
        const solid = node.fill ? (opacity < 1 ? blend(node.fill, theme.colors.bg, opacity) : node.fill) : undefined;
        if (solid) ctx.record?.push({ kind: "panel", x: node.x, y: node.y, w: node.w, h: node.h, fill: solid, line: node.stroke, role: node.role ?? "scene" });
        const radius = node.radius ?? 0;
        ctx.slide.addShape(radius > 0 ? ctx.pptx.ShapeType.roundRect : ctx.pptx.ShapeType.rect, {
          ...toInches(node),
          rectRadius: radius > 0 ? Math.min(0.5, radius / Math.max(1, Math.min(node.w, node.h))) : undefined,
          fill: node.fill ? { color: hex(node.fill), transparency: Math.round((1 - opacity) * 100) } : { color: "FFFFFF", transparency: 100 },
          line: node.stroke ? { color: hex(node.stroke), width: node.strokeWidth ?? 0.75, dashType: node.dash ? "dash" : "solid" } : { color: hex(node.fill ?? "#FFFFFF"), width: 0, transparency: 100 },
        });
        break;
      }
      case "ellipse":
        ctx.slide.addShape(ctx.pptx.ShapeType.ellipse, {
          ...toInches(node),
          fill: node.fill ? { color: hex(node.fill), transparency: Math.round((1 - (node.opacity ?? 1)) * 100) } : { color: "FFFFFF", transparency: 100 },
          line: node.stroke ? { color: hex(node.stroke), width: node.strokeWidth ?? 0.75, dashType: node.dash ? "dash" : "solid" } : { color: hex(node.fill ?? "#FFFFFF"), width: 0, transparency: 100 },
        });
        break;
      case "path":
        scenePath(ctx, node.d, node);
        break;
      case "line": {
        const dx = node.x2 - node.x1;
        const dy = node.y2 - node.y1;
        ctx.record?.push({ kind: "line", x: Math.min(node.x1, node.x2), y: Math.min(node.y1, node.y2), w: Math.max(1, Math.abs(dx)), h: Math.max(1, Math.abs(dy)), line: node.color });
        ctx.slide.addShape(ctx.pptx.ShapeType.line, {
          x: Math.min(node.x1, node.x2) * PX,
          y: Math.min(node.y1, node.y2) * PX,
          w: Math.abs(dx) * PX,
          h: Math.abs(dy) * PX,
          flipH: dx < 0,
          flipV: dy < 0,
          line: { color: hex(node.color), width: node.width ?? 1, dashType: node.dash ? "dash" : "solid" },
        });
        break;
      }
      case "icon":
        // One custom-geometry shape per icon: a recolourable vector, not a picture.
        scenePath(ctx, iconPath(node.name, node.x, node.y, node.size), { stroke: node.color, strokeWidth: iconStroke(node.size) * 0.75 });
        break;
      case "image":
        renderImageBlock(ctx, content, node);
        break;
      case "text":
        text(ctx, node.upper ? node.text.toUpperCase() : node.text, {
          x: node.x,
          y: node.y,
          w: node.w,
          h: node.h,
          size: node.asked,
          color: node.color,
          bold: node.bold,
          italic: node.italic,
          align: node.align,
          valign: node.valign,
          kind: node.font,
          spacing: node.spacing,
        });
        break;
    }
  }
}

function renderLayout(ctx: Ctx, slide: BuildSlide, index: number) {
  const content: SlideContent = { ...(slide.content ?? { title: slide.title }) };
  if (slide.imageData) {
    content.image = { ...(content.image ?? {}), dataUrl: slide.imageData.dataUrl, credit: slide.imageData.credit, licence: slide.imageData.licence, alt: slide.imageData.alt, naturalWidth: slide.imageData.width, naturalHeight: slide.imageData.height };
  }
  const layout = slide.layout as LayoutId;
  const scene = isSceneLayout(layout) ? SCENE_SPECS[layout] : null;
  const titled = scene ? scene.titled : !["title", "section", "quote", "qa", "image-focus"].includes(layout);
  panel(ctx, { x: 0, y: 0, w: 960, h: 540, fill: ctx.theme.colors.bg, radius: 0 });
  if (slide.backgroundData?.dataUrl && typeof ctx.slide.addImage === "function") {
    // Background picture, then a veil in the theme's background colour so text keeps its contrast (mirrors the canvas).
    const [meta, base64] = slide.backgroundData.dataUrl.split(",");
    const mime = meta?.match(/data:([^;]+)/)?.[1] ?? "image/jpeg";
    try {
      ctx.slide.addImage({ data: `${mime};base64,${base64}`, x: 0, y: 0, w: 960 * PX, h: 540 * PX, altText: slide.backgroundData.alt ?? "Background picture" });
      const opacity = Math.min(0.9, Math.max(0.1, slide.backgroundData.opacity));
      panel(ctx, { x: 0, y: 0, w: 960, h: 540, fill: ctx.theme.colors.bg, radius: 0, transparency: Math.round(opacity * 100), role: "background-veil" });
      ctx.backdrop = true;
    } catch {
      ctx.warnings?.push(`Slide ${index + 1}: the background picture could not be embedded; the plain background was kept.`);
    }
  }
  decoration(ctx, ctx.theme.chrome.decoration);
  if (titled) {
    header(ctx, content.eyebrow ?? slide.eyebrow, slide.title || content.title);
    footer(ctx);
  }
  if (scene) {
    renderScene(ctx, slide, content);
    return;
  }
  switch (layout) {
    case "title":
      renderTitle(ctx, content);
      break;
    case "section":
      renderSection(ctx, content, index + 1);
      break;
    case "agenda":
      renderAgenda(ctx, content);
      break;
    case "bullets":
      renderBullets(ctx, content);
      break;
    case "two-column":
      renderTwoColumn(ctx, content);
      break;
    case "cards":
      renderCards(ctx, content);
      break;
    case "timeline":
      renderTimeline(ctx, content);
      break;
    case "process":
      renderProcess(ctx, content);
      break;
    case "architecture":
      renderArchitecture(ctx, content);
      break;
    case "org-chart":
      renderOrgChart(ctx, content);
      break;
    case "chart":
      renderChart(ctx, content);
      break;
    case "table":
      renderTable(ctx, content);
      break;
    case "kpi":
      renderKpi(ctx, content);
      break;
    case "problem-solution":
      renderProblemSolution(ctx, content);
      break;
    case "case-study":
      renderCaseStudy(ctx, content);
      break;
    case "quote":
      renderQuote(ctx, content);
      break;
    case "image-focus":
      renderImageFocus(ctx, content);
      break;
    case "diagram":
      renderDiagram(ctx, content, slide);
      break;
    case "code":
      renderCode(ctx, content);
      break;
    case "math":
      renderMath(ctx, content);
      break;
    case "research-findings":
      renderFindings(ctx, content);
      break;
    case "before-after":
      renderBeforeAfter(ctx, content);
      break;
    case "product-showcase":
      renderProductShowcase(ctx, content);
      break;
    case "conclusion":
      renderConclusion(ctx, content);
      break;
    case "references":
      renderReferences(ctx, content);
      break;
    case "qa":
      renderQa(ctx, content);
      break;
    default:
      renderBullets(ctx, content);
      break;
  }
}

export async function buildPptx(input: {
  title: string;
  slides: BuildSlide[];
  theme: ThemeTokens;
  author?: string;
}): Promise<BuildResult> {
  // Custom templates only (no-ops for every built-in): safe-font swap for PowerPoint, then per-layout variants per slide.
  const baseTheme = applyExportSettings(input.theme);
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = input.title;
  pptx.author = input.author ?? "SlideForge AI";
  pptx.company = "SlideForge AI";
  pptx.subject = "AI-generated presentation with editable native elements";
  pptx.theme = {
    headFontFace: font(baseTheme, "heading"),
    bodyFontFace: font(baseTheme, "body"),
  } as PptxGenJS.ThemeProps;

  const warnings: string[] = [];
  const engineNotes = [
    "Text frames, shapes, tables and charts are native PowerPoint elements (no flattened slide images).",
    "Charts are built from numeric arrays only; values are passed through untouched.",
  ];
  const total = input.slides.length;
  const nativeDiagrams: number[] = [];
  const pictureDiagrams: number[] = [];

  input.slides.forEach((slideSpec, index) => {
    const slideDiagram = readDiagram(slideSpec.content?.diagram);
    if (slideDiagram && slideSpec.layout === "diagram") (slideDiagram.render === "image" ? pictureDiagrams : nativeDiagrams).push(index + 1);
    const theme = applyLayoutVariant(baseTheme, String(slideSpec.layout));
    const slide = pptx.addSlide();
    slide.background = { color: hex(theme.colors.bg) };
    const ctx: Ctx = {
      pptx,
      slide,
      theme,
      page: index + 1,
      total,
      deckTitle: input.title,
      warnings,
    };
    try {
      renderLayout(ctx, slideSpec, index);
    } catch (error) {
      warnings.push(
        `Slide ${index + 1} (${slideSpec.layout}) fell back to the universal text layout: ${error instanceof Error ? error.message : "unknown renderer error"}`,
      );
      panel(ctx, { x: 0, y: 0, w: 960, h: 540, fill: theme.colors.bg, radius: 0 });
      header(ctx, slideSpec.content.eyebrow, slideSpec.title);
      footer(ctx);
      bulletLines(ctx, slideSpec.content.bullets ?? [slideSpec.content.body ?? ""], theme.spacing.margin, 200, 700, 260);
    }
    // No speaker notes: the user does not want them in the exported file.
  });

  if (pictureDiagrams.length) {
    engineNotes.push(`Diagram on slide${pictureDiagrams.length > 1 ? "s" : ""} ${pictureDiagrams.join(", ")} exported as a picture (rendered from Mermaid), not editable shapes.`);
  }
  if (nativeDiagrams.length) {
    engineNotes.push(`Diagram on slide${nativeDiagrams.length > 1 ? "s" : ""} ${nativeDiagrams.join(", ")} exported as native, editable PowerPoint shapes and arrows.`);
  }

  const raw = await pptx.write({ outputType: "nodebuffer" });
  const buffer = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as ArrayBuffer);
  return {
    buffer,
    bytes: buffer.byteLength,
    slideCount: total,
    warnings,
    engineNotes,
    nativeDiagrams,
    pictureDiagrams,
  };
}

export const PPTX_CANVAS = { width: W, height: H };

/**
 * Produces the geometry that the exporter will actually write, without writing a file.
 * Same render functions, same fitted font sizes — so validation cannot drift from the artifact.
 */
export function recordSlideGeometry(slideSpec: BuildSlide, baseTheme: ThemeTokens, page = 1, total = 1, deckTitle = "Deck"): SlideGeometry {
  // Same per-layout resolution as the real build, so QA measures what is actually exported (same object for built-ins).
  const theme = applyLayoutVariant(applyExportSettings(baseTheme), String(slideSpec.layout));
  const record: RecordedBox[] = [];
  const stubPptx = { ShapeType: {}, ChartType: {} } as unknown as PptxGenJS;
  const stubSlide = {
    addText: () => stubSlide,
    addShape: () => stubSlide,
    addTable: () => stubSlide,
    addChart: () => stubSlide,
    background: {},
  } as unknown as PptxGenJS.Slide;
  const ctx: Ctx = { pptx: stubPptx, slide: stubSlide, theme, page, total, deckTitle, record };
  try {
    renderLayout(ctx, slideSpec, page - 1);
  } catch {
    record.push({ kind: "text", x: theme.spacing.margin, y: 200, w: 700, h: 60, text: slideSpec.title, role: "fallback" });
  }
  return { layout: String(slideSpec.layout), title: slideSpec.title, page, boxes: record };
}
