/**
 * Visual layouts: diagram structures and art-directed slide structures that read the content fields slides already
 * have (steps, cards, bullets, columns, timeline, tiers, metrics, body, image) — so any slide can switch to them without
 * new data, and switching back loses nothing.
 *
 * Each layout returns a Scene (see scene.ts): the same geometry is drawn by the canvas and written to PowerPoint as
 * native shapes and text frames. Every text node carries the content path it came from, so click-to-edit works.
 */
import type { SlideContent, ThemeTokens } from "@/lib/types";
import {
  SLIDE_H,
  SLIDE_W,
  arcPath,
  arrow,
  arrowHead,
  polygonPath,
  readableOn,
  sceneChrome,
  seriesColors,
  textHeight,
  txt,
  txtFill,
  fillSize,
  fitFontSize,
  withSceneFonts,
  type Box,
  type EditPath,
  type Scene,
  type SceneNode,
  type SceneText,
} from "@/lib/design/scene";
import { pickIcons } from "@/lib/design/icons";

export const SCENE_LAYOUT_IDS = [
  "statement",
  "big-number",
  "split",
  "image-full",
  "editorial",
  "icon-grid",
  "summary",
  "step-list",
  "staircase",
  "cycle",
  "funnel",
  "pyramid",
  "hub",
  "mindmap",
  "tree",
  "venn",
  "swot",
  "matrix",
  "fishbone",
  "gantt",
  "timeline-vertical",
  "swimlane",
  "layers",
  "dashboard",
] as const;

export type SceneLayoutId = (typeof SCENE_LAYOUT_IDS)[number];

const SCENE_SET = new Set<string>(SCENE_LAYOUT_IDS);
export function isSceneLayout(layout: string | null | undefined): layout is SceneLayoutId {
  return Boolean(layout && SCENE_SET.has(layout));
}

/* ── Reading the content ─────────────────────────────────────────────────── */

type Item = { title?: string; body?: string; titleEdit?: EditPath; bodyEdit?: EditPath; icon?: string; period?: string; periodEdit?: EditPath; metric?: string; metricEdit?: EditPath };
type Group = { title: string; titleEdit: EditPath; points: { text: string; edit: EditPath }[]; body?: string; bodyEdit?: EditPath };
type Source = "steps" | "cards" | "bullets";

const clean = (value?: string | null) => (value ?? "").replace(/\s+/g, " ").trim();

function itemsFrom(c: SlideContent, source: Source): Item[] {
  if (source === "steps") {
    return (c.steps ?? [])
      .map((step, i): Item => ({ title: clean(step.title) || undefined, body: clean(step.detail) || undefined, titleEdit: ["steps", i, "title"], bodyEdit: ["steps", i, "detail"] }))
      .filter((item) => item.title || item.body);
  }
  if (source === "cards") {
    return (c.cards ?? [])
      .map((card, i): Item => ({ title: clean(card.title) || undefined, body: clean(card.body) || undefined, titleEdit: ["cards", i, "title"], bodyEdit: ["cards", i, "body"], icon: card.icon, metric: clean(card.metric) || undefined, metricEdit: ["cards", i, "metric"] }))
      .filter((item) => item.title || item.body);
  }
  return (c.bullets ?? []).map((bullet, i): Item => ({ body: clean(bullet), bodyEdit: ["bullets", i] })).filter((item) => item.body);
}

function itemsBy(c: SlideContent, order: Source[]): Item[] {
  for (const source of order) {
    const items = itemsFrom(c, source);
    if (items.length) return items;
  }
  return [];
}

function timelineItems(c: SlideContent): Item[] {
  return (c.timeline ?? [])
    .map((entry, i): Item => ({
      period: clean(entry.period) || undefined,
      title: clean(entry.title) || undefined,
      body: clean(entry.detail) || undefined,
      periodEdit: ["timeline", i, "period"],
      titleEdit: ["timeline", i, "title"],
      bodyEdit: ["timeline", i, "detail"],
    }))
    .filter((item) => item.title || item.body);
}

function groupsFrom(c: SlideContent, allowCards = true): Group[] {
  const columns = (c.columns ?? [])
    .map((column, i): Group => ({
      title: clean(column.title),
      titleEdit: ["columns", i, "title"],
      points: (column.points ?? []).map((point, j) => ({ text: clean(point), edit: ["columns", i, "points", j] as EditPath })).filter((point) => point.text),
      body: clean(column.body) || undefined,
      bodyEdit: ["columns", i, "body"],
    }))
    .filter((group) => group.title);
  if (columns.length || !allowCards) return columns;
  return (c.cards ?? [])
    .map((card, i): Group => ({ title: clean(card.title), titleEdit: ["cards", i, "title"], points: [], body: clean(card.body) || undefined, bodyEdit: ["cards", i, "body"] }))
    .filter((group) => group.title);
}

/** A group's leaves: its points, or its body as one leaf. */
const leaves = (group: Group) => (group.points.length ? group.points : group.body ? [{ text: group.body, edit: group.bodyEdit ?? [] }] : []);

const hasDigit = (value?: string) => /\d/.test(value ?? "");
/** Conclusion bullets (canvas + PowerPoint): without cards the takeaways are the whole slide, so they are set large. */
export const conclusionBulletSize = (c: SlideContent) => ((c.cards ?? []).length ? 11 : (c.bullets ?? []).length > 3 ? 18 : 21);

/** Card bodies (canvas + PowerPoint, the 110 px body box of each card) grow into the card instead of 10 pt in an empty panel. */
export function cardsBodySize(theme: ThemeTokens, c: SlideContent): number {
  const cards = (c.cards ?? []).slice(0, 4);
  const w = (SLIDE_W - theme.spacing.margin * 2 - 18 * (Math.max(cards.length, 1) - 1)) / Math.max(cards.length, 1) - 40;
  return Math.min(16, ...cards.map((card) => fillSize(clean(card.body), w, 110, theme.type.small, 16)));
}

/**
 * Timeline columns fill the body (y 220–470) and their text grows into them: a lesson plan's five entries sat in one
 * strip at 11 pt with half the slide empty above and below (2026-12-11). Shared by canvas and PowerPoint.
 */
export function timelineSizes(theme: ThemeTokens, c: SlideContent): { title: number; titleH: number; detail: number } {
  const items = (c.timeline ?? []).slice(0, 5);
  const n = Math.max(items.length, 1);
  const w = (SLIDE_W - theme.spacing.margin * 2 - 16 * (n - 1)) / n - 36;
  // Entries that are one sentence each (no detail) take the whole column: in a 58 px title box they sat at 13 pt
  // above an empty column.
  const titleH = items.some((item) => clean(item.detail)) ? 58 : 190;
  const max = titleH > 58 ? 24 : 22;
  return {
    // One size for every entry, the one its longest fits at: fitted one by one, a long event read smaller than its
    // neighbours (2026-12-19).
    title: Math.min(
      max,
      ...items.map((item) => {
        const text = clean(item.title);
        return fitFontSize({ text, width: w, height: titleH, size: fillSize(text, w, titleH, theme.type.h2, max), font: theme.fonts.heading, bold: true }).size;
      }),
    ),
    titleH,
    detail: Math.min(17, ...items.map((item) => fillSize(clean(item.detail), w, 128, theme.type.small, 17))),
  };
}

/** Steps that are bare sentences: they read under the bar at a readable size, and the bar carries the step numbers. */
export const processBare = (c: SlideContent) => !(c.steps ?? []).some((step) => clean(step.detail)) && (c.steps ?? []).some((step) => clean(step.title).length > 28);

/**
 * Size of the text under a process bar (its 140 px box per step), shared by canvas and PowerPoint. Up to 16 pt: at a
 * 120 px box and 14 pt cap, steps read at 12 pt above an empty third of the slide (rendered check, 2026-12-13).
 */
export const PROCESS_BELOW_H = 140;
export function processBelowSize(theme: ThemeTokens, c: SlideContent): number {
  const steps = (c.steps ?? []).slice(0, 5);
  const w = (SLIDE_W - theme.spacing.margin * 2 - 12 * (Math.max(steps.length, 1) - 1)) / Math.max(steps.length, 1);
  const bare = processBare(c);
  return Math.min(17, ...steps.map((step) => fillSize(clean(bare ? step.title : step.detail), w, PROCESS_BELOW_H, theme.type.small, bare ? 17 : 16)));
}
export const hasSlideImage = (c: SlideContent) => Boolean(c.image && (c.image.dataUrl || c.image.url || c.image.assetId));

/* ── Registry ────────────────────────────────────────────────────────────── */

type Ctx = {
  theme: ThemeTokens;
  c: SlideContent;
  title: string;
  eyebrow?: string;
  box: Box;
  m: number;
  C: ThemeTokens["colors"];
  T: ThemeTokens["type"];
  series: string[];
  radius: number;
};

type Spec = {
  label: string;
  /** Titled scenes get the standard header and footer; bare scenes draw a full-bleed composition. */
  titled: boolean;
  min: number;
  max: number;
  count: (c: SlideContent) => number;
  build: (ctx: Ctx) => SceneNode[];
};

const STEP_ORDER: Source[] = ["steps", "cards", "bullets"];
const LIST_ORDER: Source[] = ["steps", "bullets", "cards"];
const CARD_ORDER: Source[] = ["cards", "bullets", "steps"];

/* ── Shared pieces ───────────────────────────────────────────────────────── */

type StackOpts = {
  titleSize?: number;
  bodySize?: number;
  /** Size for an item that only has one text (a bullet). */
  soloSize?: number;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  color?: string;
  bodyColor?: string;
  /**
   * The item's siblings on the slide (itself included). Text then grows to ONE size, the largest at which every
   * sibling fits: grown one by one, three columns of an icon grid read at 17, 15 and 21 pt (rendered check, 2026-12-13).
   */
  peers?: Item[];
};

