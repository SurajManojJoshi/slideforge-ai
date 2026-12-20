/**
 * Infographic generation: turns a slide's own content into a visual explanation, drawn as SVG in the deck's colours.
 *
 *  - stats      : 2–4 numbers found on the slide (metrics, or points that contain a figure) → large number tiles
 *  - flow       : steps or a timeline → numbered stages joined by arrows
 *  - comparison : two or three columns → side-by-side panels
 *  - points     : 3–4 key points → a numbered grid
 *
 * Nothing is invented: every number and word comes from the slide. The SVG goes through the same sanitiser and
 * picture-diagram path as Mermaid images (crisp on screen, rasterised for PowerPoint).
 */
import type { SlideContent, ThemeTokens } from "@/lib/types";

export type InfographicKind = "stats" | "flow" | "comparison" | "points";
export type Infographic = { kind: InfographicKind; svg: string; alt: string; items: number };

const W = 880;
const H = 300;
const FONT = "Segoe UI, Arial, Helvetica, sans-serif";

const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Greedy word wrap into at most `maxLines` lines of ~`maxChars` characters (ellipsis when cut). */
export function wrap(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if ((line ? `${line} ${word}` : word).length > maxChars && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);
  const used = lines.join(" ").split(" ").length;
  if (used < words.length && lines.length) lines[lines.length - 1] = `${lines[lines.length - 1].replace(/[.,;:]$/, "")}…`;
  return lines;
}

function textBlock(lines: string[], x: number, y: number, opts: { size: number; colour: string; weight?: number; anchor?: "start" | "middle"; lineHeight?: number }) {
  const lh = opts.lineHeight ?? opts.size * 1.25;
  return lines
    .map((line, index) => `<text x="${x}" y="${(y + index * lh).toFixed(1)}" font-family="${FONT}" font-size="${opts.size}" font-weight="${opts.weight ?? 400}" fill="${opts.colour}" text-anchor="${opts.anchor ?? "start"}">${esc(line)}</text>`)
    .join("");
}

const NUMBER = /(?:[$€£₹]\s?)?\d[\d.,]*\s?(?:%|x|×|k|m|bn|million|billion|thousand|crore|lakh|hours?|days?|years?|times)?/i;

function statsFrom(content: SlideContent): { value: string; label: string }[] {
  const fromMetrics = (content.metrics ?? [])
    .filter((metric) => /\d/.test(metric.value))
    .map((metric) => ({ value: metric.value.trim().slice(0, 12), label: metric.label }));
  if (fromMetrics.length >= 2) return fromMetrics.slice(0, 4);
  const sentences = [...(content.bullets ?? []), ...(content.cards ?? []).map((card) => `${card.title}: ${card.body}`)];
  const found: { value: string; label: string }[] = [];
  for (const sentence of sentences) {
    const match = sentence.match(NUMBER);
    if (!match || !/\d/.test(match[0])) continue;
    const label = sentence.replace(match[0], "").replace(/^[\s:–—-]+|[\s.]+$/g, "").replace(/\s{2,}/g, " ");
    if (label.length < 4) continue;
    found.push({ value: match[0].trim().slice(0, 12), label });
    if (found.length === 4) break;
  }
  return found.length >= 2 ? found : [];
}

