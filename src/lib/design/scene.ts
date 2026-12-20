/**
 * Scene model for the visual layouts (cycle, funnel, pyramid, Venn, SWOT, mind map, big number, split screen, …).
 *
 * A scene is a flat list of positioned primitives in the 960 × 540 design space that BOTH renderers share:
 *  - the browser canvas (SlideCanvas → SceneView) draws each node as its own element (click-to-edit text included);
 *  - the PowerPoint exporter (pptx/build.ts → renderScene) writes each node as a native, editable shape or text frame.
 * Because geometry and fitted font sizes are computed once, here, the canvas shows exactly what the PPTX will contain.
 *
 * Pure module (no React, no pptxgenjs): safe for client and server bundles.
 */
import type { ThemeTokens } from "@/lib/types";
import { estimateTextHeight, LINE_BREAKS, MEASURED_SAFETY, wordWidthEm } from "@/lib/text";

export const SLIDE_W = 960;
export const SLIDE_H = 540;

/** Where an edited piece of text lives in the slide content: ["cards", 0, "title"], ["bullets", 2], … */
export type EditPath = (string | number)[];

export type PathCmd = ["M", number, number] | ["L", number, number] | ["C", number, number, number, number, number, number] | ["Z"];

type Paint = {
  fill?: string;
  /** 0–1. Applied to the fill only. */
  opacity?: number;
  stroke?: string;
  strokeWidth?: number;
  dash?: boolean;
};

export type SceneRect = { kind: "rect"; x: number; y: number; w: number; h: number; radius?: number; role?: string; chrome?: boolean } & Paint;
export type SceneEllipse = { kind: "ellipse"; x: number; y: number; w: number; h: number; role?: string } & Paint;
export type ScenePath = { kind: "path"; d: PathCmd[]; role?: string } & Paint;
export type SceneLine = { kind: "line"; x1: number; y1: number; x2: number; y2: number; color: string; width?: number; dash?: boolean; chrome?: boolean };
export type SceneText = {
  kind: "text";
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  /** Already fitted to the box (same algorithm as the exporter). */
  size: number;
  /** The size the layout asked for before fitting (the exporter re-fits from it and lands on `size`). */
  asked: number;
  color: string;
  bold?: boolean;
  italic?: boolean;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  font?: "heading" | "body" | "mono";
  upper?: boolean;
  /** Letter spacing in points. */
  spacing?: number;
  edit?: EditPath;
  /** The text does not fit its box even at the legibility floor (the layout director avoids such layouts). */
  overflow?: boolean;
  /** Header/footer chrome: drawn by the canvas only (the exporter draws its own identical header and footer). */
  chrome?: boolean;
};
export type SceneIcon = { kind: "icon"; name: string; x: number; y: number; size: number; color: string };
export type SceneImage = { kind: "image"; x: number; y: number; w: number; h: number; radius?: number };

export type SceneNode = SceneRect | SceneEllipse | ScenePath | SceneLine | SceneText | SceneIcon | SceneImage;

export type Scene = {
  layout: string;
  /** Titled scenes carry the standard header (eyebrow + title) and footer; bare scenes draw their own title. */
  titled: boolean;
  nodes: SceneNode[];
};

export type Box = { x: number; y: number; w: number; h: number };

/* ── Text fitting (shared with the exporter) ─────────────────────────────── */

/** Minimum legible size (pt) for exported body text. */
export const MIN_FONT_PT = 8.5;

/**
 * Measured text fitting: binary-search the largest font size whose estimated wrapped height still fits the box.
 * 1 design px == 1 pt (960 × 540 px == 13.333 × 7.5 in at 72 dpi). Labels smaller than the floor keep their size.
 */