/** Title over body inside a box (or the single text an item has). */
function stack(ctx: Ctx, item: Item, box: Box, o: StackOpts = {}): SceneNode[] {
  const titleSize = o.titleSize ?? Math.min(ctx.T.h2 - 2, 17);
  const bodySize = o.bodySize ?? ctx.T.small;
  const color = o.color ?? ctx.C.ink;
  const bodyColor = o.bodyColor ?? ctx.C.muted;
  const align = o.align ?? "left";
  const titleHOf = (title: string) => Math.min(box.h * 0.5, Math.max(titleSize * 1.3, Math.min(textHeight(title, box.w, titleSize), titleSize * 1.22 * 2) + 2));
  const peers = o.peers?.length ? o.peers : [item];
  if (item.title && item.body) {
    const titleH = titleHOf(item.title);
    // The body grows into the room first, then the block is centred: centring first left it in a thin band (hub, 2026-12-11).
    const paired = peers.filter((peer) => peer.title && peer.body);
    const grown = Math.min(...(paired.length ? paired : [item]).map((peer) => fillSize(peer.body!, box.w, box.h - titleHOf(peer.title!) - 4, bodySize, Math.min(bodySize * 1.4, 17))));
    let top = box.y;
    if (o.valign === "middle" || o.valign === "bottom") {
      const need = titleH + 4 + Math.min(box.h - titleH - 4, textHeight(item.body, box.w, grown) / 0.9 + 2);
      top = box.y + Math.max(0, o.valign === "middle" ? (box.h - need) / 2 : box.h - need);
    }
    const bodyTop = top + titleH + 4;
    return [
      ...txt(item.title, { x: box.x, y: top, w: box.w, h: titleH }, titleSize, color, { bold: true, font: "heading", align, edit: item.titleEdit }),
      ...txt(item.body, { x: box.x, y: bodyTop, w: box.w, h: box.y + box.h - bodyTop }, grown, bodyColor, { align, edit: item.bodyEdit }),
    ];
  }
  const one = (text: string | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
  if (item.title) {
    const titles = peers.filter((peer) => peer.title && !peer.body).map((peer) => one(peer.title));
    const size = Math.min(...(titles.length ? titles : [one(item.title)]).map((value) => fillSize(value, box.w, box.h, titleSize, Math.min(titleSize * 1.4, 24))));
    return txt(one(item.title), box, size, color, { bold: true, font: "heading", align, valign: o.valign, edit: item.titleEdit });
  }
  const solo = o.soloSize ?? bodySize + 1;
  const bodies = peers.filter((peer) => !peer.title && peer.body).map((peer) => one(peer.body));
  const size = Math.min(...(bodies.length ? bodies : [one(item.body)]).map((value) => fillSize(value, box.w, box.h, solo, Math.min(solo * 1.7, 21))));
  return txt(one(item.body), box, size, o.color ?? ctx.C.ink, { align, valign: o.valign, edit: item.bodyEdit });
}

const num = (index: number) => String(index + 1).padStart(2, "0");
const iconsFor = (items: { title?: string; body?: string; icon?: string }[]) => pickIcons(items.map((item) => ({ text: `${item.title ?? ""} ${item.body ?? ""}`, title: item.title, icon: item.icon })));

/* ── Layouts ─────────────────────────────────────────────────────────────── */

function buildStatement(ctx: Ctx): SceneNode[] {
  const { box, C, T, c } = ctx;
  const bullets = (c.bullets ?? []).map(clean).filter(Boolean).slice(0, 4);
  const image = hasSlideImage(c);
  const side = image || bullets.length ? box.w * 0.36 : 0;
  const mainW = side ? box.w - side - 40 : box.w * 0.84;
  const nodes: SceneNode[] = [{ kind: "rect", x: box.x, y: box.y + 6, w: 6, h: box.h - 12, fill: C.accent, radius: 3 }];
  nodes.push(...txt(c.body, { x: box.x + 32, y: box.y, w: mainW - 32, h: box.h }, Math.max(T.h1, 27), C.ink, { font: "heading", valign: "middle", edit: ["body"] }));
  const sx = box.x + box.w - side;
  if (image) {
    // Square slot (IMAGE_SLOT_ASPECT.statement = 1) so a crop chosen in the studio is exactly what PowerPoint gets.
    const s = Math.min(side, box.h);
    nodes.push({ kind: "image", x: box.x + box.w - s, y: box.y + (box.h - s) / 2, w: s, h: s, radius: ctx.radius });
  } else if (bullets.length) {
    const rowH = box.h / bullets.length;
    bullets.forEach((bullet, j) => {
      const y = box.y + j * rowH;
      nodes.push({ kind: "line", x1: sx, y1: y + 1, x2: sx + side, y2: y + 1, color: C.line, width: 1 });
      nodes.push(...txt(num(j), { x: sx, y: y + 12, w: 30, h: 16 }, 11, C.accent, { bold: true, font: "heading" }));
      nodes.push(...txtFill(bullet, { x: sx + 36, y: y + 10, w: side - 36, h: rowH - 16 }, 13, 17, C.ink, { edit: ["bullets", j] }));
    });
  }
  return nodes;
}

function buildBigNumber(ctx: Ctx): SceneNode[] {
  const { box, C, T, c } = ctx;
  const metrics = (c.metrics ?? []).filter((metric) => clean(metric.value));
  const main = metrics[0];
  if (!main) return [];
  const rest = metrics.slice(1, 3);
  const bullets = (c.bullets ?? []).map(clean).filter(Boolean).slice(0, 3);
  const hasSide = rest.length > 0 || Boolean(clean(c.body)) || bullets.length > 0;
  const leftW = hasSide ? box.w * 0.54 : box.w * 0.8;
  const nodes: SceneNode[] = [];
  nodes.push(...txt(main.value, { x: box.x, y: box.y, w: leftW - 24, h: 150 }, Math.min(T.display * 2.2, 128), C.accent, { bold: true, font: "heading", valign: "bottom", edit: ["metrics", 0, "value"] }));
  nodes.push({ kind: "rect", x: box.x, y: box.y + 164, w: 64, h: 4, fill: C.ink, radius: 2 });
  nodes.push(...txt(main.label, { x: box.x, y: box.y + 180, w: leftW - 24, h: 32 }, 20, C.ink, { bold: true, font: "heading", edit: ["metrics", 0, "label"] }));
  const note = [clean(main.delta), clean(main.note)].filter(Boolean).join(" · ");
  nodes.push(...txt(note, { x: box.x, y: box.y + 216, w: leftW - 24, h: box.h - 216 }, 13, C.muted, main.delta ? {} : { edit: ["metrics", 0, "note"] }));
  if (!hasSide) return nodes;
  const x = box.x + leftW + 24;
  const w = box.x + box.w - x;
  nodes.push({ kind: "line", x1: x - 24, y1: box.y + 8, x2: x - 24, y2: box.y + box.h - 8, color: C.line, width: 1 });
  if (rest.length) {
    const rowH = box.h / rest.length;
    rest.forEach((metric, j) => {
      const y = box.y + j * rowH;
      const index = metrics.indexOf(metric);
      nodes.push(...txt(metric.value, { x, y: y + 8, w, h: Math.min(60, rowH * 0.45) }, 40, C.ink, { bold: true, font: "heading", edit: ["metrics", index, "value"] }));
      nodes.push(...txt(metric.label, { x, y: y + 8 + Math.min(60, rowH * 0.45) + 4, w, h: 22 }, 13, C.ink, { bold: true, edit: ["metrics", index, "label"] }));
      const detail = [clean(metric.delta), clean(metric.note)].filter(Boolean).join(" · ");
      nodes.push(...txt(detail, { x, y: y + Math.min(60, rowH * 0.45) + 38, w, h: Math.max(0, rowH - Math.min(60, rowH * 0.45) - 44) }, 11.5, C.muted));
    });
  } else {
    let y = box.y + 8;
    if (clean(c.body)) {
      const h = Math.min(130, Math.max(40, textHeight(clean(c.body), w, 16) + 6));
      nodes.push(...txt(c.body, { x, y, w, h }, 16, C.ink, { edit: ["body"] }));
      y += h + 14;
    }
    const rowH = bullets.length ? Math.min(64, (box.y + box.h - y) / bullets.length) : 0;
    bullets.forEach((bullet, j) => {
      nodes.push({ kind: "ellipse", x, y: y + j * rowH + 6, w: 7, h: 7, fill: C.accent });
      nodes.push(...txt(bullet, { x: x + 16, y: y + j * rowH, w: w - 16, h: rowH - 6 }, 13, C.ink, { edit: ["bullets", j] }));
    });
  }
  return nodes;
}

function buildSplit(ctx: Ctx): SceneNode[] {
  const { C, T, c, m, theme } = ctx;
  const groups = groupsFrom(c, false).slice(0, 2);
  const half = SLIDE_W / 2;
  // Rows are as tall as their text, at one size for both columns: the largest (17 → 11 pt) at which every column fits
  // its room. Fixed 80 px rows overflowed on three-line points and the repair cut them with "…" (2026-12-11).
  const colW = (side: number) => (side === 0 ? half - m - 44 : SLIDE_W - m - (half + 44)) - 16;
  const rowsH = (side: number, size: number) => leaves(groups[side]).slice(0, 5).reduce((sum, point) => sum + textHeight(point.text, colW(side), size) / 0.9 + 12, 0);
  const roomOf = (side: number) => 490 - (groups[side].body && groups[side].points.length ? 310 : 268);
  let size = 17;
  while (size > 11 && groups.some((_, side) => rowsH(side, size) > roomOf(side))) size -= 0.5;
  const nodes: SceneNode[] = [{ kind: "rect", x: 0, y: 0, w: half, h: SLIDE_H, fill: C.primary, radius: 0 }];
  nodes.push(...txt(ctx.eyebrow, { x: m, y: 54, w: half - m - 40, h: 16 }, 9.5, C.onPrimary, { bold: true, upper: true, spacing: 1.6, edit: ["eyebrow"] }));
  nodes.push(...txt(ctx.title, { x: m, y: 76, w: half - m - 40, h: 108 }, T.title, C.onPrimary, { bold: true, font: "heading", edit: ["title"] }));
  if (clean(c.body)) nodes.push(...txt(c.body, { x: half + 44, y: 80, w: SLIDE_W - m - half - 44, h: 104 }, 15, C.muted, { valign: "bottom", edit: ["body"] }));
  groups.forEach((group, side) => {
    const x = side === 0 ? m : half + 44;
    const w = side === 0 ? half - m - 44 : SLIDE_W - m - (half + 44);
    const ink = side === 0 ? C.onPrimary : C.ink;
    const mark = side === 0 ? C.onPrimary : C.accent;
    nodes.push(...txt(group.title, { x, y: 212, w, h: 32 }, 21, ink, { bold: true, font: "heading", edit: group.titleEdit }));
    nodes.push({ kind: "rect", x, y: 250, w: 40, h: 3, fill: mark, radius: 1 });
    // A column with both a framing sentence and points shows both (nothing the slide says is hidden).
    let top = 268;
    if (group.body && group.points.length) {
      nodes.push(...txt(group.body, { x, y: 262, w, h: 40 }, 12.5, side === 0 ? C.onPrimary : C.muted, { italic: true, edit: group.bodyEdit }));
      top = 310;
    }
    let y = top;
    for (const point of leaves(group).slice(0, 5)) {
      const h = textHeight(point.text, w - 16, size) / 0.9;
      nodes.push({ kind: "ellipse", x, y: y + size * 0.45, w: 6, h: 6, fill: mark });
      nodes.push(...txt(point.text, { x: x + 16, y, w: w - 16, h }, size, ink, { edit: point.edit }));
      y += h + 12;
    }
  });
  const contrastCue = /\b(problem|today|before|current|old|legacy|from)\b/i.test(groups[0]?.title ?? "");
  nodes.push({ kind: "ellipse", x: half - 24, y: 205, w: 48, h: 48, fill: C.accent, stroke: theme.colors.bg, strokeWidth: 3 });
  nodes.push({ kind: "icon", name: contrastCue ? "arrow" : "balance", x: half - 11, y: 218, size: 22, color: readableOn(theme, C.accent) });
  return nodes;
}

function buildImageFull(ctx: Ctx): SceneNode[] {
  const { C, T, c, m } = ctx;
  const nodes: SceneNode[] = [];
  if (hasSlideImage(c)) nodes.push({ kind: "image", x: 0, y: 0, w: SLIDE_W, h: SLIDE_H });
  else nodes.push({ kind: "rect", x: 0, y: 0, w: SLIDE_W, h: SLIDE_H, fill: C.primary, radius: 0 });
  nodes.push({ kind: "rect", x: 0, y: 0, w: SLIDE_W, h: SLIDE_H, fill: "#000000", opacity: 0.24, radius: 0 });
  nodes.push({ kind: "rect", x: 0, y: 286, w: SLIDE_W, h: SLIDE_H - 286, fill: "#000000", opacity: 0.4, radius: 0 });
  nodes.push(...txt(ctx.eyebrow, { x: m, y: 318, w: 600, h: 16 }, 9.5, "#FFFFFF", { bold: true, upper: true, spacing: 1.6, edit: ["eyebrow"] }));
  nodes.push(...txt(ctx.title, { x: m, y: 340, w: 720, h: 100 }, Math.max(T.title + 4, 36), "#FFFFFF", { bold: true, font: "heading", edit: ["title"] }));
  nodes.push(...txt(c.body ?? c.image?.caption, { x: m, y: 446, w: 660, h: 56 }, 15, "#F4F4F4", { edit: c.body ? ["body"] : ["image", "caption"] }));
  if (c.image?.credit) nodes.push(...txt(`© ${c.image.credit}${c.image.licence ? ` · ${c.image.licence}` : ""}`, { x: SLIDE_W - m - 320, y: 514, w: 320, h: 14 }, 8, "#FFFFFF", { align: "right" }));
  return nodes;
}

function buildEditorial(ctx: Ctx): SceneNode[] {
  const { box, C, T, c } = ctx;
  const bullets = (c.bullets ?? []).map(clean).filter(Boolean).slice(0, 6);
  const nodes: SceneNode[] = [{ kind: "line", x1: box.x, y1: box.y + 1, x2: box.x + box.w, y2: box.y + 1, color: C.ink, width: 1 }];
  const leadW = box.w * 0.42;
  nodes.push(...txt(c.body, { x: box.x, y: box.y + 20, w: leadW, h: box.h - 20 }, Math.max(22, T.h1 - 4), C.ink, { font: "heading", italic: true, edit: ["body"] }));
  nodes.push({ kind: "line", x1: box.x + leadW + 26, y1: box.y + 20, x2: box.x + leadW + 26, y2: box.y + box.h, color: C.line, width: 1 });
  const x0 = box.x + leadW + 52;
  const rw = box.x + box.w - x0;
  const cols = bullets.length > 3 ? 2 : 1;
  const rows = Math.ceil(bullets.length / cols) || 1;
  const cw = (rw - 26 * (cols - 1)) / cols;
  const rh = (box.h - 20) / rows;
  bullets.forEach((bullet, j) => {
    const col = Math.floor(j / rows);
    const row = j % rows;
    const x = x0 + col * (cw + 26);
    const y = box.y + 20 + row * rh;
    nodes.push(...txt(num(j), { x, y, w: 40, h: 18 }, 12, C.accent, { bold: true, font: "heading" }));
    nodes.push({ kind: "rect", x, y: y + 21, w: 22, h: 2, fill: C.accent, radius: 1 });
    nodes.push(...txt(bullet, { x, y: y + 30, w: cw, h: rh - 38 }, 14, C.ink, { edit: ["bullets", j] }));
  });
  return nodes;
}

function buildIconGrid(ctx: Ctx): SceneNode[] {
  const { box, C, T, c } = ctx;
  const items = itemsBy(c, CARD_ORDER).slice(0, 6);
  const n = items.length;
  const cols = n <= 4 ? n : 3;
  const rows = Math.ceil(n / cols);
  const gapX = 28;
  const gapY = 24;
  const cw = (box.w - gapX * (cols - 1)) / cols;
  const cellMax = (box.h - gapY * (rows - 1)) / rows;
  const bubble = rows > 1 ? 40 : 56;
  const titleSize = rows > 1 ? 15 : Math.min(T.h2, 19);
  const bodySize = rows > 1 ? T.small : Math.max(T.small + 1, Math.min(T.body - 1, 14));
  const metricH = items.some((item) => item.metric) ? 24 : 0;
  // Size each cell to its content and centre the grid, so short cards do not leave the lower half of the slide empty.
  const need = Math.max(
    ...items.map((item) => {
      const titleH = item.title ? Math.min(textHeight(item.title, cw, titleSize), titleSize * 1.22 * 2) + 6 : 0;
      const bodyH = item.body ? textHeight(item.body, cw, bodySize) + 4 : 0;
      return bubble + 14 + titleH + bodyH + metricH;
    }),
  );
  // At least ~70% of the room, so the text can grow into it (stack → txtFill) instead of a thin band mid-slide.
  const ch = Math.min(cellMax, Math.max(need + 6, cellMax * 0.7));
  const top = box.y + Math.max(0, (box.h - (ch * rows + gapY * (rows - 1))) * 0.42);
  const icons = iconsFor(items);
  const nodes: SceneNode[] = [];
  items.forEach((item, i) => {
    const x = box.x + (i % cols) * (cw + gapX);
    const y = top + Math.floor(i / cols) * (ch + gapY);
    nodes.push({ kind: "ellipse", x, y, w: bubble, h: bubble, fill: C.accent, opacity: 0.14 });
    nodes.push({ kind: "icon", name: icons[i], x: x + bubble * 0.25, y: y + bubble * 0.25, size: bubble * 0.5, color: C.accent });
    nodes.push(...stack(ctx, item, { x, y: y + bubble + 14, w: cw, h: ch - bubble - 14 - metricH }, { peers: items, titleSize, bodySize, soloSize: rows > 1 ? T.small + 1 : bodySize + 1 }));
    // A card's signal ("−40% lead time", "SLO + cost owner on every tier") closes the card in the accent colour.
    if (item.metric) nodes.push(...txt(item.metric, { x, y: y + ch - metricH + 4, w: cw, h: metricH - 4 }, 11, C.accent, { bold: true, edit: item.metricEdit }));
  });
  return nodes;
}

function buildSummary(ctx: Ctx): SceneNode[] {
  const { box, C, T, c } = ctx;
  const items = itemsBy(c, ["cards", "bullets", "steps"]).slice(0, 4);
  const k = items.length;
  const gap = 16;
  const tw = (box.w - gap * (k - 1)) / Math.max(1, k);
  const titleSize = k > 3 ? 17 : 19;
  const textW = tw - 44;
  // Text grows into the panel below the number, at ONE size for every panel (the smallest that all fit), so the row
  // stays even: 10 pt lines under a tall empty panel read as unfinished (2026-12-11).
  const room = box.h - 114 - 18;
  const paired = items.filter((item) => item.title && item.body);
  const titleRoom = Math.max(0, ...paired.map((item) => Math.min(textHeight(item.title!, textW, titleSize), titleSize * 1.22 * 2) + 6));
  const baseBody = k > 3 ? T.small + 1 : T.body - 1;
  const baseSolo = k > 3 ? T.body - 1 : T.body + 1;
  const bodySize = paired.length ? Math.min(...paired.map((item) => fillSize(item.body!, textW, room - titleRoom, baseBody, Math.min(baseBody * 1.4, 17)))) : baseBody;
  const solos = items.filter((item) => !(item.title && item.body));
  const soloSize = solos.length ? Math.min(...solos.map((item) => fillSize(item.title ?? item.body ?? "", textW, room, baseSolo, Math.min(baseSolo * 1.5, 22)))) : baseSolo;
  // One shared text top for every panel (sized for the longest), so the titles line up across the row.
  const need = Math.max(
    ...items.map((item) =>
      item.title && item.body
        ? Math.min(textHeight(item.title, textW, titleSize), titleSize * 1.22 * 2) + 6 + textHeight(item.body, textW, bodySize)
        : textHeight(item.title ?? item.body ?? "", textW, item.title ? titleSize : soloSize),
    ),
  );
  const textTop = Math.max(box.y + 114, box.y + box.h - 18 - need);
  const nodes: SceneNode[] = [];
  items.forEach((item, i) => {
    const x = box.x + i * (tw + gap);
    const first = i === 0;
    const ink = first ? C.onPrimary : C.ink;
    nodes.push({ kind: "rect", x, y: box.y, w: tw, h: box.h, fill: first ? C.primary : C.surface, stroke: first ? undefined : C.line, strokeWidth: 0.75, radius: ctx.radius });
    nodes.push(...txt(String(i + 1), { x: x + 22, y: box.y + 14, w: 90, h: 74 }, 60, first ? C.onPrimary : C.accent, { bold: true, font: "heading" }));
    nodes.push({ kind: "rect", x: x + 22, y: box.y + 96, w: 36, h: 3, fill: first ? C.onPrimary : C.accent, radius: 1 });
    nodes.push(...stack(ctx, item, { x: x + 22, y: textTop, w: textW, h: box.y + box.h - 16 - textTop }, { peers: items, titleSize, bodySize, soloSize, color: ink, bodyColor: first ? C.onPrimary : C.muted }));
  });
  return nodes;
}

function buildStepList(ctx: Ctx): SceneNode[] {
  const { box, C, T, c } = ctx;
  const items = itemsBy(c, LIST_ORDER).slice(0, 6);
  const n = items.length;
  const cols = n > 4 ? 2 : 1;
  const rows = Math.ceil(n / cols);
  const colGap = 40;
  const colW = (box.w - colGap * (cols - 1)) / cols;
  const rowH = box.h / rows;
  const circle = Math.min(40, rowH - 14);
  const nodes: SceneNode[] = [];
  items.forEach((item, i) => {
    const col = Math.floor(i / rows);
    const row = i % rows;
    const x = box.x + col * (colW + colGap);
    const y = box.y + row * rowH;
    if (row < rows - 1 && i + 1 < n) nodes.push({ kind: "line", x1: x + circle / 2, y1: y + circle + 4, x2: x + circle / 2, y2: y + rowH - 4, color: C.line, width: 1.5 });
    nodes.push({ kind: "ellipse", x, y, w: circle, h: circle, fill: C.surface, stroke: C.accent, strokeWidth: 2 });
    nodes.push(...txt(num(i), { x, y, w: circle, h: circle }, 14, C.accent, { bold: true, font: "heading", align: "center", valign: "middle" }));
    nodes.push(...stack(ctx, item, { x: x + circle + 16, y: y + 3, w: colW - circle - 16, h: rowH - 12 }, { peers: items, titleSize: 16, bodySize: T.small, soloSize: cols > 1 ? T.small + 1 : T.body - 1 }));
  });
  return nodes;
}

function buildStaircase(ctx: Ctx): SceneNode[] {
  const { box, C, T, c } = ctx;
  const items = itemsBy(c, STEP_ORDER).slice(0, 5);
  const n = items.length;
  const gap = 10;
  const colW = (box.w - gap * (n - 1)) / n;
  const minH = Math.min(156, box.h * 0.54);
  const rise = n > 1 ? (box.h - minH) / (n - 1) : 0;
  const nodes: SceneNode[] = [];
  items.forEach((item, i) => {
    const x = box.x + i * (colW + gap);
    const top = box.y + (n - 1 - i) * rise;
    const h = box.y + box.h - top;
    const last = i === n - 1;
    nodes.push({ kind: "rect", x, y: top, w: colW, h, fill: last ? C.primary : C.surfaceAlt, radius: ctx.radius });
    if (!last) nodes.push({ kind: "rect", x, y: top, w: colW, h: 4, fill: C.accent, radius: 0 });
    nodes.push(...txt(num(i), { x: x + 14, y: top + 12, w: colW - 28, h: 30 }, 24, last ? C.onPrimary : C.accent, { bold: true, font: "heading" }));
    nodes.push(...stack(ctx, item, { x: x + 14, y: top + 48, w: colW - 28, h: h - 60 }, { peers: items, titleSize: 15, bodySize: T.small, soloSize: T.small + 1, color: last ? C.onPrimary : C.ink, bodyColor: last ? C.onPrimary : C.muted }));
  });
  return nodes;
}

function buildCycle(ctx: Ctx): SceneNode[] {
  const { box, C, T, c, theme } = ctx;
  const items = itemsBy(c, STEP_ORDER).slice(0, 6);
  const n = items.length;
  const D = Math.min(box.h - 6, box.w * 0.42);
  const nodeR = n > 5 ? 24 : 28;
  const R = D / 2 - nodeR - 2;
  const cx = box.x + D / 2 + 4;
  const cy = box.y + box.h / 2;
  const nodes: SceneNode[] = [{ kind: "ellipse", x: cx - R, y: cy - R, w: R * 2, h: R * 2, stroke: C.line, strokeWidth: 1 }];
  const angle = (i: number) => -90 + (i * 360) / n;
  const gapDeg = ((nodeR + 7) / R) * (180 / Math.PI);
  for (let i = 0; i < n; i += 1) {
    const a0 = angle(i) + gapDeg;
    const a1 = angle(i + 1) - gapDeg - 2;
    nodes.push({ kind: "path", d: arcPath(cx, cy, R, a0, a1), stroke: C.accent, strokeWidth: 2.2 });
    const end = (a1 * Math.PI) / 180;
    nodes.push(arrowHead(cx + R * Math.cos(end), cy + R * Math.sin(end), end + Math.PI / 2, C.accent, 9));
  }
  items.forEach((_, i) => {
    const a = (angle(i) * Math.PI) / 180;
    const px = cx + R * Math.cos(a);
    const py = cy + R * Math.sin(a);
    const fill = i === 0 ? C.primary : C.surface;
    nodes.push({ kind: "ellipse", x: px - nodeR, y: py - nodeR, w: nodeR * 2, h: nodeR * 2, fill, stroke: i === 0 ? C.primary : C.accent, strokeWidth: 1.5 });
    nodes.push(...txt(num(i), { x: px - nodeR, y: py - nodeR, w: nodeR * 2, h: nodeR * 2 }, 13, i === 0 ? readableOn(theme, fill) : C.accent, { bold: true, font: "heading", align: "center", valign: "middle" }));
  });
  const inner = (R - nodeR) * 1.5;
  if (clean(c.kicker)) nodes.push(...txt(c.kicker, { x: cx - inner / 2, y: cy - 32, w: inner, h: 64 }, 15, C.ink, { bold: true, font: "heading", align: "center", valign: "middle", edit: ["kicker"] }));
  else nodes.push({ kind: "icon", name: "refresh", x: cx - 18, y: cy - 18, size: 36, color: C.muted });
  const lx = box.x + D + 40;
  const lw = box.x + box.w - lx;
  const rowH = box.h / n;
  items.forEach((item, i) => {
    const y = box.y + i * rowH;
    nodes.push(...txt(num(i), { x: lx, y: y + 3, w: 30, h: 18 }, 11, C.accent, { bold: true, font: "heading" }));
    nodes.push(...stack(ctx, item, { x: lx + 36, y: y + 1, w: lw - 36, h: rowH - 8 }, { peers: items, titleSize: Math.min(T.h2 - 3, 16), bodySize: n > 4 ? T.small - 0.5 : T.small, soloSize: n > 4 ? T.small : T.small + 1 }));
  });
  return nodes;
}

function buildFunnel(ctx: Ctx): SceneNode[] {
  const { box, C, T, c, theme, series } = ctx;
  const items = itemsBy(c, STEP_ORDER).slice(0, 5);
  const n = items.length;
  const FW = Math.min(box.w * 0.5, 440);
  const bottomW = FW * 0.3;
  const gap = 6;
  const bh = (box.h - gap * (n - 1)) / n;
  const fcx = box.x + FW / 2;
  const nodes: SceneNode[] = [];
  items.forEach((item, i) => {
    const yT = box.y + i * (bh + gap);
    const wT = FW - (FW - bottomW) * (i / n);
    const wB = FW - (FW - bottomW) * ((i + 1) / n);
    const fill = series[i % series.length];
    nodes.push({ kind: "path", d: polygonPath([[fcx - wT / 2, yT], [fcx + wT / 2, yT], [fcx + wB / 2, yT + bh], [fcx - wB / 2, yT + bh]]), fill, role: "funnel-band" });
    const label = item.title ? { text: item.title, edit: item.titleEdit } : { text: num(i), edit: undefined };
    nodes.push(...txt(label.text, { x: fcx - wB / 2 + 10, y: yT + 2, w: wB - 20, h: bh - 4 }, Math.min(T.h2 - 3, 16), readableOn(theme, fill), { bold: true, font: "heading", align: "center", valign: "middle", edit: label.edit }));
    const side = item.title ? item.body : item.body;
    const sideEdit = item.bodyEdit;
    if (side) {
      const ymid = yT + bh / 2;
      nodes.push({ kind: "line", x1: fcx + (wT + wB) / 4 + 6, y1: ymid, x2: box.x + FW + 22, y2: ymid, color: C.line, width: 1, dash: true });
      nodes.push(...txt(side, { x: box.x + FW + 30, y: yT, w: box.x + box.w - (box.x + FW + 30), h: bh }, item.title ? T.small + 1 : T.body - 1, item.title ? C.muted : C.ink, { valign: "middle", edit: sideEdit }));
    }
  });
  return nodes;
}

function buildPyramid(ctx: Ctx): SceneNode[] {
  const { box, C, T, c, theme, series } = ctx;
  const items = itemsBy(c, STEP_ORDER).slice(0, 5);
  const n = items.length;
  const PW = Math.min(box.w * 0.46, 400);
  const pcx = box.x + PW / 2;
  const gap = 5;
  const lh = (box.h - gap * (n - 1)) / n;
  const widthAt = (y: number) => PW * ((y - box.y) / box.h);
  const nodes: SceneNode[] = [];
  items.forEach((item, i) => {
    const yT = box.y + i * (lh + gap);
    const yB = yT + lh;
    const wT = widthAt(yT);
    const wB = widthAt(yB);
    const fill = series[i % series.length];
    const points: [number, number][] = i === 0 ? [[pcx, yT], [pcx + wB / 2, yB], [pcx - wB / 2, yB]] : [[pcx - wT / 2, yT], [pcx + wT / 2, yT], [pcx + wB / 2, yB], [pcx - wB / 2, yB]];
    nodes.push({ kind: "path", d: polygonPath(points), fill, role: "pyramid-level" });
    const labelH = Math.min(lh - 6, 28);
    nodes.push(...txt(String(i + 1), { x: pcx - 20, y: yB - labelH - Math.max(2, (lh - labelH) / 3), w: 40, h: labelH }, 15, readableOn(theme, fill), { bold: true, font: "heading", align: "center", valign: "middle" }));
    const ymid = yT + lh / 2;
    nodes.push({ kind: "line", x1: pcx + (wT + wB) / 4 + 6, y1: ymid, x2: box.x + PW + 24, y2: ymid, color: C.line, width: 1, dash: true });
    nodes.push(...stack(ctx, item, { x: box.x + PW + 32, y: yT, w: box.x + box.w - (box.x + PW + 32), h: lh }, { peers: items, valign: "middle", titleSize: 16, bodySize: n > 4 ? T.small - 0.5 : T.small }));
  });
  return nodes;
}

function buildHub(ctx: Ctx): SceneNode[] {
  const { box, C, T, c } = ctx;
  const items = itemsBy(c, CARD_ORDER).slice(0, 6);
  const n = items.length;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const hubR = Math.min(64, box.h * 0.24);
  const nodes: SceneNode[] = [
    { kind: "ellipse", x: cx - hubR - 12, y: cy - hubR - 12, w: (hubR + 12) * 2, h: (hubR + 12) * 2, stroke: C.line, strokeWidth: 1.25 },
    { kind: "ellipse", x: cx - hubR, y: cy - hubR, w: hubR * 2, h: hubR * 2, fill: C.primary },
  ];
  if (clean(c.kicker)) nodes.push(...txt(c.kicker, { x: cx - hubR * 0.82, y: cy - hubR * 0.62, w: hubR * 1.64, h: hubR * 1.24 }, 15, C.onPrimary, { bold: true, font: "heading", align: "center", valign: "middle", edit: ["kicker"] }));
  else nodes.push({ kind: "icon", name: "target", x: cx - 18, y: cy - 18, size: 36, color: C.onPrimary });
  const icons = iconsFor(items);
  const left = Math.ceil(n / 2);
  const dot = 36;
  const sideX = hubR + 106;
  const place = (side: -1 | 1, indices: number[]) => {
    const k = indices.length;
    indices.forEach((index, j) => {
      const item = items[index];
      const y = box.y + ((j + 0.5) * box.h) / k;
      const sx = cx + side * sideX;
      const dx = sx - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy) || 1;
      nodes.push({ kind: "line", x1: cx + (dx / d) * (hubR + 12), y1: cy + (dy / d) * (hubR + 12), x2: sx - (dx / d) * (dot / 2 + 2), y2: y - (dy / d) * (dot / 2 + 2), color: C.line, width: 1.5 });
      nodes.push({ kind: "ellipse", x: sx - dot / 2, y: y - dot / 2, w: dot, h: dot, fill: C.surface, stroke: C.accent, strokeWidth: 1.5 });
      nodes.push({ kind: "icon", name: icons[index], x: sx - 9, y: y - 9, size: 18, color: C.accent });
      const blockH = Math.min(box.h / k - 6, 132);
      const tb: Box = side < 0 ? { x: box.x, y: y - blockH / 2, w: sx - dot / 2 - 14 - box.x, h: blockH } : { x: sx + dot / 2 + 14, y: y - blockH / 2, w: box.x + box.w - (sx + dot / 2 + 14), h: blockH };
      nodes.push(...stack(ctx, item, tb, { peers: items, align: side < 0 ? "right" : "left", valign: "middle", titleSize: 15, bodySize: T.small, soloSize: T.small + 1 }));
    });
  };
  place(-1, items.slice(0, left).map((_, i) => i));
  place(1, items.slice(left).map((_, i) => left + i));
  return nodes;
}