function frame(theme: ThemeTokens, body: string, title: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><title>${esc(title)}</title><rect width="${W}" height="${H}" rx="14" fill="${theme.colors.surface}"/>${body}</svg>`;
}

function statsSvg(items: { value: string; label: string }[], theme: ThemeTokens) {
  const gap = 18;
  const tileW = (W - 40 - gap * (items.length - 1)) / items.length;
  return items
    .map((item, index) => {
      const x = 20 + index * (tileW + gap);
      const fill = index === 0 ? theme.colors.primary : theme.colors.bg;
      const ink = index === 0 ? theme.colors.onPrimary : theme.colors.ink;
      const accent = index === 0 ? theme.colors.onPrimary : theme.colors.accent;
      const size = item.value.length > 7 ? 40 : 52;
      return [
        `<rect x="${x.toFixed(1)}" y="30" width="${tileW.toFixed(1)}" height="240" rx="16" fill="${fill}" stroke="${theme.colors.line}" stroke-width="1"/>`,
        `<rect x="${(x + 22).toFixed(1)}" y="52" width="36" height="5" rx="2" fill="${accent}"/>`,
        `<text x="${(x + 22).toFixed(1)}" y="${size + 88}" font-family="${FONT}" font-size="${size}" font-weight="800" fill="${accent}">${esc(item.value)}</text>`,
        textBlock(wrap(item.label, Math.max(14, Math.floor(tileW / 9.5)), 3), x + 22, size + 128, { size: 16, colour: ink, weight: 500 }),
      ].join("");
    })
    .join("");
}

function flowSvg(items: { title: string; detail?: string }[], theme: ThemeTokens) {
  const n = items.length;
  const slot = (W - 40) / n;
  const out: string[] = [];
  items.forEach((item, index) => {
    const cx = 20 + slot * index + slot / 2;
    const fill = index === 0 ? theme.colors.primary : theme.colors.accent;
    if (index < n - 1) {
      const x1 = cx + 34;
      const x2 = cx + slot - 34;
      out.push(`<line x1="${x1.toFixed(1)}" y1="78" x2="${(x2 - 8).toFixed(1)}" y2="78" stroke="${theme.colors.muted}" stroke-width="3" stroke-linecap="round"/>`);
      out.push(`<path d="M ${(x2 - 10).toFixed(1)} 70 L ${x2.toFixed(1)} 78 L ${(x2 - 10).toFixed(1)} 86 Z" fill="${theme.colors.muted}"/>`);
    }
    out.push(`<circle cx="${cx.toFixed(1)}" cy="78" r="30" fill="${fill}"/>`);
    out.push(`<text x="${cx.toFixed(1)}" y="88" font-family="${FONT}" font-size="26" font-weight="800" fill="${theme.colors.onPrimary}" text-anchor="middle">${index + 1}</text>`);
    const chars = Math.max(10, Math.floor(slot / 9));
    out.push(textBlock(wrap(item.title, chars, 2), cx, 140, { size: 17, colour: theme.colors.ink, weight: 700, anchor: "middle" }));
    if (item.detail) out.push(textBlock(wrap(item.detail, Math.floor(chars * 1.15), 4), cx, 190, { size: 13, colour: theme.colors.muted, anchor: "middle", lineHeight: 17 }));
  });
  return out.join("");
}

function comparisonSvg(columns: { title: string; points?: string[]; body?: string }[], theme: ThemeTokens) {
  const n = columns.length;
  const gap = 20;
  const colW = (W - 40 - gap * (n - 1)) / n;
  return columns
    .map((column, index) => {
      const x = 20 + index * (colW + gap);
      const headFill = index === 0 ? theme.colors.muted : index === 1 ? theme.colors.primary : theme.colors.accent;
      const points = (column.points?.length ? column.points : column.body ? [column.body] : []).slice(0, 4);
      const chars = Math.max(18, Math.floor(colW / 8.4));
      let y = 104;
      const rows = points
        .map((point) => {
          const lines = wrap(point, chars, 2);
          const block = `<circle cx="${(x + 24).toFixed(1)}" cy="${(y - 5).toFixed(1)}" r="4" fill="${headFill}"/>${textBlock(lines, x + 38, y, { size: 14, colour: theme.colors.ink, lineHeight: 18 })}`;
          y += lines.length * 18 + 14;
          return block;
        })
        .join("");
      return [
        `<rect x="${x.toFixed(1)}" y="20" width="${colW.toFixed(1)}" height="260" rx="14" fill="${theme.colors.bg}" stroke="${theme.colors.line}"/>`,
        `<rect x="${x.toFixed(1)}" y="20" width="${colW.toFixed(1)}" height="54" rx="14" fill="${headFill}"/>`,
        `<rect x="${x.toFixed(1)}" y="56" width="${colW.toFixed(1)}" height="18" fill="${headFill}"/>`,
        textBlock(wrap(column.title, chars, 1), x + 20, 54, { size: 19, colour: theme.colors.onPrimary, weight: 800 }),
        rows,
      ].join("");
    })
    .join("");
}

function pointsSvg(points: string[], theme: ThemeTokens) {
  const n = points.length;
  const cols = n === 4 ? 2 : n;
  const rows = n === 4 ? 2 : 1;
  const gap = 16;
  const cellW = (W - 40 - gap * (cols - 1)) / cols;
  const cellH = (H - 40 - gap * (rows - 1)) / rows;
  return points
    .map((point, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const x = 20 + col * (cellW + gap);
      const y = 20 + row * (cellH + gap);
      const fill = index % 2 === 0 ? theme.colors.primary : theme.colors.accent;
      const chars = Math.max(16, Math.floor((cellW - 90) / 8.6));
      const lines = wrap(point, chars, rows === 2 ? 3 : 6);
      const textTop = y + cellH / 2 - ((lines.length - 1) * 19) / 2 + 5;
      return [
        `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${cellW.toFixed(1)}" height="${cellH.toFixed(1)}" rx="14" fill="${theme.colors.bg}" stroke="${theme.colors.line}"/>`,
        `<circle cx="${(x + 44).toFixed(1)}" cy="${(y + cellH / 2).toFixed(1)}" r="24" fill="${fill}"/>`,
        `<text x="${(x + 44).toFixed(1)}" y="${(y + cellH / 2 + 8).toFixed(1)}" font-family="${FONT}" font-size="22" font-weight="800" fill="${theme.colors.onPrimary}" text-anchor="middle">${index + 1}</text>`,
        textBlock(lines, x + 82, textTop, { size: 15, colour: theme.colors.ink, weight: 500, lineHeight: 19 }),
      ].join("");
    })
    .join("");
}

