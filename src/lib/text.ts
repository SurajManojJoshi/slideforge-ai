import { FONT_METRICS } from "@/lib/font-metrics";

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "presentation";
}

export function safeFilename(value: string): string {
  const base = value.split(/[\\/]/).pop() ?? "document";
  const cleaned = base.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}_.\- ]+/gu, "_").replace(/\.{2,}/g, ".").trim();
  return (cleaned || "document").slice(0, 120);
}

const YEAR = /\b(1[0-9]{3}|20[0-9]{2})(s?)\b/g;
const YEAR_CUE_BEFORE = /\b(in|since|by|from|during|until|till|of|after|before|circa|c\.|year|early|late|mid|spring|summer|autumn|fall|winter|january|february|march|april|may|june|july|august|september|october|november|december)\s*[-–]?\s*$/i;
const COUNT_AFTER = /^\s+(?!(?:and|or|to|the|a|an|when|where|which|that|as|with|was|were|is|saw|marked|by|in|on|at|for|after|before|until|through|onwards?)\b)\p{Ll}/u;
/** Millions of years, "years ago", BC dates: none sorts on a timeline of calendar years. */
const AGE_AFTER = /^\s*(?:Ma|Ga|ka|kya|mya|BP|BCE?|B\.C\.?)\b|^\s+(?:million|billion|thousand)\b|^\s+years?\s+(?:ago|old|BP)\b/;

/**
 * The first number in `text` that is used as a year, not as a count. "provide 1000 free charging stations" and
 * "over 2000 chargers" are quantities; "in 1992", "1992:", "2008 Portland General Electric…" are years.
 */
export function findYear(text: string): { year: number; raw: string } | null {
  for (const match of text.matchAll(YEAR)) {
    const at = match.index ?? 0;
    const before = text.slice(Math.max(0, at - 24), at);
    const after = text.slice(at + match[0].length, at + match[0].length + 24);
    // An age, not a date: "opened about 2000 Ma" was the year 2000 on a photosynthesis timeline (2026-12-18).
    if (AGE_AFTER.test(after)) continue;
    if (YEAR_CUE_BEFORE.test(before) || !COUNT_AFTER.test(after)) return { year: Number(match[1]), raw: match[0] };
  }
  return null;
}

export function wordCount(value: string | undefined | null): number {
  if (!value) return 0;
  // Chinese, Japanese, Thai etc. have no spaces between words; count dictionary words instead of one giant "word".
  if (UNSPACED_SCRIPT.test(value)) return segmentWords(value).split(" ").filter(Boolean).length;
  return value.trim().split(/\s+/).filter(Boolean).length;
}

export function truncate(value: string, max: number): string {
  const clean = value.trim().replace(/\s+/g, " ");
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  // A whole sentence, else a whole clause, else a word: "…repairs what fails…", not "…exports a genuine, …".
  const sentence = cut.lastIndexOf(". ");
  if (sentence > max * 0.6) return cut.slice(0, sentence + 1);
  const clause = Math.max(cut.lastIndexOf(", "), cut.lastIndexOf("; "), cut.lastIndexOf(": "));
  const boundary = clause > max * 0.6 ? clause : Math.max(cut.lastIndexOf(" "), cut.lastIndexOf("."), cut.lastIndexOf(","));
  return `${cut.slice(0, boundary > max * 0.6 ? boundary : max).trim()}…`;
}

const spacedWords = (text: string) => (text.match(/\S+/g) ?? []).length;

/** The first sentence or clauses within `max` words, or null when no natural break fits. */
export function shortenAtBreak(text: string, max: number): string | null {
  const clean = text.trim().replace(/\s+/g, " ");
  if (spacedWords(clean) <= max) return clean;
  // The first sentence as the splitter reads it: a full stop after an initial does not end one ("In 1954, Daniel I."
  // was a timeline entry, 2026-12-18).
  const sentence = splitSentences(clean)[0];
  if (sentence && spacedWords(sentence) >= 3 && spacedWords(sentence) <= max) return sentence;
  const clauses = clean.split(/(?<=[,;:—–])\s+/);
  let n = 0;
  while (n < clauses.length && spacedWords(clauses.slice(0, n + 1).join(" ")) <= max) n += 1;
  // Inside a list ("during the design, development" before "and implementation") the last item is lost: no break.
  if (n >= 2 && spacedWords(clauses[n - 1]) <= 3 && /^(and|or)\s/i.test(clauses[n] ?? "")) return null;
  // A lead-in with nothing after it is dropped: "Measures can involve tradeoffs, for example" (2026-12-11).
  while (n > 1 && LEAD_IN.test(clauses[n - 1])) n -= 1;
  // So is an aside whose sentence goes on after it: "Climate change, along with habitat destruction and pollution"
  // lost its verb (2026-12-13).
  while (n > 1 && n < clauses.length && ASIDE.test(clauses[n - 1])) n -= 1;
  // A side clause is not the sentence: "When needing to use this stored energy", "If the input is an iterator" and
  // "Using the ATP and NADPH…" were kept as steps without their main clause (2026-12-13, 6 of 10 decks).
  // With a relative clause after it, still no main clause: "In today's digital age, where data breaches… are becoming
  // increasingly sophisticated." And a verb right after the cut is the main one: "Python 3.0, released in 2008" (2026-12-19).
  if (SIDE_CLAUSE.test(clauses[0]) && clauses.slice(1, n).every((clause) => /^(where|which|when|who|whose|that)\b/i.test(clause))) return null;
  if (/^(is|are|was|were|has|have|had|can|could|will|would|may|might|must|should|does|did)\b/i.test(clauses[n] ?? "")) return null;
  const kept = clauses.slice(0, n).join(" ").replace(/[,;:—–]+$/, "");
  if (spacedWords(kept) < Math.min(4, max)) return null;
  // A cut sentence still ends like one, as its neighbours on the slide do.
  return /[.!?]$/.test(clean) && !/[.!?…]$/.test(kept) ? `${kept}.` : kept;
}