function buildMindmap(ctx: Ctx): SceneNode[] {
  const { box, C, c, theme, series } = ctx;
  const groups = groupsFrom(c).slice(0, 6);
  const n = groups.length;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const pw = 190;
  const ph = 56;
  const nodes: SceneNode[] = [{ kind: "rect", x: cx - pw / 2, y: cy - ph / 2, w: pw, h: ph, fill: C.primary, radius: ph / 2 }];
  if (clean(c.kicker)) nodes.push(...txt(c.kicker, { x: cx - pw / 2 + 14, y: cy - ph / 2, w: pw - 28, h: ph }, 15, C.onPrimary, { bold: true, font: "heading", align: "center", valign: "middle", edit: ["kicker"] }));
  else nodes.push({ kind: "icon", name: "lightbulb", x: cx - 14, y: cy - 14, size: 28, color: C.onPrimary });
  const branchW = Math.min(214, (box.w - pw) / 2 - 64);
  const colors = series.length > 1 ? series.slice(1) : series;
  const left = Math.ceil(n / 2);
  const place = (side: -1 | 1, indices: number[]) => {
    const k = indices.length;
    const slotH = box.h / k;
    indices.forEach((index, j) => {
      const group = groups[index];
      const color = colors[index % colors.length];
      const all = leaves(group);
      const maxLeaves = Math.max(0, Math.min(4, Math.floor((slotH - 40) / 18)));
      const shown = all.slice(0, maxLeaves);
      const leafH = shown.length ? Math.min(36, (slotH - 42) / shown.length) : 0;
      const blockH = 34 + shown.length * leafH;
      const by = box.y + j * slotH + (slotH - blockH) / 2;
      const bx = side < 0 ? box.x : box.x + box.w - branchW;
      const edge = side < 0 ? bx + branchW : bx;
      const startX = cx + side * (pw / 2);
      nodes.push({ kind: "path", d: [["M", startX, cy], ["C", startX + side * 54, cy, edge - side * 54, by + 16, edge, by + 16]], stroke: color, strokeWidth: 2 });
      nodes.push({ kind: "rect", x: bx, y: by, w: branchW, h: 32, fill: color, radius: 16 });
      nodes.push(...txt(group.title, { x: bx + 12, y: by, w: branchW - 24, h: 32 }, 13, readableOn(theme, color), { bold: true, font: "heading", align: "center", valign: "middle", edit: group.titleEdit }));
      shown.forEach((leaf, l) => {
        const ly = by + 38 + l * leafH;
        nodes.push({ kind: "ellipse", x: bx + 10, y: ly + 5, w: 6, h: 6, fill: color });
        nodes.push(...txt(leaf.text, { x: bx + 22, y: ly, w: branchW - 22, h: leafH - 2 }, 11.5, C.ink, { edit: leaf.edit }));
      });
    });
  };
  place(-1, groups.slice(0, left).map((_, i) => i));
  place(1, groups.slice(left).map((_, i) => left + i));
  return nodes;
}

