import sharp from "sharp";
import type { ThemeTokens } from "@/lib/types";
import { contrastRatio } from "@/lib/themes";
import type { RecordedBox, RenderIssue, RenderMetrics, SlideGeometry } from "@/lib/render/types";

const SLIDE_W = 960;
const SLIDE_H = 540;
const SAFE = 28; // design px; anything closer to an edge is at risk of projector cropping
const FOOTER_BAND = 40; // footer/page-number chrome deliberately sits here
const MIN_FONT = 9;
/** Layouts that are meant to be sparse: whitespace and a centred reading are intentional. */
const SPARSE_LAYOUTS = new Set(["title", "section", "quote", "qa", "references"]);
/** Layouts whose rows are deliberately asymmetric (labels vs locators). */
const ASYMMETRIC_LAYOUTS = new Set(["references", "case-study", "quote", "diagram", "timeline"]);
const isChrome = (box: RecordedBox) => box.y >= SLIDE_H - FOOTER_BAND;
const isLabel = (box: RecordedBox) => (box.words ?? 0) <= 6;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapLines(text: string, boxWidth: number, fontSize: number): string[] {
  const maxChars = Math.max(6, Math.floor((boxWidth * 72) / (fontSize * 0.51)));
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length > maxChars && current) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

/** Builds an SVG that mirrors the exported geometry, so the raster is the exported slide. */
export function geometryToSvg(geometry: SlideGeometry, theme: ThemeTokens): string {
  const parts: string[] = [];
  parts.push(`<rect width="${SLIDE_W}" height="${SLIDE_H}" fill="${theme.colors.bg}"/>`);
  for (const box of geometry.boxes) {
    if (box.kind === "panel") {
      parts.push(
        `<rect x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" width="${Math.max(0, box.w).toFixed(1)}" height="${Math.max(0, box.h).toFixed(1)}" rx="${theme.spacing.radius}" fill="${box.fill ?? theme.colors.surface}" ${box.line ? `stroke="${box.line}" stroke-width="1"` : ""}/>`,
      );
    } else if (box.kind === "line") {
      parts.push(`<rect x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" width="${Math.max(0, box.w).toFixed(1)}" height="${Math.max(1, box.h).toFixed(1)}" fill="${box.line ?? theme.colors.line}"/>`);
    } else if (box.kind === "table") {
      parts.push(`<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="4" fill="${theme.colors.surface}" stroke="${theme.colors.line}"/>`);
      const rowHeight = box.h / 6;
      for (let row = 1; row < 6; row += 1) {
        parts.push(`<line x1="${box.x}" x2="${box.x + box.w}" y1="${box.y + row * rowHeight}" y2="${box.y + row * rowHeight}" stroke="${theme.colors.line}" stroke-width="1"/>`);
      }
      parts.push(`<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${rowHeight}" fill="${theme.colors.primary}"/>`);
    } else if (box.kind === "chart") {
      const bars = 6;
      const barWidth = box.w / (bars * 1.8);
      for (let index = 0; index < bars; index += 1) {
        const height = box.h * (0.35 + ((index * 37) % 60) / 100);
        parts.push(
          `<rect x="${box.x + index * (box.w / bars) + barWidth / 2}" y="${box.y + box.h - height}" width="${barWidth}" height="${height}" rx="3" fill="${theme.colors.palette[index % theme.colors.palette.length]}"/>`,
        );
      }
    } else if (box.kind === "text" && box.text) {
      const size = box.fittedSize ?? box.size ?? 14;
      const lines = wrapLines(box.text, box.w, size);
      const lineHeight = size * 1.22;
      const maxLines = Math.max(1, Math.floor(box.h / lineHeight));
      const visible = lines.slice(0, maxLines + 1);
      const anchor = box.align === "center" ? "middle" : box.align === "right" ? "end" : "start";
      const x = box.align === "center" ? box.x + box.w / 2 : box.align === "right" ? box.x + box.w : box.x;
      visible.forEach((line, index) => {
        parts.push(
          `<text x="${x.toFixed(1)}" y="${(box.y + size * 0.92 + index * lineHeight).toFixed(1)}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${size.toFixed(1)}" font-weight="${box.bold ? 700 : 400}" fill="${box.color ?? theme.colors.ink}" text-anchor="${anchor}">${escapeXml(line)}</text>`,
        );
      });
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SLIDE_W}" height="${SLIDE_H}" viewBox="0 0 ${SLIDE_W} ${SLIDE_H}">${parts.join("")}</svg>`;
}

export async function rasterizeSvg(svg: string, width = 1280): Promise<{ png: Buffer; width: number; height: number }> {
  const png = await sharp(Buffer.from(svg)).resize({ width }).png({ compressionLevel: 9 }).toBuffer();
  const meta = await sharp(png).metadata();
  return { png, width: meta.width ?? width, height: meta.height ?? Math.round((width * SLIDE_H) / SLIDE_W) };
}

/** Pixel-level checks that geometry cannot see: real ink coverage, edge emptiness, rendered contrast. */
async function pixelMetrics(png: Buffer, theme: ThemeTokens): Promise<Pick<RenderMetrics, "inkCoverage" | "whitespace" | "meanLuminance" | "topBandEmpty" | "bottomBandEmpty" | "edgeMargins">> {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const channels = info.channels;
  const background = theme.colors.bg.replace("#", "");
  const bg = [parseInt(background.slice(0, 2), 16), parseInt(background.slice(2, 4), 16), parseInt(background.slice(4, 6), 16)];
  const width = info.width;
  const height = info.height;
  let ink = 0;
  let luminance = 0;
  const rowInk = new Array<number>(height).fill(0);
  const colInk = new Array<number>(width).fill(0);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * channels;
      const r = data[offset];
      const g = data[offset + 1];
      const b = data[offset + 2];
      luminance += 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const distance = Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]);
      if (distance > 24) {
        ink += 1;
        rowInk[y] += 1;
        colInk[x] += 1;
      }
    }
  }
  const total = width * height;
  const rowThreshold = width * 0.01;
  const colThreshold = height * 0.01;
  const topBand = rowInk.slice(0, Math.floor(height * 0.12));
  const bottomBand = rowInk.slice(Math.floor(height * 0.88));
  const firstInkRow = rowInk.findIndex((count) => count > rowThreshold);
  const lastInkRow = height - 1 - [...rowInk].reverse().findIndex((count) => count > rowThreshold);
  const firstInkCol = colInk.findIndex((count) => count > colThreshold);
  const lastInkCol = width - 1 - [...colInk].reverse().findIndex((count) => count > colThreshold);
  const scale = SLIDE_W / width;
  return {
    inkCoverage: Number((ink / total).toFixed(4)),
    whitespace: Number((1 - ink / total).toFixed(4)),
    meanLuminance: Math.round(luminance / total),
    topBandEmpty: topBand.every((count) => count <= rowThreshold),
    bottomBandEmpty: bottomBand.every((count) => count <= rowThreshold),
    edgeMargins: {
      top: Math.max(0, Math.round((firstInkRow < 0 ? height : firstInkRow) * scale)),
      bottom: Math.max(0, Math.round((height - 1 - (lastInkRow < 0 ? 0 : lastInkRow)) * scale)),
      left: Math.max(0, Math.round((firstInkCol < 0 ? width : firstInkCol) * scale)),
      right: Math.max(0, Math.round((width - 1 - (lastInkCol < 0 ? 0 : lastInkCol)) * scale)),
    },
  };
}

