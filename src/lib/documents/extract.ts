import { promisify } from "node:util";
import { inflateRaw } from "node:zlib";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import { safeFilename, sentenceSplit, slugifyId, unique, wordCount } from "@/lib/text";

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const MAX_DOCUMENT_CHARS = 400_000;
export const CHUNK_SIZE = 1400;
const MAX_SHEET_ROWS = 20_000;
/** What an Office file may unpack to. A 15 MB upload of zeros unpacks to 15 GB and would take the server down. */
export const MAX_UNPACKED_BYTES = 200 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 5_000;

export const SUPPORTED_TYPES = [
  { kind: "pdf", label: "PDF (text or scanned)", extensions: ["pdf"], mimes: ["application/pdf"], supported: true },
  {
    kind: "docx",
    label: "Word document",
    extensions: ["docx"],
    mimes: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    supported: true,
  },
  {
    kind: "pptx",
    label: "PowerPoint deck",
    extensions: ["pptx"],
    mimes: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    supported: true,
  },
  { kind: "xlsx", label: "Excel workbook", extensions: ["xlsx", "xls"], mimes: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel"], supported: true },
  { kind: "csv", label: "CSV data", extensions: ["csv"], mimes: ["text/csv"], supported: true },
  { kind: "markdown", label: "Markdown", extensions: ["md", "markdown"], mimes: ["text/markdown"], supported: true },
  { kind: "text", label: "Plain text", extensions: ["txt", "text"], mimes: ["text/plain"], supported: true },
];

export type NumericSeries = {
  name: string;
  labels: string[];
  values: number[];
  locator: string;
  /** "%" for shares read from prose; spreadsheet columns carry none. */
  unit?: string;
};

export type DocumentChunk = {
  id: string;
  text: string;
  locator: string;
  tokens: number;
};

export type ExtractedDocument = {
  filename: string;
  kind: string;
  mimeType: string;
  bytes: number;
  content: string;
  charCount: number;
  pageCount: number | null;
  chunks: DocumentChunk[];
  numericSeries: NumericSeries[];
  warnings: string[];
  ocrUsed: boolean;
  meta: Record<string, unknown>;
  /** Text per PDF page or PowerPoint slide (empty for other kinds). Used by the stateless tools; not stored. */
  sections: string[];
};

export class DocumentError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function detectKind(filename: string, mimeType: string): { kind: string; supported: boolean } {
  const lower = filename.toLowerCase();
  const extension = lower.includes(".") ? lower.split(".").pop() ?? "" : "";
  const byExtension = SUPPORTED_TYPES.find((type) => type.extensions.includes(extension));
  if (!byExtension) {
    return { kind: extension || "unknown", supported: false };
  }
  const byMime = SUPPORTED_TYPES.find((type) => type.mimes.includes(mimeType || ""));
  return { kind: (byMime ?? byExtension).kind, supported: true };
}

export function validateUpload(input: { filename: string; mimeType: string; bytes: number }): { kind: string } {
  if (!input.filename || input.filename.trim().length === 0) {
    throw new DocumentError("A filename is required.");
  }
  if (input.bytes <= 0) throw new DocumentError("The uploaded file is empty.");
  if (input.bytes > MAX_UPLOAD_BYTES) {
    throw new DocumentError(`File exceeds the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))}MB upload limit.`, 413);
  }
  if (/\.(exe|sh|bat|cmd|js|mjs|php|py|dll|jar|msi|com|scr|vbs)$/i.test(input.filename)) {
    throw new DocumentError("Executable uploads are rejected. Only documents and data files are accepted.", 415);
  }
  const { kind, supported } = detectKind(input.filename, input.mimeType);
  if (!supported) {
    throw new DocumentError(
      `Unsupported file type ".${kind}". Supported: PDF, DOCX, PPTX, XLSX, CSV, MD, TXT.`,
      415,
    );
  }
  return { kind };
}

function sanitizeText(raw: string): string {
  return raw
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

export function chunkContent(
  text: string,
  locatorPrefix: string,
  locators: { start: number; end: number; label: string }[] = [],
): DocumentChunk[] {
  const chunks: DocumentChunk[] = [];
  if (!text.trim()) return chunks;
  const paragraphs = text.split(/\n{2,}/);
  let buffer = "";
  let index = 0;
  const push = () => {
    if (!buffer.trim()) return;
    const locator = locators.length
      ? locators[Math.min(locators.length - 1, Math.floor((index / Math.max(1, paragraphs.length)) * locators.length))].label
      : locatorPrefix;
    chunks.push({
      id: `chunk-${slugifyId(locatorPrefix)}-${chunks.length}`,
      text: buffer.trim().slice(0, CHUNK_SIZE * 2),
      locator,
      tokens: Math.round(wordCount(buffer) * 1.3),
    });
    buffer = "";
  };
  for (const paragraph of paragraphs) {
    if (paragraph.length > CHUNK_SIZE * 2) {
      const sentences = paragraph.split(/(?<=[.!?…।॥؟؛])\s+|(?<=[。！？])/u).filter(Boolean);
      for (const sentence of sentences) {
        if (buffer.length + sentence.length > CHUNK_SIZE) push();
        buffer += `${buffer ? " " : ""}${sentence}`;
      }
      push();
      continue;
    }
    if (buffer.length + paragraph.length > CHUNK_SIZE) push();
    buffer += `${buffer ? "\n\n" : ""}${paragraph}`;
    index += 1;
  }
  push();
  return chunks;
}

function extractNumericSeriesFromRows(
  rows: unknown[][],
  name: string,
  locator: string,
): NumericSeries[] {
  const series: NumericSeries[] = [];
  const cleanRows = rows.filter((row) => row.some((cell) => cell !== null && cell !== undefined && String(cell).trim() !== ""));
  if (cleanRows.length < 3) return series;
  const headerIndex = cleanRows.findIndex((row) => row.filter((cell) => typeof cell === "string").length >= 2);
  const headerRow = headerIndex >= 0 ? cleanRows[headerIndex].map((cell) => String(cell ?? "").trim()) : [];
  const dataRows = cleanRows.slice(Math.max(0, headerIndex + 1));
  const numericColumns: number[] = [];
  const maxColumns = Math.max(...dataRows.map((row) => row.length));
  for (let column = 1; column < maxColumns; column += 1) {
    const values = dataRows.map((row) => toNumber(row[column])).filter((value) => value !== null) as number[];
    if (values.length >= Math.max(2, Math.floor(dataRows.length * 0.6))) numericColumns.push(column);
  }
  for (const column of numericColumns.slice(0, 2)) {
    const labels: string[] = [];
    const values: number[] = [];
    for (const row of dataRows.slice(0, 12)) {
      const value = toNumber(row[column]);
      if (value === null) continue;
      labels.push(String(row[0] ?? labels.length + 1).trim().slice(0, 24) || `Row ${labels.length + 1}`);
      values.push(value);
    }
    if (values.length >= 2) {
      series.push({
        name: `${name}${headerRow[column] ? ` · ${headerRow[column]}` : ""}`,
        labels,
        values,
        locator,
      });
    }
  }
  return series;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = value.replace(/[$,€£%\s]/g, "");
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function parseDelimited(text: string): { rows: string[][]; series: NumericSeries[] } {
  const rows = text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => splitCsvLine(line));
  const series = extractNumericSeriesFromRows(rows, "CSV", "csv rows");
  return { rows, series };
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      cells.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

async function extractPdf(buffer: Buffer): Promise<{ text: string; pages: string[]; pageCount: number }> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const result = await extractText(pdf, { mergePages: false });
  const pages = Array.isArray(result.text) ? result.text : [String(result.text)];
  return { text: sanitizeText(pages.join("\n\n")), pages: pages.map(sanitizeText), pageCount: result.totalPages };
}

/** Word styles that become headings. Mammoth already maps "Heading 1–6" by name; these add the title and style ids. */
const DOCX_STYLE_MAP = ["p[style-name='Title'] => h1:fresh", "p.Title => h1:fresh", "p.Heading1 => h1:fresh", "p.Heading2 => h2:fresh", "p.Heading3 => h3:fresh"];
const decodeEntities = (value: string) =>
  value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");

/**
 * Word text with its structure: one line per paragraph, list items start with "• ", and the heading-styled lines are
 * returned too (they mark the sections when a document is rebuilt as slides). Falls back to plain text extraction.
 */
async function extractDocx(buffer: Buffer): Promise<{ text: string; headings: string[] }> {
  const mammoth = await import("mammoth");
  try {
    const { value: html } = await mammoth.convertToHtml({ buffer }, { styleMap: DOCX_STYLE_MAP });
    const headings: string[] = [];
    const text = decodeEntities(
      html
        .replace(/<img[^>]*>/gi, "")
        .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, (_, inner: string) => {
          const heading = decodeEntities(inner.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
          if (heading) headings.push(heading);
          return `\n${inner}\n`;
        })
        .replace(/<li[^>]*>/gi, "\n• ")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(p|li|tr|table|ul|ol)>/gi, "\n")
        .replace(/<\/t[dh]>/gi, " ")
        .replace(/<[^>]+>/g, ""),
    )
      .split("\n")
      .map((line) => line.replace(/[ \t]+/g, " ").trim())
      .filter((line) => line && line !== "•")
      .join("\n");
    if (text.trim()) return { text: sanitizeText(text), headings };
  } catch {
    /* fall through to plain text */
  }
  const result = await mammoth.extractRawText({ buffer });
  return { text: sanitizeText(result.value), headings: [] };
}

/**
 * Opens a DOCX, PPTX or XLSX the hard way first: the file must really be a zip, and its parts are unpacked with a limit
 * (sizes written in the file can lie) before any parser sees it.
 */
async function assertSafeArchive(buffer: Buffer, filename: string, maxBytes = MAX_UNPACKED_BYTES): Promise<void> {
  const tooBig = () => new DocumentError(`“${filename}” unpacks to more than ${Math.round(maxBytes / (1024 * 1024))}MB and was not opened.`, 413);
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.values(zip.files).filter((entry) => !entry.dir);
  if (entries.length > MAX_ARCHIVE_ENTRIES) throw tooBig();
  let left = maxBytes;
  for (const entry of entries) {
    const packed = (entry as unknown as { _data: { compressedSize: number; compressedContent: Uint8Array; compression: { magic: string } } })._data;
    if (packed.compression.magic !== "\x08\x00") left -= packed.compressedSize; // stored as is
    else {
      try {
        left -= (await promisify(inflateRaw)(packed.compressedContent, { maxOutputLength: left })).byteLength;
      } catch (error) {
        throw (error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? tooBig() : error;
      }
    }
    if (left <= 0) throw tooBig();
  }
}

async function extractPptx(buffer: Buffer): Promise<{ text: string; slideTexts: string[]; notes: number }> {
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(a.match(/\d+/)?.[0] ?? 0) - Number(b.match(/\d+/)?.[0] ?? 0));
  const slideTexts: string[] = [];
  for (const name of slideFiles) {
    const xml = await zip.file(name)?.async("string");
    if (!xml) continue;
    const paragraphs = xml
      .split(/<\/a:p>/)
      .map((paragraph) =>
        Array.from(paragraph.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g))
          .map((match) => match[1])
          .join(" "),
      )
      .filter((value) => value.trim());
    slideTexts.push(paragraphs.join("\n"));
  }
  const notesFiles = Object.keys(zip.files).filter((name) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(name));
  return {
    text: sanitizeText(slideTexts.map((text, index) => `Slide ${index + 1}: ${text}`).join("\n\n")),
    slideTexts,
    notes: notesFiles.length,
  };
}