function buildTree(ctx: Ctx): SceneNode[] {
  const { box, C, c, series } = ctx;
  const groups = groupsFrom(c).slice(0, 5);
  const n = groups.length;
  const cx = box.x + box.w / 2;
  const rootW = 280;
  const rootH = 46;
  const nodes: SceneNode[] = [{ kind: "rect", x: cx - rootW / 2, y: box.y, w: rootW, h: rootH, fill: C.primary, radius: ctx.radius }];
  if (clean(c.kicker)) nodes.push(...txt(c.kicker, { x: cx - rootW / 2 + 12, y: box.y, w: rootW - 24, h: rootH }, 15, C.onPrimary, { bold: true, font: "heading", align: "center", valign: "middle", edit: ["kicker"] }));
  else nodes.push({ kind: "icon", name: "layers", x: cx - 13, y: box.y + 10, size: 26, color: C.onPrimary });
  const busY = box.y + rootH + 18;
  const branchY = busY + 18;
  const gap = 16;
  const bw = (box.w - gap * (n - 1)) / n;
  const branchH = 46;
  const centers = groups.map((_, i) => box.x + i * (bw + gap) + bw / 2);
  nodes.push({ kind: "line", x1: cx, y1: box.y + rootH, x2: cx, y2: busY, color: C.muted, width: 1.5 });
  if (n > 1) nodes.push({ kind: "line", x1: centers[0], y1: busY, x2: centers[n - 1], y2: busY, color: C.muted, width: 1.5 });
  groups.forEach((group, i) => {
    const bx = box.x + i * (bw + gap);
    nodes.push({ kind: "line", x1: centers[i], y1: busY, x2: centers[i], y2: branchY, color: C.muted, width: 1.5 });
    nodes.push({ kind: "rect", x: bx, y: branchY, w: bw, h: branchH, fill: C.surface, stroke: C.line, strokeWidth: 0.75, radius: ctx.radius });
    nodes.push({ kind: "rect", x: bx, y: branchY, w: bw, h: 4, fill: series[i % series.length], radius: 0 });
    nodes.push(...txt(group.title, { x: bx + 10, y: branchY + 4, w: bw - 20, h: branchH - 6 }, 14, C.ink, { bold: true, font: "heading", align: "center", valign: "middle", edit: group.titleEdit }));
    const list = leaves(group).slice(0, 4);
    const leafTop = branchY + branchH + 16;
    const avail = box.y + box.h - leafTop;
    const lh = list.length ? Math.min(52, avail / list.length) : 0;
    if (list.length) nodes.push({ kind: "line", x1: bx + 12, y1: branchY + branchH, x2: bx + 12, y2: leafTop + (list.length - 1) * lh + 10, color: C.line, width: 1.25 });
    list.forEach((leaf, j) => {
      const ly = leafTop + j * lh;
      nodes.push({ kind: "line", x1: bx + 12, y1: ly + 10, x2: bx + 22, y2: ly + 10, color: C.line, width: 1.25 });
      nodes.push(...txt(leaf.text, { x: bx + 28, y: ly + 1, w: bw - 30, h: lh - 4 }, 12, C.ink, { edit: leaf.edit }));
    });
  });
  return nodes;
}