export function fitFontSize(input: { text: string; width: number; height: number; size: number; minSize?: number; font?: string; bold?: boolean }): { size: number; measuredHeight: number; overflow: boolean } {
  const min = input.minSize ?? Math.min(input.size, MIN_FONT_PT);
  const measure = (size: number) => estimateTextHeight(input.text, { widthInches: input.width / 72, fontSizePt: size, lineHeight: 1.22, font: input.font, bold: input.bold });
  const available = input.height * 0.98;
  // Never split a word: no size at which the widest word overruns the box ("telecommutin / g" in a timeline card).
  const start = Math.max(min, Math.min(input.size, Math.floor((input.width / widestWordEm(input.text, input.font, input.bold)) * 2) / 2));
  if (measure(start) <= available) return { size: start, measuredHeight: Math.round(measure(start)), overflow: false };
  let low = min;
  let high = start;
  let best = min;
  for (let i = 0; i < 12; i += 1) {
    const mid = (low + high) / 2;
    if (measure(mid) <= available) {
      best = mid;
      low = mid;
    } else {
      high = mid;
    }
  }
  const fitted = Math.max(min, Math.floor(best * 2) / 2);
  const finalHeight = measure(fitted);
  return { size: fitted, measuredHeight: Math.round(finalHeight), overflow: finalHeight > available + 1 };
}

/** Width of the widest word in em: measured in the font when it has metrics, else counted (bold and capitals run wider). */
export function widestWordEm(text: string, font?: string, bold?: boolean, upper?: boolean): number {
  const words = text.split(LINE_BREAKS).filter(Boolean);
  const measured = words.map((word) => wordWidthEm(word, font, bold));
  if (measured.length && measured.every((width) => width !== null)) return Math.max(...(measured as number[])) / MEASURED_SAFETY;
  const longest = words.reduce((max, word) => Math.max(max, word.length), 1);
  return longest * ((bold ? 0.6 : 0.54) + (upper ? 0.08 : 0));
}

/**
 * The theme fonts of the scene being built, so text is measured in the face it is drawn in. Set by buildScene around
 * its synchronous build; null outside one (the flat estimate).
 */
let sceneFonts: { heading: string; body: string; mono: string } | null = null;
export function withSceneFonts<T>(fonts: { heading: string; body: string; mono: string }, build: () => T): T {
  const previous = sceneFonts;
  sceneFonts = fonts;
  try {
    return build();
  } finally {
    sceneFonts = previous;
  }
}

/** Estimated height a text block needs at a size (for stacking blocks). */
export function textHeight(text: string, width: number, size: number): number {
  return estimateTextHeight(text, { widthInches: width / 72, fontSizePt: size, lineHeight: 1.22, font: sceneFonts?.body });
}

type TextOpts = Omit<SceneText, "kind" | "x" | "y" | "w" | "h" | "text" | "size" | "asked" | "color">;

/** A text node whose size is fitted to its box. Empty text yields no node. */
export function txt(text: string | undefined | null, box: Box, size: number, color: string, opts: TextOpts = {}): SceneText[] {
  const value = (text ?? "").replace(/\s+/g, " ").trim();
  if (!value || box.w < 8 || box.h < 6) return [];
  const shown = opts.upper ? value.toUpperCase() : value;
  const font = sceneFonts?.[opts.font ?? "body"];
  // Never split a word: the longest word must fit the box width at the asked size (bold and capitals run wider).
  const widest = widestWordEm(shown, font, opts.bold, opts.upper);
  const asked = Math.max(Math.min(size, MIN_FONT_PT), Math.min(size, Math.floor((box.w / widest) * 2) / 2));
  const fitted = fitFontSize({ text: shown, width: box.w, height: box.h, size: asked, font, bold: opts.bold });
  return [{ kind: "text", ...box, text: value, size: fitted.size, asked, color, ...opts, ...(fitted.overflow ? { overflow: true } : {}) }];
}

/**
 * Like txt, but grows the size towards `max` while the text still fits its box: three short points fill a card grid at
 * 18–20 pt instead of floating at 11 pt in an empty slide (the benchmark decks never leave body text that small).
 */
export function txtFill(text: string | undefined | null, box: Box, size: number, max: number, color: string, opts: TextOpts = {}): SceneText[] {
  const value = (text ?? "").replace(/\s+/g, " ").trim();
  return txt(value, box, fillSize(opts.upper ? value.toUpperCase() : value, box.w, box.h, size, max), color, opts);
}

/** The largest whole size from `max` down to `size` at which the text takes at most 90% of the height. */
export function fillSize(text: string, width: number, height: number, size: number, max: number): number {
  for (let s = Math.floor(max); s > size; s -= 1) if (textHeight(text, width, s) <= height * 0.9) return s;
  return size;
}