function boxesOverlap(a: RecordedBox, b: RecordedBox): number {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return x * y;
}

/** Geometry audit derived from the export recorder. */
export function auditGeometry(geometry: SlideGeometry, theme: ThemeTokens): RenderIssue[] {
  const issues: RenderIssue[] = [];
  const texts = geometry.boxes.filter((box) => box.kind === "text" && box.text?.trim());
  const content = geometry.boxes.filter((box) => ["text", "table", "chart"].includes(box.kind));

  for (const box of texts) {
    if (box.overflow) {
      issues.push({
        code: "text-overflow",
        severity: "major",
        message: `Text block overflows its frame even at the fitted ${box.fittedSize?.toFixed(1)}pt: “${(box.text ?? "").slice(0, 60)}…”`,
        fix: "Shorten the copy or give the block more vertical space.",
        box,
      });
    }
    const fittedSize = box.fittedSize ?? box.size ?? 12;
    const floor = isChrome(box) || isLabel(box) ? 7.5 : MIN_FONT;
    if (fittedSize < floor) {
      issues.push({
        code: "below-legible-size",
        severity: isChrome(box) || isLabel(box) ? "minor" : "major",
        message: `Text is set at ${fittedSize.toFixed(1)}pt, below the ${floor}pt legibility floor for its role.`,
        fix: "Cut copy or move detail into speaker notes.",
        box,
      });
    }
    if (!isChrome(box) && (box.x < SAFE || box.y < SAFE || box.x + box.w > SLIDE_W - SAFE || box.y + box.h > SLIDE_H - SAFE)) {
      issues.push({
        code: "outside-safe-area",
        severity: "minor",
        message: `“${(box.text ?? "").slice(0, 40)}” sits inside the ${SAFE}px projector-safe margin.`,
        fix: "Pull the block inside the margin band.",
        box,
      });
    }
  }

  for (let i = 0; i < content.length; i += 1) {
    for (let j = i + 1; j < content.length; j += 1) {
      const a = content[i];
      const b = content[j];
      if (a.kind !== b.kind && (a.kind === "table" || a.kind === "chart" || b.kind === "table" || b.kind === "chart")) {
        const overlap = boxesOverlap(a, b);
        const smaller = Math.min(a.w * a.h, b.w * b.h) || 1;
        if (overlap / smaller > 0.35) {
          issues.push({
            code: "content-overlap",
            severity: "critical",
            message: `A ${a.kind} and a ${b.kind} overlap by ${Math.round((overlap / smaller) * 100)}%.`,
            fix: "Reduce the chart/table footprint or move the adjacent content.",
            box: a,
          });
        }
      }
    }
  }

  // Text must not sit on top of another text block or a solid panel it was not drawn into.
  const solidPanels = geometry.boxes.filter((box) => box.kind === "panel" && (box.w * box.h) > SLIDE_W * SLIDE_H * 0.01);
  for (const box of texts) {
    if (isChrome(box)) continue;
    for (const other of texts) {
      if (other === box) continue;
      const overlap = boxesOverlap(box, other);
      const smaller = Math.min(box.w * box.h, other.w * other.h) || 1;
      if (overlap / smaller > 0.3) {
        issues.push({
          code: "content-overlap",
          severity: "critical",
          message: `Text “${(box.text ?? "").slice(0, 32)}…” collides with “${(other.text ?? "").slice(0, 32)}…”.`,
          fix: "Separate the blocks so neither covers the other.",
          box,
        });
        break;
      }
    }
    for (const panelBox of solidPanels) {
      const overlap = boxesOverlap(box, panelBox);
      const coverage = overlap / (panelBox.w * panelBox.h || 1);
      // A text block that is mostly outside a card it overlaps means the card was sized for other content.
      if (coverage > 0.45 && overlap / (box.w * box.h || 1) < 0.85) {
        issues.push({
          code: "content-overlap",
          severity: "major",
          message: `Text “${(box.text ?? "").slice(0, 32)}…” is partly outside the card beneath it.`,
          fix: "Resize the card or move the text inside its bounds.",
          box,
        });
        break;
      }
    }
  }

  const inkArea = content.reduce((sum, box) => sum + Math.min(box.w * box.h, SLIDE_W * SLIDE_H), 0);
  const covered = Math.min(1, inkArea / (SLIDE_W * SLIDE_H));
  if (geometry.boxes.length > 0 && covered < 0.12 && !SPARSE_LAYOUTS.has(geometry.layout)) {
    issues.push({
      code: "excess-whitespace",
      severity: "minor",
      message: `Content occupies only ${Math.round(covered * 100)}% of the slide — it will read as unfinished.`,
      fix: "Add the evidence or example that justifies the slide's place in the deck.",
    });
  }
  if (covered > 0.92 && !SPARSE_LAYOUTS.has(geometry.layout)) {
    issues.push({
      code: "overcrowded",
      severity: "major",
      message: `Content fills ${Math.round(covered * 100)}% of the canvas with no breathing room.`,
      fix: "Split the slide or reduce the element count.",
    });
  }

  const title = texts.find((box) => (box.size ?? 0) >= theme.type.title - 2);
  if (!title && !["section", "qa", "image-focus", "quote"].includes(geometry.layout)) {
    issues.push({
      code: "orphan-heading",
      severity: "major",
      message: "No heading at the title type scale was rendered for this slide.",
      fix: "Give the slide a title set in the heading scale.",
    });
  }

  // Alignment: left edges of stacked content should share a small set of x positions.
  const lefts = content.filter((box) => box.w > SLIDE_W * 0.3).map((box) => Math.round(box.x)).filter((x) => x > 0);
  const distinct = [...new Set(lefts)];
  const misaligned = distinct.length > 4 ? distinct.length - 4 : 0;
  if (misaligned > 0) {
    issues.push({
      code: "misaligned-edges",
      severity: "minor",
      message: `${distinct.length} different left edges were used; the grid reads as inconsistent.`,
      fix: "Snap the blocks to the shared content margin.",
    });
  }

  const body = texts.filter((box) => (box.size ?? 0) < theme.type.title - 2 && !isChrome(box) && box.w > 90);
  const rows = new Map<number, RecordedBox[]>();
  for (const box of body) {
    const key = Math.round(box.y / 24);
    rows.set(key, [...(rows.get(key) ?? []), box]);
  }
  if (!ASYMMETRIC_LAYOUTS.has(geometry.layout)) {
  for (const row of rows.values()) {
    if (row.length < 2) continue;
    const widths = row.map((box) => Math.round(box.w));
    const spread = Math.max(...widths) - Math.min(...widths);
    if (spread > Math.max(...widths) * 0.3) {
      issues.push({
        code: "unbalanced-columns",
        severity: "minor",
        message: `Blocks sharing a row differ in width by ${spread}px, which reads as unrelated columns.`,
        fix: "Balance the columns or make the hierarchy deliberate.",
      });
      break;
    }
  }
  }

  const contrast = contrastRatio(theme.colors.ink, theme.colors.bg);
  if (contrast < 3) {
    issues.push({
      code: "weak-pixel-contrast",
      severity: "critical",
      message: `Body ink contrast is ${contrast.toFixed(2)}:1 against the slide background.`,
      fix: "Choose a stronger ink colour for this theme.",
    });
  }

  return issues;
}