function buildVenn(ctx: Ctx): SceneNode[] {
  const { box, C, c, series } = ctx;
  const groups = groupsFrom(c, false).slice(0, 3);
  const nodes: SceneNode[] = [];
  const cy = box.y + box.h / 2;
  const shared = clean(c.body);
  if (groups.length === 2) {
    const r = Math.min((box.h - 4) / 2, (box.w * 0.92) / (2 + 1.24));
    const d = 1.24 * r;
    const x0 = box.x + (box.w - (2 * r + d)) / 2;
    const cxL = x0 + r;
    const cxR = cxL + d;
    [cxL, cxR].forEach((cx, i) => nodes.push({ kind: "ellipse", x: cx - r, y: cy - r, w: r * 2, h: r * 2, fill: series[i % series.length], opacity: 0.16, stroke: series[i % series.length], strokeWidth: 1.5 }));
    const lobes: Box[] = [
      { x: cxL - r + 0.2 * r, y: 0, w: cxR - r - 8 - (cxL - r + 0.2 * r), h: 0 },
      { x: cxL + r + 8, y: 0, w: cxR + r - 0.2 * r - (cxL + r + 8), h: 0 },
    ];
    groups.forEach((group, i) => {
      const lobe = lobes[i];
      const top = cy - r * 0.62;
      nodes.push(...txt(group.title, { x: lobe.x, y: top, w: lobe.w, h: 30 }, 18, C.ink, { bold: true, font: "heading", align: "center", edit: group.titleEdit }));
      const list = leaves(group).slice(0, 4);
      const ph = list.length ? Math.min(40, (r * 1.3 - 38) / list.length) : 0;
      list.forEach((point, j) => nodes.push(...txt(point.text, { x: lobe.x, y: top + 38 + j * ph, w: lobe.w, h: ph - 2 }, 13, C.ink, { align: "center", edit: point.edit })));
    });
    const ow = 2 * r - d - 14;
    if (shared) nodes.push(...txt(shared, { x: cxR - r + 7, y: cy - 50, w: ow, h: 100 }, 13, C.ink, { bold: true, align: "center", valign: "middle", edit: ["body"] }));
    else nodes.push({ kind: "icon", name: "link", x: (cxL + cxR) / 2 - 12, y: cy - 12, size: 24, color: C.muted });
    return nodes;
  }
  // Three sets: circles on the left, the sets' points listed on the right.
  const r = Math.min(box.h / 2.95, box.w * 0.17);
  const vcx = box.x + r * 1.6;
  const centers = [
    { x: vcx, y: cy - 0.5 * r },
    { x: vcx - 0.58 * r, y: cy + 0.48 * r },
    { x: vcx + 0.58 * r, y: cy + 0.48 * r },
  ];
  centers.forEach((p, i) => nodes.push({ kind: "ellipse", x: p.x - r, y: p.y - r, w: r * 2, h: r * 2, fill: series[i % series.length], opacity: 0.16, stroke: series[i % series.length], strokeWidth: 1.5 }));
  const titleBoxes: Box[] = [
    { x: centers[0].x - 0.6 * r, y: centers[0].y - 0.78 * r, w: 1.2 * r, h: 0.42 * r },
    { x: centers[1].x - 0.98 * r, y: centers[1].y + 0.12 * r, w: 0.86 * r, h: 0.5 * r },
    { x: centers[2].x + 0.12 * r, y: centers[2].y + 0.12 * r, w: 0.86 * r, h: 0.5 * r },
  ];
  groups.forEach((group, i) => nodes.push(...txt(group.title, titleBoxes[i], 13, C.ink, { bold: true, font: "heading", align: "center", valign: "middle", edit: group.titleEdit })));
  if (shared) nodes.push(...txt(shared, { x: vcx - 0.34 * r, y: cy - 0.12 * r, w: 0.68 * r, h: 0.4 * r }, 10, C.ink, { bold: true, align: "center", valign: "middle", edit: ["body"] }));
  const lx = vcx + 1.75 * r + 24;
  const lw = box.x + box.w - lx;
  const slot = box.h / groups.length;
  groups.forEach((group, i) => {
    const y = box.y + i * slot;
    const color = series[i % series.length];
    nodes.push({ kind: "ellipse", x: lx, y: y + 6, w: 12, h: 12, fill: color });
    nodes.push(...txt(group.title, { x: lx + 20, y, w: lw - 20, h: 24 }, 15, C.ink, { bold: true, font: "heading", edit: group.titleEdit }));
    const list = leaves(group).slice(0, 3);
    const ph = list.length ? Math.min(26, (slot - 30) / list.length) : 0;
    list.forEach((point, j) => nodes.push(...txt(point.text, { x: lx + 20, y: y + 28 + j * ph, w: lw - 20, h: ph - 2 }, 12, C.muted, { edit: point.edit })));
  });
  return nodes;
}