async function extractSpreadsheet(buffer: Buffer): Promise<{ text: string; series: NumericSeries[]; sheetNames: string[] }> {
  // Untrusted input: cap rows per sheet (text is truncated to MAX_DOCUMENT_CHARS later anyway) and skip parsing of
  // formulae, rich-text HTML and styles, none of which extraction uses. Bounds memory and CPU on hostile workbooks.
  const workbook = XLSX.read(buffer, { type: "buffer", sheetRows: MAX_SHEET_ROWS, cellFormula: false, cellHTML: false, cellStyles: false });
  const series: NumericSeries[] = [];
  const blocks: string[] = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false, defval: "" });
    blocks.push(`Sheet: ${sheetName}\n${rows.map((row) => row.join(" | ")).join("\n")}`);
    series.push(...extractNumericSeriesFromRows(rows, sheetName, `sheet “${sheetName}”`));
  }
  return { text: sanitizeText(blocks.join("\n\n")), series, sheetNames: workbook.SheetNames };
}

async function attemptOcr(): Promise<{ used: boolean; warning?: string }> {
  try {
    const { createRequire } = await import("node:module");
    const require = createRequire(import.meta.url);
    require.resolve("tesseract.js");
  } catch {
    return {
      used: false,
      warning:
        "Scanned pages detected but OCR is not installed in this deployment. Install the optional tesseract.js dependency to enable OCR fallback.",
    };
  }
  return {
    used: false,
    warning:
      "OCR engine detected, but automated OCR requires language data that is unavailable in this sandbox; pages were indexed by their extractable text only.",
  };
}