/** `only` restricts the result to one kind (the infographic tool's type picker); null when the content does not fit it. */
export function buildInfographic(slide: { title: string; content: SlideContent }, theme: ThemeTokens, only?: InfographicKind): Infographic | null {
  const c = slide.content;
  const title = slide.title || c.title || "Infographic";
  const allow = (kind: InfographicKind) => !only || only === kind;
  const stats = allow("stats") ? statsFrom(c) : [];
  if (stats.length >= 2) {
    return { kind: "stats", svg: frame(theme, statsSvg(stats, theme), title), alt: `Infographic: ${stats.map((item) => `${item.value} ${item.label}`).join("; ")}`.slice(0, 200), items: stats.length };
  }
  const steps = c.steps?.length ? c.steps.map((step) => ({ title: step.title, detail: step.detail })) : c.timeline?.length ? c.timeline.map((item) => ({ title: `${item.period}: ${item.title}`, detail: item.detail })) : [];
  if (steps.length >= 3 && allow("flow")) {
    const picked = steps.slice(0, 5);
    return { kind: "flow", svg: frame(theme, flowSvg(picked, theme), title), alt: `Infographic: ${picked.map((step, index) => `${index + 1}. ${step.title}`).join(" → ")}`.slice(0, 200), items: picked.length };
  }
  const columns = (c.columns ?? []).filter((column) => column.title && ((column.points?.length ?? 0) > 0 || column.body));
  if (columns.length >= 2 && allow("comparison")) {
    const picked = columns.slice(0, 3);
    return { kind: "comparison", svg: frame(theme, comparisonSvg(picked, theme), title), alt: `Infographic comparing ${picked.map((column) => column.title).join(" and ")}`.slice(0, 200), items: picked.length };
  }
  const points = [...(c.bullets ?? []), ...(c.cards ?? []).map((card) => `${card.title} — ${card.body}`)].filter((point) => point.trim().length > 3).slice(0, 4);
  if (points.length >= 3 && allow("points")) {
    return { kind: "points", svg: frame(theme, pointsSvg(points, theme), title), alt: `Infographic of ${points.length} key points: ${title}`.slice(0, 200), items: points.length };
  }
  return null;
}