function buildSwot(ctx: Ctx): SceneNode[] {
  const { box, C, c, theme, series } = ctx;
  const groups = groupsFrom(c, false).slice(0, 4);
  const gap = 12;
  const qw = (box.w - gap) / 2;
  const qh = (box.h - gap) / 2;
  const palette = [C.positive, C.negative, C.accent, C.secondary !== C.accent ? C.secondary : series[2 % series.length]];
  const nodes: SceneNode[] = [];
  groups.forEach((group, i) => {
    const x = box.x + (i % 2) * (qw + gap);
    const y = box.y + Math.floor(i / 2) * (qh + gap);
    const color = palette[i];
    nodes.push({ kind: "rect", x, y, w: qw, h: qh, fill: color, opacity: 0.1, radius: ctx.radius });
    nodes.push({ kind: "rect", x, y, w: 5, h: qh, fill: color, radius: 0 });
    nodes.push({ kind: "ellipse", x: x + 18, y: y + 14, w: 34, h: 34, fill: color });
    nodes.push(...txt(group.title.charAt(0).toUpperCase(), { x: x + 18, y: y + 14, w: 34, h: 34 }, 16, readableOn(theme, color), { bold: true, font: "heading", align: "center", valign: "middle" }));
    nodes.push(...txt(group.title, { x: x + 62, y: y + 18, w: qw - 78, h: 26 }, 16, C.ink, { bold: true, font: "heading", edit: group.titleEdit }));
    const list = leaves(group).slice(0, 4);
    const ph = list.length ? Math.min(28, (qh - 64) / list.length) : 0;
    list.forEach((point, j) => {
      const py = y + 58 + j * ph;
      nodes.push({ kind: "ellipse", x: x + 22, y: py + 6, w: 5, h: 5, fill: color });
      nodes.push(...txt(point.text, { x: x + 34, y: py, w: qw - 50, h: ph - 2 }, 12, C.ink, { edit: point.edit }));
    });
  });
  return nodes;
}

function buildMatrix(ctx: Ctx): SceneNode[] {
  const { box, C, T, c } = ctx;
  const items = itemsFrom(c, "cards").slice(0, 4);
  const gx = box.x + 22;
  const gy = box.y + (clean(c.axes?.y) ? 20 : 0);
  const gw = box.w - 22;
  const gh = box.y + box.h - 24 - gy;
  const gap = 10;
  const qw = (gw - gap) / 2;
  const qh = (gh - gap) / 2;
  const nodes: SceneNode[] = [...arrow(gx - 12, gy + gh, gx - 12, gy, C.muted), ...arrow(gx, gy + gh + 12, gx + gw, gy + gh + 12, C.muted)];
  if (clean(c.axes?.y)) nodes.push(...txt(c.axes?.y, { x: gx, y: box.y, w: gw / 2, h: 14 }, 10, C.muted, { bold: true, upper: true, spacing: 1, edit: ["axes", "y"] }));
  if (clean(c.axes?.x)) nodes.push(...txt(c.axes?.x, { x: gx + gw / 2, y: gy + gh + 16, w: gw / 2, h: 14 }, 10, C.muted, { bold: true, upper: true, spacing: 1, align: "right", edit: ["axes", "x"] }));
  items.forEach((item, i) => {
    const x = gx + (i % 2) * (qw + gap);
    const y = gy + Math.floor(i / 2) * (qh + gap);
    const lead = i === 1;
    nodes.push({ kind: "rect", x, y, w: qw, h: qh, fill: lead ? C.primary : C.surface, stroke: lead ? undefined : C.line, strokeWidth: 0.75, radius: ctx.radius });
    nodes.push(...stack(ctx, item, { x: x + 18, y: y + 14, w: qw - 36, h: qh - 26 }, { peers: items, titleSize: 18, bodySize: T.body - 1, soloSize: T.body, color: lead ? C.onPrimary : C.ink, bodyColor: lead ? C.onPrimary : C.muted }));
  });
  return nodes;
}

function buildFishbone(ctx: Ctx): SceneNode[] {
  const { box, C, c } = ctx;
  const groups = groupsFrom(c, false).slice(0, 6);
  const n = groups.length;
  const effect = clean(c.body) ? { text: clean(c.body), edit: ["body"] as EditPath } : clean(c.kicker) ? { text: clean(c.kicker), edit: ["kicker"] as EditPath } : null;
  const headW = Math.min(170, box.w * 0.2);
  const headH = 92;
  const cy = box.y + box.h / 2;
  const spineX1 = box.x + box.w - headW;
  const nodes: SceneNode[] = [
    { kind: "line", x1: box.x, y1: cy, x2: spineX1 + 1, y2: cy, color: C.primary, width: 3 },
    { kind: "path", d: polygonPath([[spineX1, cy - headH / 2], [box.x + box.w - 20, cy - headH / 2], [box.x + box.w, cy], [box.x + box.w - 20, cy + headH / 2], [spineX1, cy + headH / 2]]), fill: C.primary, role: "fishbone-head" },
  ];
  if (effect) nodes.push(...txt(effect.text, { x: spineX1 + 12, y: cy - headH / 2 + 6, w: headW - 38, h: headH - 12 }, 14, C.onPrimary, { bold: true, font: "heading", align: "center", valign: "middle", edit: effect.edit }));
  else nodes.push({ kind: "icon", name: "target", x: spineX1 + headW / 2 - 24, y: cy - 14, size: 28, color: C.onPrimary });
  const topCount = Math.ceil(n / 2);
  const slots = Math.max(topCount, n - topCount);
  const slotW = (spineX1 - box.x - 16) / slots;
  const boneDX = Math.min(72, slotW * 0.34);
  groups.forEach((group, index) => {
    const top = index % 2 === 0;
    const j = Math.floor(index / 2);
    const xe = box.x + 8 + j * slotW;
    const ya = top ? box.y + 30 : box.y + box.h - 30;
    nodes.push({ kind: "line", x1: xe, y1: ya, x2: xe + boneDX, y2: cy, color: C.muted, width: 1.5 });
    nodes.push(...txt(group.title, { x: xe - 4, y: top ? box.y : box.y + box.h - 24, w: slotW - 14, h: 24 }, 13, C.accent, { bold: true, font: "heading", edit: group.titleEdit }));
    const list = leaves(group).slice(0, 4);
    const span = Math.abs(cy - ya) - 16;
    const rowH = list.length ? Math.min(24, span / list.length) : 0;
    list.forEach((point, k) => {
      // Points read top to bottom in source order on both sides of the spine.
      const py = top ? ya + 6 + k * rowH : ya - 6 - (list.length - k) * rowH;
      // Start right of the bone at the row's lowest point on the top side (highest on the bottom) so text never touches it.
      const edgeY = top ? py + rowH : py;
      const frac = Math.min(1, Math.abs(edgeY - ya) / Math.abs(cy - ya));
      const bx = xe + boneDX * frac + 10;
      nodes.push(...txt(point.text, { x: bx, y: py, w: xe + slotW - 16 - bx, h: rowH - 1 }, 11.5, C.ink, { edit: point.edit }));
    });
  });
  return nodes;
}

function buildGantt(ctx: Ctx): SceneNode[] {
  const { box, C, T, c, series } = ctx;
  const items = timelineItems(c).slice(0, 6);
  const n = items.length;
  const labelW = Math.min(300, box.w * 0.38);
  const gx = box.x + labelW + 16;
  const gw = box.x + box.w - gx;
  const colW = gw / n;
  const headH = 26;
  const rowsTop = box.y + headH + 8;
  const rowH = Math.min(62, (box.y + box.h - rowsTop) / n);
  const nodes: SceneNode[] = [];
  items.forEach((item, i) => nodes.push(...txt(item.period ?? num(i), { x: gx + i * colW + 4, y: box.y, w: colW - 8, h: 20 }, 11, C.accent, { bold: true, align: "center", edit: item.period ? item.periodEdit : undefined })));
  nodes.push({ kind: "line", x1: box.x, y1: box.y + headH, x2: box.x + box.w, y2: box.y + headH, color: C.line, width: 1 });
  for (let i = 1; i < n; i += 1) nodes.push({ kind: "line", x1: gx + i * colW, y1: rowsTop - 4, x2: gx + i * colW, y2: rowsTop + n * rowH - 4, color: C.line, width: 0.75, dash: true });
  items.forEach((item, i) => {
    const y = rowsTop + i * rowH;
    if (i % 2 === 0) nodes.push({ kind: "rect", x: box.x, y, w: box.w, h: rowH - 4, fill: C.surfaceAlt, opacity: 0.6, radius: 3 });
    nodes.push(...stack(ctx, { ...item, period: undefined }, { x: box.x + 10, y: y + 3, w: labelW - 14, h: rowH - 10 }, { peers: items, valign: "middle", titleSize: 13, bodySize: n > 4 ? 10 : 10.5, soloSize: 12 }));
    nodes.push({ kind: "rect", x: gx + i * colW + 4, y: y + 9, w: colW - 8, h: rowH - 22, fill: series[i % series.length], radius: Math.min(6, ctx.radius + 2) });
  });
  return nodes;
}