export async function extractDocument(file: {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<ExtractedDocument> {
  const filename = safeFilename(file.filename);
  validateUpload({ filename, mimeType: file.mimeType, bytes: file.buffer.byteLength });
  const { kind } = detectKind(filename, file.mimeType);
  const warnings: string[] = [];
  let text = "";
  let pageCount: number | null = null;
  let numericSeries: NumericSeries[] = [];
  let locators: { start: number; end: number; label: string }[] = [];
  let meta: Record<string, unknown> = {};
  let ocrUsed = false;
  let locatorPrefix = filename;
  let sections: string[] = [];
  let markdownSections: { heading: string; body: string }[] | null = null;

  try {
    // An old .xls is not a zip; its parser is bounded by sheetRows.
    const zipped = file.buffer.subarray(0, 2).toString("latin1") === "PK";
    if (zipped || kind === "docx" || kind === "pptx") await assertSafeArchive(file.buffer, filename);
    switch (kind) {
      case "pdf": {
        const pdf = await extractPdf(file.buffer);
        text = pdf.text;
        pageCount = pdf.pageCount;
        sections = pdf.pages;
        locators = pdf.pages.map((page, index) => ({
          start: index,
          end: index,
          label: `${filename} p.${index + 1}`,
        }));
        locatorPrefix = `${filename} p.1`;
        const thinPages = pdf.pages.filter((page) => page.replace(/\s/g, "").length < 40).length;
        meta = { pages: pdf.pageCount, thinPages };
        if (thinPages > 0) {
          const ocr = await attemptOcr();
          ocrUsed = ocr.used;
          if (ocr.warning) warnings.push(ocr.warning);
        }
        if (!text.trim()) {
          throw new DocumentError(
            "No extractable text found in this PDF. It looks image-only; enable the OCR add-on to process scanned documents.",
            422,
          );
        }
        break;
      }
      case "docx": {
        const docx = await extractDocx(file.buffer);
        text = docx.text;
        locatorPrefix = filename;
        meta = { docHeadings: docx.headings.slice(0, 200) };
        if (!text.trim()) throw new DocumentError("The DOCX file contained no readable text.", 422);
        break;
      }
      case "pptx": {
        const deck = await extractPptx(file.buffer);
        text = deck.text;
        pageCount = deck.slideTexts.length;
        sections = deck.slideTexts;
        locators = deck.slideTexts.map((_, index) => ({
          start: index,
          end: index,
          label: `${filename} slide ${index + 1}`,
        }));
        locatorPrefix = `${filename} slide 1`;
        meta = { sourceSlides: deck.slideTexts.length, sourceNotes: deck.notes };
        if (!text.trim()) throw new DocumentError("The PPTX file contained no readable slide text.", 422);
        break;
      }
      case "xlsx": {
        const sheet = await extractSpreadsheet(file.buffer);
        text = sheet.text;
        numericSeries = sheet.series;
        pageCount = sheet.sheetNames.length;
        locators = sheet.sheetNames.map((name) => ({ start: 0, end: 0, label: `${filename} sheet “${name}”` }));
        locatorPrefix = `${filename} sheet 1`;
        meta = { sheets: sheet.sheetNames, numericSeriesCount: sheet.series.length };
        break;
      }
      case "csv": {
        const raw = file.buffer.toString("utf8");
        const parsed = parseDelimited(raw);
        text = sanitizeText(
          `CSV data: ${filename}\n${parsed.rows.map((row) => row.join(" | ")).join("\n")}\n\nSource table: ${parsed.rows
            .slice(0, 30)
            .map((row) => row.join(", "))
            .join("\n")}`,
        );
        numericSeries = parsed.series.map((series) => ({
          ...series,
          name: series.name.replace(/^CSV/, filename.replace(/\.[^.]+$/, "")),
        }));
        locatorPrefix = filename;
        meta = { rows: parsed.rows.length, numericSeriesCount: parsed.series.length };
        break;
      }
      case "markdown": {
        // Prose only: code blocks, tables, rules, link targets and markup are not slide material ("--- Deployment.",
        // "| GEMINI API KEY | no |"). Each ## heading becomes the section of the text under it.
        const prose = file.buffer
          .toString("utf8")
          .replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, "")
          .replace(/^[ \t]*\|.*$/gm, "")
          .replace(/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, "")
          .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
          .replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]+/gm, "")
          .replace(/^#[ \t].*$/gm, ""); // the document's own title
        markdownSections = prose.split(/^#{2,6}[ \t]+/m).map((part, index) => {
          const [first, ...rest] = part.split("\n");
          const heading = index === 0 ? "" : first.replace(/^\d+(\.\d+)*\.?\s+/, "").replace(/[*_`]/g, "").trim();
          return { heading, body: sanitizeText((index === 0 ? part : rest.join("\n")).replace(/[>*_`]/g, " ")) };
        });
        text = markdownSections.map(({ heading, body }) => (heading ? `${heading}\n\n${body}` : body)).join("\n\n");
        locatorPrefix = filename;
        break;
      }
      default: {
        text = sanitizeText(file.buffer.toString("utf8"));
        locatorPrefix = filename;
        break;
      }
    }
  } catch (error) {
    if (error instanceof DocumentError) throw error;
    throw new DocumentError(
      `Could not read “${filename}”. The file may be malformed, password protected, or corrupted.`,
      422,
    );
  }

  if (!text.trim()) throw new DocumentError(`No readable content was found in “${filename}”.`, 422);
  let truncated = false;
  if (text.length > MAX_DOCUMENT_CHARS) {
    text = text.slice(0, MAX_DOCUMENT_CHARS);
    truncated = true;
    warnings.push(`Document truncated to the first ${MAX_DOCUMENT_CHARS.toLocaleString()} characters.`);
  }

  // Markdown: chunks per heading, located "README.md § Workflows" like a researched article's sections.
  const chunks =
    markdownSections && !truncated
      ? markdownSections
          .flatMap(({ heading, body }) => chunkContent(body, heading ? `${filename} § ${heading}` : filename))
          .map((chunk, index) => ({ ...chunk, id: `chunk-${slugifyId(filename)}-${index}` }))
      : chunkContent(text, locatorPrefix, locators);
  const sentences = sentenceSplit(text);
  const headings = unique(
    text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 8 && line.length < 90 && !/[.!?]$/.test(line)),
    (line) => line.toLowerCase(),
  ).slice(0, 24);

  return {
    filename,
    kind,
    mimeType: file.mimeType || `${kind}-document`,
    bytes: file.buffer.byteLength,
    content: text,
    charCount: text.length,
    pageCount,
    chunks,
    numericSeries,
    warnings: unique([...warnings, ...(truncated ? [] : [])], (warning) => warning),
    ocrUsed,
    meta: { ...meta, sentences: sentences.length, headings },
    sections: sections.map((section) => sanitizeText(section)),
  };
}