export async function renderAndAudit(geometry: SlideGeometry, theme: ThemeTokens): Promise<{ png: Buffer; px: { width: number; height: number }; metrics: RenderMetrics; issues: RenderIssue[] }> {
  const svg = geometryToSvg(geometry, theme);
  const { png, width, height } = await rasterizeSvg(svg);
  const pixel = await pixelMetrics(png, theme);
  const issues = auditGeometry(geometry, theme);
  const texts = geometry.boxes.filter((box) => box.kind === "text" && box.text?.trim());
  const content = geometry.boxes.filter((box) => ["text", "table", "chart"].includes(box.kind));
  const contentArea = Math.min(1, content.reduce((sum, box) => sum + box.w * box.h, 0) / (SLIDE_W * SLIDE_H));

  // A deliberately sparse slide (one short quote) legitimately sits near 0.8% ink, and the exact figure depends on the
  // host's font rasteriser. So: with no text emitted, under 0.8% is blank; with text emitted, only under 0.4% is blank
  // (text that was emitted but not drawn — e.g. a missing font — leaves just the background and footer, well below that).
  const blankThreshold = texts.length > 0 ? 0.004 : 0.008;
  if (pixel.inkCoverage < blankThreshold) {
    issues.push({ code: "blank-render", severity: "critical", message: "The rendered slide is effectively blank (almost no ink).", fix: "Check that content is being emitted for this layout." });
  }
  if (pixel.topBandEmpty && geometry.boxes.length > 0 && !SPARSE_LAYOUTS.has(geometry.layout)) {
    issues.push({ code: "excess-whitespace", severity: "minor", message: "The top 12% of the rendered slide contains no ink — the heading band is empty.", fix: "Move the heading into the top band so the eye starts there." });
  }

  const metrics: RenderMetrics = {
    ...pixel,
    contentArea: Number(contentArea.toFixed(3)),
    textBlocks: texts.length,
    smallestFont: texts.length ? Math.min(...texts.map((box) => box.fittedSize ?? box.size ?? 12)) : 0,
    largestFont: texts.length ? Math.max(...texts.map((box) => box.fittedSize ?? box.size ?? 12)) : 0,
    alignmentOffsets: [...new Set(content.map((box) => Math.round(box.x)))].sort((a, b) => a - b).slice(0, 8),
    overflowCount: texts.filter((box) => box.overflow).length,
    contrastFloor: Number(contrastRatio(theme.colors.ink, theme.colors.bg).toFixed(2)),
  };
  return { png, px: { width, height }, metrics, issues };
}

export function scoreRenderIssues(issues: RenderIssue[]): number {
  const penalty = issues.reduce((sum, issue) => sum + (issue.severity === "critical" ? 20 : issue.severity === "major" ? 8 : 2), 0);
  return Math.max(0, Math.min(100, 100 - penalty));
}
