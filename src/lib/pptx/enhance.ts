/**
 * PPTX post-processing.
 *
 * Bug fixed here: PptxGenJS hard-codes `lang="en-US"` on every text run (measured: 274 runs on slides and 40
 * in notes for a 10-slide deck), including decks written in Hindi, Chinese, Arabic, … PowerPoint then
 * spell-checks that text against English (red squiggles everywhere), picks fonts by the wrong language, and
 * screen readers announce it with the wrong voice. The builder cannot be told otherwise per run without
 * touching hundreds of call sites, so the language is corrected once, on the finished archive.
 *
 * Safety: English decks (the default) are returned untouched — same Buffer instance, byte-identical.
 * Only `lang` attributes inside slide and notes XML are rewritten; nothing structural changes.
 */
import JSZip from "jszip";
import { detectLanguage, languageByCode, resolveLanguage } from "@/lib/i18n/languages";

const SLIDE_PARTS = /^ppt\/(?:slides\/slide|notesSlides\/notesSlide)\d+\.xml$/;
const BCP47 = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

/**
 * The BCP-47 tag to stamp on the deck, or null to leave PptxGenJS's English default alone.
 * An explicit non-English language choice wins; otherwise the slide text itself decides (confident detection only).
 */
export function exportLanguageTag(requested: string | null | undefined, sampleText: string): string | null {
  const explicit = resolveLanguage(requested);
  if (explicit && explicit.code !== "en") return explicit.dateLocale;
  const sample = sampleText.slice(0, 20_000);
  if (sample.trim().length >= 40) {
    const found = detectLanguage(sample);
    if (found.code !== "en" && found.confidence >= 0.6) return languageByCode(found.code).dateLocale;
  }
  return null;
}

export type LanguageTagResult = { buffer: Buffer; changedParts: number; changedRuns: number };

/**
 * Languages with their own script can be tagged run by run: the engine's own narrative sentences are English
 * (documented limitation), so only runs that actually contain the target script are re-tagged and English
 * text inside a Hindi deck keeps its correct English tag. Latin-script languages (Spanish, French, …) cannot be
 * told apart from English by script, so the whole deck is tagged.
 */
const SCRIPT_BY_LANGUAGE: Record<string, RegExp> = {
  hi: /\p{Script=Devanagari}/u,
  mr: /\p{Script=Devanagari}/u,
  bn: /\p{Script=Bengali}/u,
  ta: /\p{Script=Tamil}/u,
  te: /\p{Script=Telugu}/u,
  gu: /\p{Script=Gujarati}/u,
  ar: /\p{Script=Arabic}/u,
  fa: /\p{Script=Arabic}/u,
  he: /\p{Script=Hebrew}/u,
  ru: /\p{Script=Cyrillic}/u,
  uk: /\p{Script=Cyrillic}/u,
  el: /\p{Script=Greek}/u,
  zh: /\p{Script=Han}/u,
  ja: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
  ko: /\p{Script=Hangul}/u,
  th: /\p{Script=Thai}/u,
};

const RUN = /<a:r>([\s\S]*?)<\/a:r>/g;

/** Rewrites `lang="en-US"` to `tag` in slide and notes parts. Returns the input buffer when nothing applies. */
export async function applyLanguageTag(buffer: Buffer, tag: string | null | undefined): Promise<LanguageTagResult> {
  if (!tag || !BCP47.test(tag) || tag === "en-US") return { buffer, changedParts: 0, changedRuns: 0 };
  const script = SCRIPT_BY_LANGUAGE[tag.split("-")[0].toLowerCase()];
  const zip = await JSZip.loadAsync(buffer);
  let changedParts = 0;
  let changedRuns = 0;
  for (const name of Object.keys(zip.files)) {
    if (!SLIDE_PARTS.test(name)) continue;
    const entry = zip.file(name);
    if (!entry) continue;
    const xml = await entry.async("string");
    let count = 0;
    const retag = (fragment: string) =>
      fragment.replace(/\blang="en-US"/g, () => {
        count += 1;
        return `lang="${tag}"`;
      });
    const next = script
      ? xml.replace(RUN, (run, inner: string) => {
          const text = (inner.match(/<a:t>([\s\S]*?)<\/a:t>/)?.[1] ?? "");
          return script.test(text) ? retag(run) : run;
        })
      : retag(xml);
    if (count > 0) {
      zip.file(name, next);
      changedParts += 1;
      changedRuns += count;
    }
  }
  if (changedParts === 0) return { buffer, changedParts, changedRuns };
  const out = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
  return { buffer: out, changedParts, changedRuns };
}

/** Plain text of a deck's slides, for language detection. */
export function deckSampleText(slides: { title: string; content: { body?: string; bullets?: string[]; subtitle?: string } }[]): string {
  return slides
    .map((slide) => [slide.title, slide.content?.subtitle, slide.content?.body, ...(slide.content?.bullets ?? [])].filter(Boolean).join(" "))
    .join("\n");
}

/**
 * One-call wrapper for the export paths. Returns a new result object (never mutates `built`) and can never
 * fail an export: any problem leaves the original, fully valid file in place.
 */
export async function tagBuiltDeck<T extends { buffer: Buffer; bytes: number }>(
  built: T,
  requestedLanguage: string | null | undefined,
  slides: Parameters<typeof deckSampleText>[0],
): Promise<T> {
  try {
    const tag = exportLanguageTag(requestedLanguage, deckSampleText(slides));
    const result = await applyLanguageTag(built.buffer, tag);
    return result.changedRuns > 0 ? { ...built, buffer: result.buffer, bytes: result.buffer.length } : built;
  } catch {
    return built;
  }
}
