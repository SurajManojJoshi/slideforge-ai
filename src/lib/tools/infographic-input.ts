/**
 * Free-text → slide content for the infographic tool (client-safe; runs in the browser).
 *
 * One item per line. Bullets ("-", "*", "•") and numbering ("1.", "2)", "Step 3:") are stripped. A first line starting
 * with "#" or "Title:" becomes the title. Recognised shapes:
 *  - stats      : lines with a figure, "42% fewer incidents" or "Fewer incidents: 42%"
 *  - flow       : one line with arrows ("Plan → Build → Ship"), or one step per line ("Plan: agree scope")
 *  - comparison : two or three headed groups ("Before:" followed by its points)
 *  - points     : anything else
 * Nothing is added: every word and number in the result comes from the input.
 */
import type { SlideContent } from "@/lib/types";
import type { InfographicKind } from "@/lib/images/infographic";

export type InfographicMode = "auto" | InfographicKind;

const FIGURE = /(?:[$€£₹]\s?)?\d[\d.,]*(?:\/\d+)?\s?(?:%|x|×|k|m|bn|million|billion|thousand|crore|lakh)?/i;
const ARROWS = /\s*(?:→|->|=>|⟶|»)\s*/;

function clean(line: string): string {
  return line
    // Numbering needs a space after it ("3. Ship"), so a leading decimal ("3.1x faster") is kept.
    .replace(/^\s*(?:[-*•▪◦]\s*|\d{1,2}[.)]\s+|step\s*\d+\s*[:.)-]?\s*)/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitLabel(line: string): { title: string; detail?: string } {
  const match = line.match(/^(.{2,60}?)\s*(?::|—|–|\s-\s)\s*(.+)$/);
  return match ? { title: match[1].trim(), detail: match[2].trim() } : { title: line };
}

/** A header line: short, ends with ":" (or is a Markdown "##" heading) and has no figure-led content after it. */
function headerOf(line: string): string | null {
  const markdown = line.match(/^#{2,3}\s+(.{1,60})$/);
  if (markdown) return markdown[1].trim();
  const colon = line.match(/^([^:]{1,40}):\s*$/);
  return colon ? colon[1].trim() : null;
}

export function parseInfographicText(text: string): { title: string; lines: string[]; raw: string[] } {
  const raw = text.replace(/\r/g, "").split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 40);
  let title = "";
  if (raw.length) {
    const first = raw[0].match(/^(?:#\s+|title:\s*)(.+)$/i);
    if (first) {
      title = first[1].trim().slice(0, 120);
      raw.shift();
    }
  }
  return { title, lines: raw.map(clean).filter(Boolean), raw };
}

function columnsFrom(raw: string[]): { title: string; points: string[] }[] {
  const columns: { title: string; points: string[] }[] = [];
  for (const line of raw) {
    const header = headerOf(line);
    if (header) columns.push({ title: header, points: [] });
    else if (columns.length) {
      const point = clean(line);
      if (point) columns[columns.length - 1].points.push(point);
    }
  }
  return columns.filter((column) => column.points.length > 0).slice(0, 3);
}

function stepsFrom(lines: string[]): { title: string; detail?: string }[] {
  if (lines.length === 1 && ARROWS.test(lines[0])) return lines[0].split(ARROWS).map((part) => part.trim()).filter(Boolean).map((title) => ({ title }));
  if (lines.length > 1 && lines.every((line) => !ARROWS.test(line))) return lines.map(splitLabel);
  return lines.flatMap((line) => line.split(ARROWS)).map((part) => part.trim()).filter(Boolean).map((title) => ({ title }));
}

function metricsFrom(lines: string[]): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  for (const line of lines) {
    const match = line.match(FIGURE);
    if (!match || !/\d/.test(match[0])) continue;
    const label = line.replace(match[0], "").replace(/^[\s:–—-]+|[\s:–—.-]+$/g, "").replace(/\s{2,}/g, " ");
    if (label.length < 3) continue;
    out.push({ value: match[0].trim(), label });
  }
  return out;
}

/** Picks the infographic shape for the text. */
export function detectMode(text: string): InfographicKind {
  const { lines, raw } = parseInfographicText(text);
  if (columnsFrom(raw).length >= 2) return "comparison";
  if (lines.some((line) => ARROWS.test(line))) return "flow";
  const withFigures = lines.filter((line) => /\d/.test(line)).length;
  if (withFigures >= 2 && withFigures >= lines.length * 0.6) return "stats";
  if (raw.filter((line) => /^\s*(?:\d{1,2}[.)]|step\s*\d+)/i.test(line)).length >= 3) return "flow";
  return "points";
}

/** Slide content holding ONLY the field for the chosen kind, so the infographic builder draws exactly that kind. */
export function contentFromText(text: string, mode: InfographicMode): { kind: InfographicKind; title: string; content: SlideContent } {
  const kind = mode === "auto" ? detectMode(text) : mode;
  const { title, lines, raw } = parseInfographicText(text);
  const base: SlideContent = { title };
  switch (kind) {
    case "stats":
      return { kind, title, content: { ...base, metrics: metricsFrom(lines).slice(0, 4) } };
    case "flow":
      return { kind, title, content: { ...base, steps: stepsFrom(lines).slice(0, 5) } };
    case "comparison":
      return { kind, title, content: { ...base, columns: columnsFrom(raw) } };
    default:
      return { kind, title, content: { ...base, bullets: lines.slice(0, 4) } };
  }
}

/** What each kind needs, shown when the text does not fit. */
export const MODE_NEEDS: Record<InfographicKind, string> = {
  stats: "at least 2 lines with a number, e.g. “42% fewer incidents”",
  flow: "at least 3 steps, one per line, or “Plan → Build → Ship”",
  comparison: "2 or 3 groups, each a heading ending in “:” followed by its points",
  points: "at least 3 lines",
};