function buildTimelineVertical(ctx: Ctx): SceneNode[] {
  const { box, C, T, c } = ctx;
  const items = timelineItems(c).slice(0, 6);
  const n = items.length;
  const cx = box.x + box.w / 2;
  // Items alternate sides, so each may use almost two steps of height; spread them over the full column.
  // The last item keeps room for its own text inside the box (it must never run into the footer).
  const lastH = Math.min(110, box.h * 0.32);
  const step = n > 1 ? (box.h - lastH) / (n - 1) : box.h;
  const nodes: SceneNode[] = [{ kind: "line", x1: cx, y1: box.y + 2, x2: cx, y2: box.y + box.h - 2, color: C.line, width: 2 }];
  items.forEach((item, i) => {
    const y = box.y + i * step;
    const itemH = Math.min(124, 2 * step - 10, box.y + box.h - y);
    const left = i % 2 === 0;
    const dotY = y + 10;
    nodes.push({ kind: "line", x1: left ? cx - 26 : cx + 9, y1: dotY, x2: left ? cx - 9 : cx + 26, y2: dotY, color: C.line, width: 1.25 });
    nodes.push({ kind: "ellipse", x: cx - 7, y: dotY - 7, w: 14, h: 14, fill: i === 0 ? C.accent : C.primary, stroke: C.bg, strokeWidth: 2 });
    const tx = left ? box.x : cx + 32;
    const tw = box.w / 2 - 32;
    const align = left ? "right" : "left";
    nodes.push(...txt(item.period, { x: tx, y, w: tw, h: 18 }, 11.5, C.accent, { bold: true, align, edit: item.periodEdit }));
    nodes.push(...stack(ctx, { ...item, period: undefined }, { x: tx, y: y + 20, w: tw, h: itemH - 24 }, { peers: items, align, titleSize: 15, bodySize: n > 4 ? T.small - 0.5 : T.small }));
  });
  return nodes;
}

function buildSwimlane(ctx: Ctx): SceneNode[] {
  const { box, C, c } = ctx;
  const tiers = (c.tiers ?? []).map((tier, i) => ({ tier, i })).filter(({ tier }) => clean(tier.label) && tier.nodes?.some((node) => clean(node))).slice(0, 4);
  const n = tiers.length;
  const labelW = 136;
  const laneGap = 6;
  const laneH = (box.h - laneGap * (n - 1)) / n;
  const nodes: SceneNode[] = [];
  tiers.forEach(({ tier, i: tierIndex }, i) => {
    const y = box.y + i * (laneH + laneGap);
    const laneFill = i % 2 === 0 ? C.surfaceAlt : C.surface;
    nodes.push({ kind: "rect", x: box.x, y, w: box.w, h: laneH, fill: laneFill, stroke: C.line, strokeWidth: 0.5, radius: ctx.radius });
    nodes.push({ kind: "rect", x: box.x, y, w: labelW, h: laneH, fill: C.primary, radius: ctx.radius });
    nodes.push(...txt(tier.label, { x: box.x + 10, y, w: labelW - 20, h: laneH }, 13, C.onPrimary, { bold: true, font: "heading", align: "center", valign: "middle", edit: ["tiers", tierIndex, "label"] }));
    const items = tier.nodes.map((node, j) => ({ text: clean(node), j })).filter((node) => node.text).slice(0, 4);
    const k = items.length;
    const x0 = box.x + labelW + 22;
    const aw = box.x + box.w - 18 - x0;
    const arrowGap = 34;
    const nw = Math.min(190, (aw - arrowGap * (k - 1)) / k);
    const nh = Math.min(46, laneH - 14);
    const ny = y + (laneH - nh) / 2;
    items.forEach((node, j) => {
      const nx = x0 + j * (nw + arrowGap);
      nodes.push({ kind: "rect", x: nx, y: ny, w: nw, h: nh, fill: i % 2 === 0 ? C.surface : C.surfaceAlt, stroke: C.accent, strokeWidth: 1.25, radius: ctx.radius });
      nodes.push(...txt(node.text, { x: nx + 8, y: ny, w: nw - 16, h: nh }, 12, C.ink, { align: "center", valign: "middle", edit: ["tiers", tierIndex, "nodes", node.j] }));
      if (j < k - 1) nodes.push(...arrow(nx + nw + 4, ny + nh / 2, nx + nw + arrowGap - 4, ny + nh / 2, C.muted, { head: 7 }));
    });
  });
  return nodes;
}

function buildLayers(ctx: Ctx): SceneNode[] {
  const { box, C, T, c, theme, series } = ctx;
  type Row = { label: string; labelEdit: EditPath; chips: { text: string; edit: EditPath }[]; detail?: string; detailEdit?: EditPath };
  const tierRows: Row[] = (c.tiers ?? [])
    .map((tier, i) => ({ label: clean(tier.label), labelEdit: ["tiers", i, "label"] as EditPath, chips: (tier.nodes ?? []).map((node, j) => ({ text: clean(node), edit: ["tiers", i, "nodes", j] as EditPath })).filter((chip) => chip.text) }))
    .filter((row) => row.label);
  const rows: Row[] = (tierRows.length
    ? tierRows
    : itemsBy(c, STEP_ORDER).map((item) => ({ label: item.title ?? item.body ?? "", labelEdit: (item.title ? item.titleEdit : item.bodyEdit) ?? [], chips: [], detail: item.title ? item.body : undefined, detailEdit: item.bodyEdit }))
  ).slice(0, 5);
  const n = rows.length;
  const LW = Math.min(box.w * 0.42, 360);
  const skew = 26;
  const gap = 8;
  const sh = (box.h - gap * (n - 1)) / n;
  const nodes: SceneNode[] = [];
  rows.forEach((row, i) => {
    const y = box.y + i * (sh + gap);
    const fill = series[i % series.length];
    nodes.push({ kind: "path", d: polygonPath([[box.x + skew, y], [box.x + LW, y], [box.x + LW - skew, y + sh], [box.x, y + sh]]), fill, role: "layer" });
    nodes.push(...txt(row.label, { x: box.x + skew + 6, y, w: LW - skew * 2 - 12, h: sh }, 14, readableOn(theme, fill), { bold: true, font: "heading", align: "center", valign: "middle", edit: row.labelEdit }));
    const ymid = y + sh / 2;
    const x = box.x + LW + 32;
    const avail = box.x + box.w - x;
    if (!row.chips.length && !row.detail) return;
    nodes.push({ kind: "line", x1: box.x + LW - skew / 2 + 6, y1: ymid, x2: x - 8, y2: ymid, color: C.line, width: 1, dash: true });
    if (row.chips.length) {
      const chips = row.chips.slice(0, 4);
      const widths = chips.map((chip) => Math.min(avail, chip.text.length * 6.3 + 28));
      const total = widths.reduce((sum, w) => sum + w, 0) + 10 * (chips.length - 1);
      if (total <= avail) {
        let cx = x;
        chips.forEach((chip, j) => {
          nodes.push({ kind: "rect", x: cx, y: ymid - 14, w: widths[j], h: 28, fill: C.surface, stroke: C.line, strokeWidth: 0.75, radius: 14 });
          nodes.push(...txt(chip.text, { x: cx + 10, y: ymid - 14, w: widths[j] - 20, h: 28 }, 11.5, C.ink, { align: "center", valign: "middle", edit: chip.edit }));
          cx += widths[j] + 10;
        });
      } else {
        nodes.push(...txt(chips.map((chip) => chip.text).join("  ·  "), { x, y, w: avail, h: sh }, 12, C.ink, { valign: "middle" }));
      }
    } else {
      nodes.push(...txt(row.detail, { x, y, w: avail, h: sh }, T.small + 0.5, C.muted, { valign: "middle", edit: row.detailEdit }));
    }
  });
  return nodes;
}

function buildDashboard(ctx: Ctx): SceneNode[] {
  const { box, C, c, series } = ctx;
  const metrics = (c.metrics ?? []).map((metric, i) => ({ metric, i })).filter(({ metric }) => clean(metric.value) || clean(metric.label)).slice(0, 4);
  const chart = c.chart?.data?.length ? c.chart : null;
  const k = metrics.length;
  const gap = 14;
  const tw = (box.w - gap * (k - 1)) / Math.max(1, k);
  const th = chart ? 118 : Math.min(box.h, 236);
  const ty = chart ? box.y : box.y + (box.h - th) / 2;
  const icons = pickIcons(metrics.map(({ metric }) => ({ text: `${metric.label} ${metric.note ?? ""}`, title: metric.label })));
  const nodes: SceneNode[] = [];
  metrics.forEach(({ metric, i }, j) => {
    const x = box.x + j * (tw + gap);
    const color = series[j % series.length];
    nodes.push({ kind: "rect", x, y: ty, w: tw, h: th, fill: C.surface, stroke: C.line, strokeWidth: 0.75, radius: ctx.radius });
    nodes.push({ kind: "rect", x, y: ty + th - 5, w: tw, h: 5, fill: color, radius: 0 });
    nodes.push({ kind: "icon", name: icons[j], x: x + tw - 36, y: ty + 14, size: 20, color });
    nodes.push(...txt(metric.label, { x: x + 16, y: ty + 14, w: tw - 60, h: 30 }, 10.5, C.muted, { bold: true, upper: true, spacing: 0.6, edit: ["metrics", i, "label"] }));
    nodes.push(...txt(metric.value, { x: x + 16, y: ty + (chart ? 44 : 60), w: tw - 32, h: chart ? 40 : 70 }, chart ? 30 : 42, C.ink, { bold: true, font: "heading", edit: ["metrics", i, "value"] }));
    const note = [clean(metric.delta), clean(metric.note)].filter(Boolean).join(" · ");
    nodes.push(...txt(note, { x: x + 16, y: ty + (chart ? 86 : 136), w: tw - 32, h: chart ? 22 : th - 150 }, 11, C.muted));
  });
  if (chart) {
    const data = chart.data.slice(0, 6);
    const y0 = box.y + th + 18;
    const caption = clean(chart.caption);
    const ah = box.y + box.h - y0 - (caption ? 18 : 0);
    const max = Math.max(1, ...data.map((point) => Math.abs(point.value)));
    const labelW = 150;
    const rowH = ah / data.length;
    const barMax = box.w - labelW - 74;
    data.forEach((point, j) => {
      const y = y0 + j * rowH;
      const w = Math.max(4, (barMax * Math.abs(point.value)) / max);
      nodes.push(...txt(point.label, { x: box.x, y, w: labelW - 12, h: rowH }, 11, C.ink, { valign: "middle" }));
      nodes.push({ kind: "rect", x: box.x + labelW, y: y + rowH * 0.2, w, h: rowH * 0.6, fill: Math.abs(point.value) === max ? C.accent : C.primary, radius: 2 });
      nodes.push(...txt(`${point.value}${chart.unit ?? ""}`, { x: box.x + labelW + w + 6, y, w: 68, h: rowH }, 11, C.ink, { bold: true, valign: "middle" }));
    });
    if (caption) nodes.push(...txt(caption, { x: box.x, y: box.y + box.h - 15, w: box.w, h: 15 }, 9, C.muted, { italic: true }));
  }
  return nodes;
}