/* ── Colour helpers ──────────────────────────────────────────────────────── */

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const clean = hex.replace("#", "").slice(0, 6).padEnd(6, "0");
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** `top` laid over `bottom` at `opacity` (what a translucent fill looks like on the slide). */
export function blend(top: string, bottom: string, opacity: number): string {
  const parse = (hex: string) => {
    const clean = hex.replace("#", "").slice(0, 6).padEnd(6, "0");
    return [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16) || 0);
  };
  const a = parse(top);
  const b = parse(bottom);
  const t = Math.min(1, Math.max(0, opacity));
  return `#${a.map((value, i) => Math.round(value * t + b[i] * (1 - t)).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/** The theme's own ink or background colour, whichever reads better on a solid fill. */
export function readableOn(theme: ThemeTokens, fill: string): string {
  const { ink, bg, onPrimary } = theme.colors;
  if (fill.toLowerCase() === theme.colors.primary.toLowerCase()) return onPrimary;
  const best = contrast(fill, ink) >= contrast(fill, bg) ? ink : bg;
  if (contrast(fill, best) >= 4.5) return best;
  return contrast(fill, "#FFFFFF") >= contrast(fill, "#111418") ? "#FFFFFF" : "#111418";
}

/** Series colours for diagram parts: primary first, then the theme palette without near-duplicates of the background. */
export function seriesColors(theme: ThemeTokens): string[] {
  const { primary, accent, secondary, palette, bg } = theme.colors;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const color of [primary, accent, secondary, ...palette]) {
    const key = color.toLowerCase();
    if (seen.has(key) || contrast(color, bg) < 1.6) continue;
    seen.add(key);
    out.push(color);
  }
  return out.length ? out : [primary, accent];
}

/* ── Path helpers ────────────────────────────────────────────────────────── */

const K = 0.5522847498;

export function circlePath(cx: number, cy: number, r: number): PathCmd[] {
  return [
    ["M", cx + r, cy],
    ["C", cx + r, cy + r * K, cx + r * K, cy + r, cx, cy + r],
    ["C", cx - r * K, cy + r, cx - r, cy + r * K, cx - r, cy],
    ["C", cx - r, cy - r * K, cx - r * K, cy - r, cx, cy - r],
    ["C", cx + r * K, cy - r, cx + r, cy - r * K, cx + r, cy],
    ["Z"],
  ];
}

/** Circular arc from `start` to `end` degrees (0° = right, 90° = down), as cubic segments of at most 90°. */
export function arcPath(cx: number, cy: number, r: number, start: number, end: number, moveTo = true): PathCmd[] {
  const out: PathCmd[] = [];
  const total = end - start;
  const segments = Math.max(1, Math.ceil(Math.abs(total) / 90));
  const step = total / segments;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  if (moveTo) out.push(["M", cx + r * Math.cos(rad(start)), cy + r * Math.sin(rad(start))]);
  for (let i = 0; i < segments; i += 1) {
    const a0 = rad(start + i * step);
    const a1 = rad(start + (i + 1) * step);
    const k = (4 / 3) * Math.tan((a1 - a0) / 4);
    out.push([
      "C",
      cx + r * (Math.cos(a0) - k * Math.sin(a0)),
      cy + r * (Math.sin(a0) + k * Math.cos(a0)),
      cx + r * (Math.cos(a1) + k * Math.sin(a1)),
      cy + r * (Math.sin(a1) - k * Math.cos(a1)),
      cx + r * Math.cos(a1),
      cy + r * Math.sin(a1),
    ]);
  }
  return out;
}

export function polygonPath(points: [number, number][]): PathCmd[] {
  if (!points.length) return [];
  return [["M", points[0][0], points[0][1]], ...points.slice(1).map(([x, y]) => ["L", x, y] as PathCmd), ["Z"]];
}

/** Filled triangular arrowhead with its tip at (x, y), pointing along `angle` (radians). */
export function arrowHead(x: number, y: number, angle: number, color: string, size = 8): ScenePath {
  const back = (offset: number) => [x - size * Math.cos(angle) + offset * Math.sin(angle), y - size * Math.sin(angle) - offset * Math.cos(angle)] as [number, number];
  return { kind: "path", d: polygonPath([[x, y], back(size * 0.55), back(-size * 0.55)]), fill: color };
}

/** Straight connector with an arrowhead at its end. */
export function arrow(x1: number, y1: number, x2: number, y2: number, color: string, opts: { width?: number; dash?: boolean; head?: number } = {}): SceneNode[] {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = opts.head ?? 8;
  return [
    { kind: "line", x1, y1, x2: x2 - (head - 1) * Math.cos(angle), y2: y2 - (head - 1) * Math.sin(angle), color, width: opts.width ?? 1.5, dash: opts.dash },
    arrowHead(x2, y2, angle, color, head),
  ];
}

/** Bounding box of a path (control points included, which is enough for placement). */
export function pathBounds(d: PathCmd[]): Box {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const cmd of d) {
    if (cmd[0] === "M" || cmd[0] === "L") {
      xs.push(cmd[1]);
      ys.push(cmd[2]);
    } else if (cmd[0] === "C") {
      xs.push(cmd[1], cmd[3], cmd[5]);
      ys.push(cmd[2], cmd[4], cmd[6]);
    }
  }
  if (!xs.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function pathToSvg(d: PathCmd[]): string {
  return d
    .map((cmd) => (cmd[0] === "Z" ? "Z" : `${cmd[0]}${cmd.slice(1).map((value) => (value as number).toFixed(2)).join(" ")}`))
    .join(" ");
}

/* ── Header and footer (mirror pptx/build.ts header() / footer()) ─────────── */

export function sceneChrome(theme: ThemeTokens, input: { eyebrow?: string | null; title: string; page: number; total: number; deckTitle: string }): SceneNode[] {
  const m = theme.spacing.margin;
  const nodes: SceneNode[] = [];
  const eyebrow = input.eyebrow?.trim();
  if (eyebrow) {
    if (theme.signature?.accentUsage === "block") {
      // ~7.6 pt a character for bold 8.5 pt capitals with 1.2 pt tracking, as in pptx/build.ts (6.2 cut "IN PRACTICE").
      const chip = Math.min(SLIDE_W - m * 2, Math.max(54, eyebrow.length * 7.6 + 6));
      nodes.push({ kind: "rect", x: m, y: 42, w: chip + 16, h: 19, fill: theme.colors.accent, radius: 2, chrome: true });
      nodes.push(...txt(eyebrow, { x: m + 8, y: 46, w: chip, h: 14 }, 8.5, theme.colors.onPrimary, { bold: true, spacing: 1.2, upper: true, edit: ["eyebrow"], chrome: true }));
    } else {
      nodes.push(...txt(eyebrow, { x: m, y: 44, w: SLIDE_W - m * 2, h: 18 }, 9.5, theme.colors.accent, { bold: true, spacing: 1.6, upper: true, edit: ["eyebrow"], chrome: true }));
    }
  }
  nodes.push(...txt(input.title, { x: m, y: 68, w: SLIDE_W - m * 2, h: 84 }, theme.type.title, theme.colors.ink, { bold: true, font: "heading", edit: ["title"], chrome: true }));
  if (theme.chrome.eyebrowRule) nodes.push({ kind: "rect", x: m, y: 160, w: 46, h: 4, fill: theme.colors.accent, radius: 2, chrome: true });
  if (theme.chrome.footer) {
    nodes.push({ kind: "line", x1: m, y1: 508, x2: SLIDE_W - m, y2: 508, color: theme.colors.line, width: 0.75, chrome: true });
    const deck = input.deckTitle.length > 64 ? `${input.deckTitle.slice(0, 63)}…` : input.deckTitle;
    nodes.push(...txt(deck, { x: m, y: 514, w: 500, h: 16 }, 9, theme.colors.muted, { chrome: true }));
    if (theme.chrome.pageNumbers) {
      nodes.push(...txt(`${String(input.page).padStart(2, "0")} / ${String(input.total).padStart(2, "0")}`, { x: SLIDE_W - m - 120, y: 514, w: 120, h: 16 }, 9, theme.colors.muted, { align: "right", font: "mono", chrome: true }));
    }
  }
  return nodes;
}