// "that is" too: "…stated in terms of point or particle masses, that is." (2026-12-13).
const LEAD_IN = /^(for example|for instance|such as|including|e\.g\.|i\.e\.|namely|like|especially|particularly|notably|that is|in other words|or rather)[,;:—–]?$/i;
const ASIDE = /^(along with|together with|in contrast to|as well as|in addition to|apart from|aside from|such as|including|like|unlike|despite|compared (?:to|with)|according to|in particular|for example|for instance)\b/i;
/** A clause that leans on a main clause after it: "When needing to use this stored energy", "Whether you telework". */
const SIDE_CLAUSE = /^(if|when|whenever|whether|while|although|though|even though|even if|because|since|unless|whereas|after|before|once|until|as|by|with|without|in|on|at|for|from|during|despite|unlike|having|given|however|to|upon|through|following|according to)\b|^\p{L}+ing\b/iu;

/** Scripts written without spaces between words; sentences and words are measured differently there. */
const UNSPACED_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

export function usesUnspacedScript(value: string): boolean {
  return UNSPACED_SCRIPT.test(value);
}

/** Splits into sentences for Latin, Cyrillic, Greek, Indic, Arabic, Hebrew and CJK text. No length filtering. */
export function splitSentences(value: string): string[] {
  return value
    .replace(/\s+/g, " ")
    // Not after an initial: "Thomas L. Heath" split into "Thomas L." and "Heath, no specific attribution…" (2026-12-11).
    // Nor after an abbreviation: "running cost is at Rs. 0.25 per km" ended at "Rs." and "(Sect. 2)" at "Sect." (2026-12-13).
    // Nor after a title or a dotted abbreviation: "Dr. Smith", "The U.S. Army" (2026-12-18).
    .split(/(?<=[.!?…।॥؟؛])(?<!(?:^|[\s(])\p{Lu}\.)(?<!\b(?:Rs|Sect|[Ff]igs?|[Ee]qs?|No|Nos|[Vv]ols?|pp|vs|cf|approx|Ref|Refs|Ch|Dr|Mr|Mrs|Ms|Prof|St|Jr|Sr|Gen|Col|Lt|Capt|Gov|Sen|Rep|Rev|Hon|Mt|Ft|Inc|Ltd|Corp|Co|Bros|Dept|Univ|Jan|Feb|Mar|Apr|Aug|Sept?|Oct|Nov|Dec|e\.g|i\.e)\.)(?<!(?:\p{Lu}\.){2})\s+(?=[\p{Lu}\p{Lo}\p{N}"“«¿¡(])|(?<=[。！？])/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

export function sentenceSplit(value: string): string[] {
  return splitSentences(value).filter((sentence) => sentence.length > (usesUnspacedScript(sentence) ? 10 : 30));
}

export function ensureSentence(value: string): string {
  const clean = value.trim().replace(/\s+/g, " ");
  if (!clean) return clean;
  const capped = clean.charAt(0).toUpperCase() + clean.slice(1);
  return /[.!?]$/.test(capped) ? capped : `${capped}.`;
}

export function unique<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    const k = key(item);
    if (seen.has(k)) continue;
    seen.add(k);
    result.push(item);
  }
  return result;
}

/**
 * Deterministic text-fit estimate used by the layout validator.
 * Average glyph width is ~0.52em for sans, 0.48em for serif at normal tracking.
 */
/**
 * Width of a word in em, from the font's measured glyph advances (font-metrics.ts), or null for a font without a table
 * (a custom template's font): those keep the flat 0.51 em estimate. The flat estimate was 10–21% too wide for Calibri,
 * Garamond and Corbel, which shrank their text for nothing, and 4–14% too narrow for bold Verdana, bold Georgia and
 * Bookman, which split "telecommuting" across two lines in a timeline (measured on 403 deck strings, 2026-12-18).
 */
export function wordWidthEm(word: string, font?: string, bold?: boolean): number | null {
  const faces = font ? FONT_METRICS[font.split(",")[0].replace(/["']/g, "").trim().toLowerCase()] : undefined;
  if (!faces) return null;
  const face = faces[bold ? 1 : 0];
  let width = 0;
  for (const ch of word) {
    // Accented letters advance like their base letter; anything else outside ASCII like an "n".
    const code = ch.normalize("NFD").charCodeAt(0);
    width += face[code >= 32 && code <= 126 ? code - 32 : 78];
  }
  return width / 1000;
}

/** Rendering at small sizes runs a little wider than the outline advances; keep this much of the line free. */
export const MEASURED_SAFETY = 0.96;

/**
 * Where PowerPoint may start a new line: at spaces, and after a hyphen that a letter follows (a long URL wraps at
 * "e-vivacity-|scooter"; "800-12" stays whole). Treating a whole URL as one word shrank reference lists for nothing.
 */
export const LINE_BREAKS = /\s+|(?<=-)(?=\p{L})/u;

export function estimateTextHeight(
  text: string,
  options: { widthInches: number; fontSizePt: number; lineHeight?: number; minLines?: number; font?: string; bold?: boolean },
): number {
  const { widthInches, fontSizePt } = options;
  const lineHeight = options.lineHeight ?? 1.22;
  if (!text.trim()) return 0;
  if (wordWidthEm(" ", options.font, options.bold) !== null) {
    const width = widthInches * 72 * MEASURED_SAFETY;
    const space = wordWidthEm(" ", options.font, options.bold)! * fontSizePt;
    const measured = text.split("\n").reduce((total, paragraph) => {
      let lines = 1;
      let current = 0;
      for (const word of paragraph.split(LINE_BREAKS).filter(Boolean)) {
        const w = wordWidthEm(word, options.font, options.bold)! * fontSizePt;
        if (w > width) {
          // A word wider than the box breaks across lines: count every line it takes.
          lines += (current === 0 ? 0 : 1) + Math.ceil(w / width) - 1;
          current = w % width;
        } else if (current > 0 && current + space + w > width) {
          lines += 1;
          current = w;
        } else {
          current += (current > 0 ? space : 0) + w;
        }
      }
      return total + lines;
    }, 0);
    return Math.max(options.minLines ?? 0, measured) * fontSizePt * lineHeight;
  }
  const avgCharWidthPt = fontSizePt * 0.51;
  const charsPerLine = Math.max(8, Math.floor((widthInches * 72) / avgCharWidthPt));
  const lines = text.split("\n").reduce((total, paragraph) => {
    const words = paragraph.split(/\s+/).filter(Boolean);
    let linesForParagraph = 1;
    let current = 0;
    for (const word of words) {
      const addition = (current === 0 ? 0 : 1) + word.length;
      if (word.length > charsPerLine) {
        // A word wider than the box breaks across lines (or spills): count every line it takes.
        const pieces = Math.ceil(word.length / charsPerLine);
        linesForParagraph += (current === 0 ? 0 : 1) + pieces - 1;
        current = word.length - (pieces - 1) * charsPerLine;
      } else if (current + addition > charsPerLine) {
        linesForParagraph += 1;
        current = word.length;
      } else {
        current += addition;
      }
    }
    return total + linesForParagraph;
  }, 0);
  return Math.max(options.minLines ?? 0, lines) * fontSizePt * lineHeight;
}

let wordSegmenter: Intl.Segmenter | null | undefined;

/** Dictionary-based word breaking built into the JavaScript runtime (ICU); no downloads, no network. */
function segmentWords(value: string): string {
  if (wordSegmenter === undefined) {
    try {
      wordSegmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "word" }) : null;
    } catch {
      wordSegmenter = null;
    }
  }
  if (!wordSegmenter) return value;
  const words: string[] = [];
  for (const part of wordSegmenter.segment(value)) if (part.isWordLike) words.push(part.segment);
  return words.join(" ");
}

export function normalizeForCompare(value: string): string {
  let cleaned = value
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (UNSPACED_SCRIPT.test(cleaned)) cleaned = segmentWords(cleaned).replace(/\s+/g, " ").trim();
  return cleaned;
}

/**
 * Language-aware replacement for `word.length > min`. Words in unspaced scripts are short by nature
 * (two Han characters are a full word), so they only need two characters.
 */
export function isMeaningfulToken(word: string, minExclusive: number): boolean {
  return UNSPACED_SCRIPT.test(word) ? word.length >= 2 : word.length > minExclusive;
}

export function similarity(a: string, b: string): number {
  const aw = new Set(normalizeForCompare(a).split(" ").filter((word) => isMeaningfulToken(word, 2)));
  const bw = new Set(normalizeForCompare(b).split(" ").filter((word) => isMeaningfulToken(word, 2)));
  if (!aw.size || !bw.size) return 0;
  let shared = 0;
  for (const word of aw) if (bw.has(word)) shared += 1;
  return (shared * 2) / (aw.size + bw.size);
}

export function hashString(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function toPlainParagraph(value: string, maxWords = 42): string {
  const words = value.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return ensureSentence(words.join(" "));
  return ensureSentence(`${words.slice(0, maxWords).join(" ")}…`);
}

/** Like slugify, but never collides for names written in scripts the ASCII slug cannot represent. */
export function slugifyId(value: string): string {
  const ascii = value.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return ascii || `x-${hashString(value)}`;
}