/* ── Registry and entry points ───────────────────────────────────────────── */

const metricCount = (c: SlideContent) => (c.metrics ?? []).filter((metric) => clean(metric.value)).length;

export const SCENE_SPECS: Record<SceneLayoutId, Spec> = {
  statement: { label: "Statement", titled: true, min: 1, max: 1, count: (c) => (clean(c.body) ? 1 : 0), build: buildStatement },
  "big-number": { label: "Big number", titled: true, min: 1, max: 3, count: (c) => (hasDigit(c.metrics?.[0]?.value) ? metricCount(c) : 0), build: buildBigNumber },
  split: { label: "Split screen", titled: false, min: 2, max: 2, count: (c) => groupsFrom(c, false).length, build: buildSplit },
  "image-full": { label: "Full-bleed image", titled: false, min: 1, max: 1, count: (c) => (hasSlideImage(c) ? 1 : 0), build: buildImageFull },
  editorial: { label: "Editorial", titled: true, min: 2, max: 6, count: (c) => (clean(c.body) ? (c.bullets ?? []).filter((b) => clean(b)).length : 0), build: buildEditorial },
  "icon-grid": { label: "Icon grid", titled: true, min: 3, max: 6, count: (c) => itemsBy(c, CARD_ORDER).length, build: buildIconGrid },
  summary: { label: "Visual summary", titled: true, min: 2, max: 4, count: (c) => itemsBy(c, ["cards", "bullets", "steps"]).length, build: buildSummary },
  "step-list": { label: "Step-by-step", titled: true, min: 2, max: 6, count: (c) => itemsBy(c, LIST_ORDER).length, build: buildStepList },
  staircase: { label: "Staircase", titled: true, min: 3, max: 5, count: (c) => itemsBy(c, STEP_ORDER).length, build: buildStaircase },
  cycle: { label: "Cycle", titled: true, min: 3, max: 6, count: (c) => itemsBy(c, STEP_ORDER).length, build: buildCycle },
  funnel: { label: "Funnel", titled: true, min: 3, max: 5, count: (c) => itemsBy(c, STEP_ORDER).length, build: buildFunnel },
  pyramid: { label: "Pyramid", titled: true, min: 3, max: 5, count: (c) => itemsBy(c, STEP_ORDER).length, build: buildPyramid },
  hub: { label: "Hub and spoke", titled: true, min: 3, max: 6, count: (c) => itemsBy(c, CARD_ORDER).length, build: buildHub },
  mindmap: { label: "Mind map", titled: true, min: 3, max: 6, count: (c) => groupsFrom(c).length, build: buildMindmap },
  tree: { label: "Tree diagram", titled: true, min: 2, max: 5, count: (c) => groupsFrom(c).length, build: buildTree },
  venn: { label: "Venn diagram", titled: true, min: 2, max: 3, count: (c) => groupsFrom(c, false).length, build: buildVenn },
  swot: { label: "SWOT matrix", titled: true, min: 4, max: 4, count: (c) => groupsFrom(c, false).length, build: buildSwot },
  matrix: { label: "Quadrant matrix", titled: true, min: 4, max: 4, count: (c) => itemsFrom(c, "cards").length, build: buildMatrix },
  fishbone: { label: "Fishbone", titled: true, min: 3, max: 6, count: (c) => groupsFrom(c, false).length, build: buildFishbone },
  gantt: { label: "Gantt roadmap", titled: true, min: 3, max: 6, count: (c) => timelineItems(c).length, build: buildGantt },
  "timeline-vertical": { label: "Vertical timeline", titled: true, min: 3, max: 6, count: (c) => timelineItems(c).length, build: buildTimelineVertical },
  swimlane: { label: "Swimlane", titled: true, min: 2, max: 4, count: (c) => (c.tiers ?? []).filter((tier) => clean(tier.label) && tier.nodes?.some((node) => clean(node))).length, build: buildSwimlane },
  layers: { label: "Layered stack", titled: true, min: 2, max: 5, count: (c) => ((c.tiers ?? []).filter((tier) => clean(tier.label)).length || itemsBy(c, STEP_ORDER).length), build: buildLayers },
  dashboard: { label: "Dashboard", titled: true, min: 2, max: 4, count: (c) => (c.metrics ?? []).filter((metric) => clean(metric.value) || clean(metric.label)).length, build: buildDashboard },
};

/** The layout has the content it renders (more items than it shows are truncated, never invented). */
export function sceneCompatible(layout: SceneLayoutId, content: SlideContent): boolean {
  const spec = SCENE_SPECS[layout];
  return spec.count(content) >= spec.min;
}

/** The content fits the layout's capacity exactly (nothing would be dropped). */
export function sceneFits(layout: SceneLayoutId, content: SlideContent): boolean {
  const spec = SCENE_SPECS[layout];
  const count = spec.count(content);
  return count >= spec.min && count <= spec.max;
}

/** Layouts that place the body text themselves (a statement, a lead paragraph, an overlap, an effect…). */
function bodyIsOwn(layout: SceneLayoutId, content: SlideContent): boolean {
  if (["statement", "editorial", "split", "image-full", "venn", "fishbone"].includes(layout)) return true;
  if (layout === "big-number") return (content.metrics ?? []).filter((metric) => clean(metric.value)).length <= 1;
  return false;
}

/**
 * Why the layout would hide part of the content, or null when everything the slide holds is shown.
 * (Body text is never hidden: layouts that do not place it themselves show it as a lead line.)
 */
export function sceneHides(layout: SceneLayoutId, content: SlideContent): string | null {
  const spec = SCENE_SPECS[layout];
  const count = spec.count(content);
  if (count > spec.max) return `shows at most ${spec.max} items`;
  const bullets = (content.bullets ?? []).filter((bullet) => clean(bullet)).length;
  const metrics = (content.metrics ?? []).filter((metric) => clean(metric.value)).length;
  const cardsWithMetric = (content.cards ?? []).some((card) => clean(card.metric));
  const mixedColumns = (content.columns ?? []).some((column) => clean(column.body) && (column.points ?? []).some((point) => clean(point)));
  const maxLeaves = (limit: number) => (content.columns ?? []).some((column) => (column.points ?? []).filter((point) => clean(point)).length > limit);
  switch (layout) {
    case "statement":
      return bullets > (hasSlideImage(content) ? 0 : 4) ? "shows up to four side points (none beside a picture)" : null;
    case "big-number":
      if (metrics > 1 && bullets) return "points are not shown beside several figures";
      return bullets > 3 ? "shows up to three points" : null;
    case "hub":
    case "summary":
    case "matrix":
      return cardsWithMetric ? "card metrics are not shown" : null;
    case "mindmap":
    case "tree":
    case "venn":
    case "swot":
    case "fishbone":
      if (mixedColumns) return "a column's sentence is not shown beside its points";
      return maxLeaves(layout === "venn" && count === 3 ? 3 : 4) ? "shows up to four points per branch" : null;
    case "swimlane":
      return (content.tiers ?? []).some((tier) => (tier.nodes ?? []).filter((node) => clean(node)).length > 4) ? "shows up to four steps per lane" : null;
    case "layers":
      return (content.tiers ?? []).some((tier) => (tier.nodes ?? []).filter((node) => clean(node)).length > 4) ? "shows up to four items per layer" : null;
    case "dashboard":
      return (content.chart?.data?.length ?? 0) > 6 ? "shows up to six chart bars" : null;
    default:
      return null;
  }
}

export function contentBox(theme: ThemeTokens, content: SlideContent): Box {
  const m = theme.spacing.margin;
  const top = 196;
  const bottom = clean(content.footnote) ? 466 : 490;
  return { x: m, y: top, w: SLIDE_W - m * 2, h: bottom - top };
}

export function buildScene(input: {
  layout: string;
  title: string;
  eyebrow?: string | null;
  content: SlideContent;
  theme: ThemeTokens;
  page?: number;
  total?: number;
  deckTitle?: string;
  /** Leave out the header/footer chrome (the exporter draws its own). */
  chrome?: boolean;
}): Scene | null {
  if (!isSceneLayout(input.layout)) return null;
  const layout = input.layout;
  return withSceneFonts(input.theme.fonts, () => sceneFor({ ...input, layout }));
}

function sceneFor(input: Parameters<typeof buildScene>[0] & { layout: SceneLayoutId }): Scene {
  const spec = SCENE_SPECS[input.layout];
  const { theme, content } = input;
  const title = input.title || content.title || "";
  const eyebrow = clean(input.eyebrow ?? content.eyebrow) || undefined;
  let box = contentBox(theme, content);
  const lead: SceneNode[] = [];
  if (spec.titled && clean(content.body) && !bodyIsOwn(input.layout, content) && spec.count(content) >= spec.min) {
    // The slide's framing sentence leads the diagram instead of being dropped.
    lead.push(...txt(content.body, { x: box.x, y: box.y - 4, w: box.w * 0.86, h: 40 }, Math.min(theme.type.body, 15), theme.colors.muted, { edit: ["body"] }));
    box = { ...box, y: box.y + 48, h: box.h - 48 };
  }
  const ctx: Ctx = {
    theme,
    c: content,
    title,
    eyebrow,
    box,
    m: theme.spacing.margin,
    C: theme.colors,
    T: theme.type,
    series: seriesColors(theme),
    radius: Math.min(theme.spacing.radius, 14),
  };
  const nodes: SceneNode[] = [];
  if (spec.titled && input.chrome !== false) {
    nodes.push(...sceneChrome(theme, { eyebrow, title, page: input.page ?? 1, total: input.total ?? 1, deckTitle: input.deckTitle ?? "" }));
  }
  nodes.push(...lead);
  if (spec.count(content) >= spec.min) nodes.push(...spec.build(ctx));
  else nodes.push(...txt(content.body ?? (content.bullets ?? []).join(" · "), box, theme.type.body, theme.colors.ink, { edit: content.body ? ["body"] : undefined }));
  if (spec.titled && clean(content.footnote)) {
    nodes.push(...txt(content.footnote, { x: box.x, y: 474, w: box.w, h: 18 }, theme.type.caption + 1, theme.colors.muted, { italic: true, edit: ["footnote"] }));
  }
  return { layout: input.layout, titled: spec.titled, nodes };
}

/** Text quality of a scene: overflowing blocks and the smallest fitted size (used to reject layouts that would cram). */
export function sceneQuality(scene: Scene): { overflow: number; minSize: number; texts: SceneText[] } {
  const texts = scene.nodes.filter((node): node is SceneText => node.kind === "text" && !node.chrome);
  return {
    overflow: texts.filter((node) => node.overflow).length,
    minSize: texts.reduce((min, node) => Math.min(min, node.size), 99),
    texts,
  };
}
