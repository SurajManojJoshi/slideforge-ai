/**
 * The figures and tables of a PDF (a paper's diagrams, charts, result tables), cropped from the rendered page, so a deck
 * can show the document's own pictures without any image service or key. A figure is found by its caption ("Figure 2:",
 * "Table 1:"): the picture is the space above it, up to the nearest line of body text in its column, or the top of the
 * page. A caption above its table finds body text right away and yields nothing, never a wrong crop.
 */
import sharp from "sharp";
import type { TableSpec } from "@/lib/types";

/** `table`: the cells of a small numeric table, read from the text layer, so a slide can show it natively or chart it. */
export type PdfFigure = { label: string; caption: string; page: number; dataUrl: string; width: number; height: number; table?: TableSpec };

type Line = { text: string; x0: number; x1: number; y: number; size: number };
type TextItem = { str?: string; transform?: number[]; width?: number; height?: number };

const CAPTION = /^((?:Figure|Fig\.|Table)\s*\d+)\s*[:.]\s*(.*)$/;
/** Pixels per PDF point: about 180 dpi, sharp enough for a slide. */
const SCALE = 2.5;
const MAX_WIDTH = 1400;

/** Text items as lines: same baseline, and close enough not to be the other column. */
function toLines(items: TextItem[]): Line[] {
  const words = items
    .filter((item) => item.str?.trim() && item.transform)
    .map((item) => ({ text: item.str!, x0: item.transform![4], x1: item.transform![4] + (item.width ?? 0), y: item.transform![5], size: Math.abs(item.height || item.transform![3]) }))
    .sort((a, b) => b.y - a.y || a.x0 - b.x0);
  const lines: Line[] = [];
  for (const word of words) {
    const line = lines.find((entry) => Math.abs(entry.y - word.y) < entry.size * 0.5 && word.x0 - entry.x1 < entry.size * 1.5 && word.x1 > entry.x0);
    if (line) {
      line.text += `${word.x0 - line.x1 > word.size * 0.15 ? " " : ""}${word.text}`;
      line.x1 = Math.max(line.x1, word.x1);
      line.size = Math.max(line.size, word.size);
    } else lines.push({ ...word });
  }
  return lines;
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** Where the picture above a caption is, in PDF points (y up), or null when there is none. */
export function figureRegion(lines: Line[], caption: Line, page: { width: number; height: number }): { x0: number; x1: number; top: number; bottom: number } | null {
  const prose = lines.filter((line) => line.text.split(/\s+/).length >= 6);
  const body = median(prose.map((line) => line.size));
  const bodyWidth = median(prose.filter((line) => Math.abs(line.size - body) < 0.6).map((line) => line.x1 - line.x0));
  const left = Math.min(...lines.map((line) => line.x0));
  const right = Math.max(...lines.map((line) => line.x1));
  const middle = (left + right) / 2;
  // A caption across the middle belongs to a full-width figure; otherwise to the column it sits in.
  const [x0, x1] = caption.x0 < middle - 10 && caption.x1 > middle + 10 ? [left, right] : caption.x1 <= middle + 10 ? [left, middle] : [middle, right];
  const bottom = caption.y + caption.size;
  const above = lines.filter((line) => line.y > bottom && line.x1 > x0 + 5 && line.x0 < x1 - 5);
  // Body text fills its column at the body size; figure labels are short or smaller.
  const bodyAbove = above.filter((line) => Math.abs(line.size - body) < 0.6 && line.x1 - line.x0 >= bodyWidth * 0.85).sort((a, b) => a.y - b.y)[0];
  // No text above: the figure starts at the top of the page, under any running header.
  const header = lines.filter((line) => line.y > page.height * 0.93).sort((a, b) => a.y - b.y)[0];
  const top = bodyAbove ? bodyAbove.y - bodyAbove.size * 0.35 : header ? header.y - header.size * 0.4 : page.height - 24;
  if (top - bottom < 50) return null;
  return { x0: Math.max(0, x0 - 4), x1: Math.min(page.width, x1 + 4), top: Math.min(page.height, top), bottom };
}

const NUMBER = /^[-–+]?\d+(?:[.,]\d+)?%?$|^[-–—]$/;

/**
 * A small results table ("Features | acc | p | r", one row per method) as header + rows, or undefined when the cells do
 * not line up (merged headers, more than 6 value columns or 8 rows: those stay a picture).
 */
export function readTable(lines: Line[], region: { x0: number; x1: number; top: number; bottom: number }): TableSpec | undefined {
  const cells = lines.filter((line) => line.y > region.bottom && line.y < region.top && line.x0 >= region.x0 - 2 && line.x1 <= region.x1 + 2);
  const rows: Line[][] = [];
  for (const cell of [...cells].sort((a, b) => b.y - a.y)) {
    const row = rows.find((entry) => Math.abs(entry[0].y - cell.y) < cell.size * 0.5);
    if (row) row.push(cell);
    else rows.push([cell]);
  }
  rows.forEach((row) => row.sort((a, b) => a.x0 - b.x0));
  // The text layer can join a label and its numbers ("All 0.634 0.634"): trailing numbers become cells of their own.
  const split = (text: string) => {
    const parts = text.trim().split(/\s+/);
    let cut = parts.length;
    while (cut > 0 && NUMBER.test(parts[cut - 1])) cut -= 1;
    return [...(cut ? [parts.slice(0, cut).join(" ")] : []), ...parts.slice(cut)];
  };
  const texts = rows.map((row) => row.flatMap((cell) => split(cell.text)));
  const data = texts.map((row, index) => ({ index, row })).filter(({ row }) => row.length >= 3 && !NUMBER.test(row[0]) && row.slice(1).every((cell) => NUMBER.test(cell)));
  if (data.length < 2) return undefined;
  const width = data[0].row.length;
  const body = data.filter(({ row }) => row.length === width);
  if (body.length < 2 || width - 1 > 6 || body.length > 8) return undefined;
  // Close header words join into one cell ("Relevance Coverage Overall"); split them when that gives one per column.
  const fit = (row: string[]) => (row.length < width - 1 && row.join(" ").split(/\s+/).length >= width - 1 && row.join(" ").split(/\s+/).length <= width ? row.join(" ").split(/\s+/) : row);
  const headerRow = texts
    .slice(0, body[0].index)
    .reverse()
    .map(fit)
    .find((row) => row.length >= width - 1 && row.length <= width && row.every((cell) => !NUMBER.test(cell)));
  if (!headerRow) return undefined;
  const headers = headerRow.length === width ? headerRow : ["", ...headerRow];
  return { headers, rows: body.map(({ row }) => row) };
}

/** The caption's first sentence, continued over the lines below it ("Figure 3: Accuracy curve of … on test set."). */
function captionText(lines: Line[], caption: Line): string {
  const parts = [caption.text];
  let previous = caption;
  for (const line of lines.filter((entry) => entry.y < caption.y && entry.x1 > caption.x0 && entry.x0 < caption.x1).sort((a, b) => b.y - a.y)) {
    if (previous.y - line.y > previous.size * 1.8 || parts.length >= 4 || /[.!?]$/.test(parts.at(-1)!)) break;
    parts.push(line.text);
    previous = line;
  }
  const text = parts.join(" ").replace(/(\p{Ll})- (\p{Ll})/gu, "$1$2").replace(/\s+/g, " ").trim();
  const match = text.match(CAPTION);
  const rest = match?.[2] ?? text;
  return `${match?.[1] ?? ""}: ${rest.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? rest}`.replace(/^: /, "");
}

/** Up to `max` figures and tables, in page order. Never throws: a PDF it cannot render simply has no figures. */
export async function extractFigures(buffer: Buffer | Uint8Array, max = 8): Promise<PdfFigure[]> {
  const figures: PdfFigure[] = [];
  try {
    const { getDocumentProxy, renderPageAsImage } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    for (let number = 1; number <= Math.min(pdf.numPages, 40) && figures.length < max; number += 1) {
      const page = await pdf.getPage(number);
      const size = page.getViewport({ scale: 1 });
      const lines = toLines((await page.getTextContent()).items as TextItem[]);
      const captions = lines.filter((line) => CAPTION.test(line.text));
      if (!captions.length) continue;
      const png = Buffer.from(await renderPageAsImage(pdf, number, { canvasImport: () => import("@napi-rs/canvas"), scale: SCALE }));
      for (const caption of captions) {
        if (figures.length >= max) break;
        const region = figureRegion(lines, caption, size);
        if (!region) continue;
        const left = Math.round(region.x0 * SCALE);
        const top = Math.round((size.height - region.top) * SCALE);
        const crop = { left, top, width: Math.round(region.x1 * SCALE) - left, height: Math.round((size.height - region.bottom) * SCALE) - top };
        // Two pipelines: in one, sharp trims before it extracts.
        const cut = await sharp(png).extract(crop).png().toBuffer().catch(() => null);
        const trimmed = cut && (await sharp(cut).trim({ threshold: 12 }).toBuffer({ resolveWithObject: true }).catch(() => null));
        if (!trimmed || trimmed.info.width < 120 || trimmed.info.height < 80) continue;
        const out = await sharp(trimmed.data).resize({ width: Math.min(MAX_WIDTH, trimmed.info.width), withoutEnlargement: true }).png({ compressionLevel: 9, palette: true }).toBuffer({ resolveWithObject: true });
        const label = caption.text.match(CAPTION)![1].replace(/^Fig\./, "Figure");
        const table = label.startsWith("Table") ? readTable(lines, region) : undefined;
        figures.push({
          label,
          ...(table ? { table } : {}),
          caption: captionText(lines, caption),
          page: number,
          dataUrl: `data:image/png;base64,${out.data.toString("base64")}`,
          width: out.info.width,
          height: out.info.height,
        });
      }
    }
  } catch {
    /* no renderer, an encrypted or malformed PDF: the document is still used, without figures */
  }
  return figures;
}
