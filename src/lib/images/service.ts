/**
 * Image service: prompt → generate → quality check (with automatic retry) → store as a project asset.
 * Also: infographic creation and "illustrate the whole deck" with smart placement and one consistent style.
 */
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { assets, projects, slides } from "@/db/schema";
import type { LayoutId, SlideContent, ThemeTokens } from "@/lib/types";
import { writeImagePrompt, type ImagePrompt, type ImagePurpose } from "@/lib/images/prompt";
import { generateImage, providerStatus, type GeneratedImage } from "@/lib/images/providers";
import { assessImage, type QualityReport } from "@/lib/images/quality";
import { getImageStyle, type ImageStyleId } from "@/lib/images/styles";
import { applyPlacement, smartPlacement, type Placement } from "@/lib/images/placement";
import { buildInfographic } from "@/lib/images/infographic";
import { normalizeRaster } from "@/lib/visuals/image-sanitize";
import { sanitizeSvg } from "@/lib/visuals/svg-sanitize";
import { safeParseDiagram } from "@/lib/visuals/diagram";
import { guardedFetchBytes } from "@/lib/visuals/net-guard";
import { searchOpenverse, type OpenverseHit } from "@/lib/visuals/openverse";
import { searchWikipediaImage } from "@/lib/visuals/wikipedia-image";
import { keywordsFrom } from "@/lib/visuals/intent";
import { slugify } from "@/lib/text";

export type Candidate = {
  assetId: string;
  url: string;
  width: number;
  height: number;
  seed: number;
  variation: number;
  provider: string;
  model: string;
  watermark: boolean;
  quality: QualityReport;
  prompt: string;
};

type DeckContext = { projectId: string; title: string; topic: string; theme: ThemeTokens };
type SlideRow = { id: string; layout: string; title: string; content: SlideContent };

const assetUrl = (projectId: string, assetId: string) => `/api/projects/${projectId}/assets/${assetId}`;

function creditFor(image: GeneratedImage): { credit: string; licence: string } {
  switch (image.provider) {
    case "pollinations":
      return { credit: `Generated with Pollinations.ai (${image.model})`, licence: "AI-generated image — see pollinations.ai terms" };
    case "sdwebui":
    case "comfyui":
      return { credit: `Generated with ${image.model}`, licence: "AI-generated on your own machine" };
    default:
      return { credit: "SlideForge abstract art", licence: "Generated locally — free to use" };
  }
}

async function storeGenerated(input: { projectId: string; image: GeneratedImage; prompt: ImagePrompt; alt: string }): Promise<{ id: string; bytes: Buffer; mimeType: string; width: number; height: number }> {
  // Re-encode without metadata (and prove the bytes are the declared format), exactly like uploads.
  const normalized = await normalizeRaster(input.image.bytes, input.image.mimeType);
  const sha = createHash("sha256").update(normalized.buffer).digest("hex").slice(0, 24);
  const { credit, licence } = creditFor(input.image);
  const extension = normalized.mimeType === "image/png" ? "png" : normalized.mimeType === "image/webp" ? "webp" : "jpg";
  const [row] = await db
    .insert(assets)
    .values({
      projectId: input.projectId,
      kind: "image",
      filename: `${slugify(input.prompt.subject).slice(0, 40) || "image"}-${input.prompt.purpose}-${input.prompt.seed}.${extension}`,
      mimeType: normalized.mimeType,
      bytes: normalized.buffer.byteLength,
      width: normalized.width,
      height: normalized.height,
      orientation: (normalized.width ?? 1) >= (normalized.height ?? 1) * 1.08 ? "landscape" : (normalized.height ?? 1) >= (normalized.width ?? 1) * 1.08 ? "portrait" : "square",
      origin: input.image.provider === "offline" ? "generated-offline" : "generated",
      credit,
      licence,
      altText: input.alt.slice(0, 200),
      sha,
      dataBase64: normalized.buffer.toString("base64"),
      // The full prompt is kept so the image can be explained and varied later.
      sourceText: `${input.prompt.prompt}\n---\nnegative: ${input.prompt.negativePrompt}\nseed: ${input.prompt.seed}\nstyle: ${input.prompt.style}`,
    })
    .returning({ id: assets.id });
  return { id: row.id, bytes: normalized.buffer, mimeType: normalized.mimeType, width: normalized.width ?? input.image.width, height: normalized.height ?? input.image.height };
}

/** One candidate: generate, check, and retry with a new seed (up to twice) when the picture fails a hard check. */
async function generateOne(deck: DeckContext, slide: SlideRow, purpose: ImagePurpose, style: ImageStyleId, variation: number, subjectOverride?: string | null): Promise<Candidate> {
  let best: { image: GeneratedImage; prompt: ImagePrompt; quality: QualityReport } | null = null;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const prompt = writeImagePrompt({
      projectId: deck.projectId,
      slideId: slide.id,
      slide,
      deck: { topic: deck.topic, title: deck.title },
      theme: deck.theme,
      style,
      purpose,
      variation: variation + attempt * 50,
      subjectOverride,
    });
    try {
      const image = await generateImage(
        { prompt: prompt.prompt, negativePrompt: prompt.negativePrompt, width: prompt.width, height: prompt.height, seed: prompt.seed, style },
        { colours: [deck.theme.colors.primary, deck.theme.colors.accent, deck.theme.colors.bg] },
      );
      const quality = await assessImage(image.bytes, { width: prompt.width, height: prompt.height, purpose, watermark: image.watermark });
      if (!best || quality.score > best.quality.score) best = { image, prompt, quality };
      if (quality.ok) break;
    } catch (error) {
      lastError = error;
      break; // provider errors (offline, busy, misconfigured) are not fixed by retrying with another seed
    }
  }
  if (!best) throw lastError instanceof Error ? lastError : new Error("No picture was produced.");
  const alt = purpose === "background" ? `Background picture: ${best.prompt.subject}` : `Illustration: ${best.prompt.subject}`;
  const stored = await storeGenerated({ projectId: deck.projectId, image: best.image, prompt: best.prompt, alt });
  return {
    assetId: stored.id,
    url: assetUrl(deck.projectId, stored.id),
    width: stored.width,
    height: stored.height,
    seed: best.prompt.seed,
    variation,
    provider: best.image.provider,
    model: best.image.model,
    watermark: best.image.watermark,
    quality: best.quality,
    prompt: best.prompt.prompt,
  };
}

async function loadDeck(projectId: string): Promise<{ deck: DeckContext; settings: Record<string, unknown> } | null> {
  const { getProjectBundle } = await import("@/lib/repo");
  const bundle = await getProjectBundle(projectId);
  if (!bundle) return null;
  return { deck: { projectId, title: bundle.title, topic: bundle.topic, theme: bundle.theme }, settings: (bundle.settings ?? {}) as Record<string, unknown> };
}

async function loadSlide(projectId: string, slideId: string): Promise<SlideRow | null> {
  const [row] = await db.select().from(slides).where(and(eq(slides.projectId, projectId), eq(slides.id, slideId))).limit(1);
  return row ? { id: row.id, layout: row.layout, title: row.title, content: row.content as SlideContent } : null;
}

export function deckStyle(settings: Record<string, unknown>): ImageStyleId {
  return getImageStyle(typeof settings.imageStyle === "string" ? settings.imageStyle : null).id;
}

export async function setDeckStyle(projectId: string, style: ImageStyleId) {
  const [row] = await db.select({ settings: projects.settings }).from(projects).where(eq(projects.id, projectId)).limit(1);
  await db.update(projects).set({ settings: { ...((row?.settings ?? {}) as object), imageStyle: getImageStyle(style).id } as never, updatedAt: new Date() }).where(eq(projects.id, projectId));
}

export async function generateCandidates(input: { projectId: string; slideId: string; purpose: ImagePurpose; style?: ImageStyleId | null; count?: number; startVariation?: number; subject?: string | null }) {
  const loaded = await loadDeck(input.projectId);
  if (!loaded) throw Object.assign(new Error("Project not found"), { status: 404 });
  const slide = await loadSlide(input.projectId, input.slideId);
  if (!slide) throw Object.assign(new Error("Slide not found"), { status: 404 });
  const style = input.style ?? deckStyle(loaded.settings);
  const count = Math.max(1, Math.min(3, input.count ?? 3));
  const start = Math.max(0, Math.min(10_000, input.startVariation ?? 0));
  const candidates: Candidate[] = [];
  const errors: string[] = [];
  // Sequential on purpose: the free online tier rate-limits parallel requests.
  for (let index = 0; index < count; index += 1) {
    try {
      candidates.push(await generateOne(loaded.deck, slide, input.purpose, style, start + index, input.subject));
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "Generation failed");
      if (!candidates.length && index === 0) break; // first failure is usually systemic (offline, busy, misconfigured)
    }
  }
  const preview = writeImagePrompt({ projectId: input.projectId, slideId: slide.id, slide, deck: { topic: loaded.deck.topic, title: loaded.deck.title }, theme: loaded.deck.theme, style, purpose: input.purpose, variation: start, subjectOverride: input.subject });
  return { candidates, errors, style, prompt: preview.prompt, subject: preview.subject, placement: smartPlacement(slide.layout, slide.content), provider: providerStatus() };
}

/** Puts a stored asset on a slide (smart placement unless forced) and saves the slide. */
export async function applyAsset(input: { projectId: string; slideId: string; assetId: string; placement?: Placement | "auto" }) {
  const slide = await loadSlide(input.projectId, input.slideId);
  if (!slide) throw Object.assign(new Error("Slide not found"), { status: 404 });
  const [asset] = await db.select().from(assets).where(and(eq(assets.projectId, input.projectId), eq(assets.id, input.assetId))).limit(1);
  if (!asset) throw Object.assign(new Error("Image not found"), { status: 404 });
  let placement = input.placement && input.placement !== "auto" ? input.placement : smartPlacement(slide.layout, slide.content).placement;
  if (placement === "none") placement = "background";
  const quality = await assessImage(Buffer.from(asset.dataBase64, "base64"), { width: asset.width ?? 1024, height: asset.height ?? 768, purpose: placement === "background" ? "background" : "illustration" });
  const applied = applyPlacement({
    layout: slide.layout as LayoutId,
    content: slide.content,
    asset: { id: asset.id, url: assetUrl(input.projectId, asset.id), width: asset.width, height: asset.height, alt: asset.altText || "Slide picture", credit: asset.credit, licence: asset.licence },
    placement,
    focal: quality.focal,
  });
  await db.update(slides).set({ layout: applied.layout, content: applied.content, updatedAt: new Date() }).where(eq(slides.id, slide.id));
  return { placement: applied.placement, layout: applied.layout, focal: quality.focal };
}

export async function removeBackground(projectId: string, slideId: string) {
  const slide = await loadSlide(projectId, slideId);
  if (!slide) throw Object.assign(new Error("Slide not found"), { status: 404 });
  const { background: _removed, ...rest } = slide.content;
  void _removed;
  await db.update(slides).set({ content: rest as SlideContent, updatedAt: new Date() }).where(eq(slides.id, slideId));
}

export async function setBackgroundOpacity(projectId: string, slideId: string, opacity: number) {
  const slide = await loadSlide(projectId, slideId);
  if (!slide?.content.background) throw Object.assign(new Error("This slide has no background picture."), { status: 422 });
  const value = Math.min(0.9, Math.max(0.1, opacity));
  await db.update(slides).set({ content: { ...slide.content, background: { ...slide.content.background, opacity: value } }, updatedAt: new Date() }).where(eq(slides.id, slideId));
}

/** Turns a slide's content into an infographic picture (the original text stays stored, so switching back loses nothing). */
export async function makeInfographic(projectId: string, slideId: string) {
  const loaded = await loadDeck(projectId);
  if (!loaded) throw Object.assign(new Error("Project not found"), { status: 404 });
  const slide = await loadSlide(projectId, slideId);
  if (!slide) throw Object.assign(new Error("Slide not found"), { status: 404 });
  const graphic = buildInfographic(slide, loaded.deck.theme);
  if (!graphic) throw Object.assign(new Error("This slide needs at least two numbers, three steps, two columns or three points to make an infographic."), { status: 422 });
  const clean = sanitizeSvg(graphic.svg);
  if (!clean.ok) throw Object.assign(new Error(`The infographic could not be prepared: ${clean.reason}`), { status: 500 });
  const svgBytes = Buffer.from(clean.svg, "utf8");
  const [row] = await db
    .insert(assets)
    .values({
      projectId,
      kind: "diagram-svg",
      filename: `${slugify(slide.title).slice(0, 40) || "infographic"}-infographic.svg`,
      mimeType: "image/svg+xml",
      bytes: svgBytes.byteLength,
      width: clean.width,
      height: clean.height,
      orientation: "landscape",
      origin: "infographic",
      credit: "SlideForge infographic",
      licence: "Generated from your slide — free to use",
      altText: graphic.alt,
      sha: createHash("sha256").update(svgBytes).digest("hex").slice(0, 24),
      dataBase64: svgBytes.toString("base64"),
      sourceText: `infographic:${graphic.kind}`,
    })
    .returning({ id: assets.id });
  const diagram = safeParseDiagram({
    version: 2,
    type: graphic.kind === "flow" ? "process" : "comparison",
    title: (slide.title || "Infographic").slice(0, 120),
    nodes: [],
    edges: [],
    layout: "auto",
    render: "image",
    imageAssetId: row.id,
    imageUrl: assetUrl(projectId, row.id),
    caption: `Infographic made from this slide's ${graphic.kind === "stats" ? "figures" : graphic.kind === "flow" ? "steps" : graphic.kind === "comparison" ? "columns" : "points"}`,
  });
  if (!diagram.success) throw Object.assign(new Error(diagram.message), { status: 500 });
  await db.update(slides).set({ layout: "diagram", content: { ...slide.content, diagram: diagram.data }, updatedAt: new Date() }).where(eq(slides.id, slideId));
  return { kind: graphic.kind, items: graphic.items, assetId: row.id };
}

type Slot = { index: number; id: string; title: string; layout: string; placement: Exclude<Placement, "none">; score: number; concrete: boolean };

/**
 * The slides that would take a picture (none yet, and smart placement finds a place), best first, and why the others are
 * skipped. "Best" is where a picture helps most: the cover, then slides about something you can see (a concrete subject,
 * judged like the visual-intent check), with the picture beside the points rather than behind them.
 */
async function pictureSlots(projectId: string, order: "impact" | "visible" = "impact") {
  const rows = await db.select().from(slides).where(eq(slides.projectId, projectId)).orderBy(slides.position);
  const open: Slot[] = [];
  const skipped: { slide: number; title: string; reason: string }[] = [];
  for (const [index, row] of rows.entries()) {
    const content = row.content as SlideContent;
    if (content.image?.assetId || content.background?.assetId) {
      skipped.push({ slide: index + 1, title: row.title, reason: "Already has a picture." });
      continue;
    }
    const decision = smartPlacement(row.layout, content);
    if (decision.placement === "none") {
      skipped.push({ slide: index + 1, title: row.title, reason: decision.reason });
      continue;
    }
    const concrete = keywordsFrom(row.title, 6).some((word) => !ABSTRACT_WORDS.has(word));
    const visible = decision.placement !== "background";
    const cover = row.layout === "title";
    // "Questions & discussion" names nothing a camera can see: a stock photo there is decoration (it put a random
    // classroom behind a solar-energy Q&A). The cover always qualifies; it stands for the whole topic.
    if (order === "impact" && !cover && !concrete) {
      skipped.push({ slide: index + 1, title: row.title, reason: "Nothing on this slide for a photo to show." });
      continue;
    }
    // impact: cover first (a full-bleed photo sets the tone), then concrete subjects with a visible picture.
    // visible: the user's own pictures go where they are seen clearly first, the cover next.
    const score = order === "impact" ? (cover ? 10 : 0) + (visible ? 4 : 1) + (concrete ? 3 : 0) : (visible ? 6 : 0) + (cover ? 3 : 0) + (concrete ? 1 : 0);
    open.push({ index, id: row.id, title: row.title, layout: row.layout, placement: decision.placement, score, concrete });
  }
  open.sort((a, b) => b.score - a.score || a.index - b.index);
  return { open, skipped };
}

// Words that name an idea rather than something a camera can see (a photo of "strategy" is decoration, not evidence).
const ABSTRACT_WORDS = new Set("strategy plan roadmap approach framework process system solution solutions value growth results outcomes impact analysis performance metrics goals objectives benefits challenges opportunities recommendations steps timeline budget risk risks overview introduction summary conclusion agenda questions discussion takeaways ideas concepts matters works understanding check".split(" "));
/** The user's own pictures (already stored as assets), in the order they were chosen, go on the slides that need one. */
export async function placeOwnPictures(input: { projectId: string; assetIds: string[] }) {
  const { open, skipped } = await pictureSlots(input.projectId, "visible");
  const queue = [...input.assetIds];
  const done: { slide: number; title: string; placement: string }[] = [];
  const errors: string[] = [];
  for (const slot of open) {
    const assetId = queue.shift();
    if (!assetId) {
      skipped.push({ slide: slot.index + 1, title: slot.title, reason: "No more of your pictures to place." });
      continue;
    }
    try {
      const applied = await applyAsset({ projectId: input.projectId, slideId: slot.id, assetId, placement: slot.placement });
      done.push({ slide: slot.index + 1, title: slot.title, placement: applied.placement });
    } catch (error) {
      errors.push(`Slide ${slot.index + 1}: ${error instanceof Error ? error.message : "failed"}`);
    }
  }
  return { done, skipped, errors, unused: queue.length };
}

const WEB_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

/** Downloads one licensed search result (SSRF-guarded, size-capped), cleans it and stores it with its credit. */
async function importWebPhoto(projectId: string, hit: OpenverseHit): Promise<string> {
  let lastError: unknown = null;
  for (const url of [...new Set([hit.url, hit.thumbnail])]) {
    try {
      const fetched = await guardedFetchBytes(url, { maxBytes: 6 * 1024 * 1024, timeoutMs: 12_000, acceptTypes: WEB_IMAGE_TYPES });
      const normalized = await normalizeRaster(fetched.body, fetched.contentType);
      if (Math.min(normalized.width ?? 0, normalized.height ?? 0) < 320) throw new Error("too small");
      // A short credit fits under the picture (shown as "© credit · licence"); the source link keeps the full attribution.
      const licence = /^(CC0|PDM)/i.test(hit.licence) ? "Public domain" : hit.licence.startsWith("BY") ? `CC ${hit.licence}` : hit.licence;
      const credit = `${hit.creator ?? (hit.title || "Unknown")} via ${hit.source === "wikipedia" ? "Wikipedia" : "Openverse"}`.slice(0, 160);
      const width = normalized.width ?? 1600;
      const height = normalized.height ?? 900;
      const [row] = await db
        .insert(assets)
        .values({
          projectId,
          kind: "image",
          filename: `${slugify(hit.title).slice(0, 60) || "photo"}.${normalized.mimeType === "image/png" ? "png" : normalized.mimeType === "image/webp" ? "webp" : "jpg"}`,
          mimeType: normalized.mimeType,
          bytes: normalized.buffer.byteLength,
          width,
          height,
          orientation: Math.abs(width - height) / Math.max(width, height) < 0.08 ? "square" : width > height ? "landscape" : "portrait",
          origin: "search",
          sourceUrl: hit.landing ?? hit.url,
          credit,
          licence: licence.slice(0, 80),
          altText: hit.title.slice(0, 200),
          sha: createHash("sha256").update(normalized.buffer).digest("hex").slice(0, 24),
          dataBase64: normalized.buffer.toString("base64"),
        })
        .returning({ id: assets.id });
      return row.id;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("The photo could not be downloaded.");
}

// Who the deck is for, or what kind of document it is: never the subject of a photo ("students" would find classrooms).
const AUDIENCE_WORDS = new Set("class grade students student pupils learners beginners team teams executives executive leadership board investors managers staff employees audience course lesson lessons guide basics fundamentals explained understanding presentation deck briefing review update report quarterly annual".split(" "));

/** The words that name what the topic is about: "Photosynthesis for class 8 students" → ["photosynthesis"]. */
function subjectWords(topic: string): string[] {
  const keep = (text: string) => keywordsFrom(text, 6).filter((word) => !ABSTRACT_WORDS.has(word) && !AUDIENCE_WORDS.has(word));
  const core = keep(topic.replace(/\s+(for|to)\s+.+$/i, ""));
  // "Product launch plan for a new mobile banking app": the head is all broad words, so the subject is what follows.
  const words = core.some((word) => !BROAD_WORDS.has(word)) ? core : keep(topic).length ? keep(topic) : core;
  // The specific words lead ("microservice" before "engineering"), so every search is anchored to the real subject.
  return [...words.filter((word) => !BROAD_WORDS.has(word)), ...words.filter((word) => BROAD_WORDS.has(word))].slice(0, 3);
}

// Broad words that appear in thousands of unrelated photo titles ("engineering" finds course certificates and an
// engineer's grave). A photo must also name one of the topic's specific words when it has any.
const BROAD_WORDS = new Set(
  "engineering design designs platform platforms system systems strategy strategies plan plans planning product products launch launching new app apps application applications business management development process processes model models framework data technology technologies digital service services solution solutions project projects program programme analysis overview introduction future modern global approach operations performance growth market markets industry innovation research science study studies work working world people life company companies organisation organization".split(" "),
);

// Pictures that are documents, graphics or biographies rather than photographs of the subject.
const NOT_A_SUBJECT_PHOTO = [
  /\b(certificate|diploma|logo|logos|screenshot|screen shot|slides?|poster|flyer|banner|badge|icons?|infographic|diagram|chart|brochure|leaflet|letterhead|signature|stamp|ticket|receipt|business card|book cover|title page|scan(ned)? (page|document))\b/i,
  /\b(grave|graves|gravestone|headstone|tomb|tombstone|memorial|obituary|cemetery|burial|funeral)\b/i,
  /\(\s*[^)]*\b1[0-9]{3}\b[^)]*[–-][^)]*\b(1[0-9]{3}|20[0-9]{2})\b\s*\)/, // "(5 June 1815 – 21 January 1872)": a biography
  /\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{9,}\b/, // "84AYFL8USCSF": an upload or course code
  // Adverts uploaded as photos: "Solar Energy Solutions for Homes & Businesses in Lucknow | Aashirwad Solutions" was a
  // text-filled flyer that ended up as a deck's cover. A " | Brand" title or a sales word marks them.
  /\s\|\s/,
  /\b(solutions|services|pvt|ltd|llc|dealers?|suppliers?|installers?|for sale|best price|call now|contact us|book now)\b/i,
  // Event announcements: "#ACRM2022 Symposia: Using Open-Source Machine Learning…" was a text flyer on an ML slide.
  /#\w|\b(symposi(?:a|um)|conference|webinar|seminar|summit|keynote)\b/i,
  // Film stills: "A.I. - Artificial Intelligence - (2001)" put a scene from the film on "What is AI?" (2026-12-11).
  /\(\s*(?:19|20)\d{2}\s*\)\s*$|\b(movie|trailer|film still|still from)\b/i,
];

const ARTWORK_TAG = /^(art|aiart|ai art|digitalart|digital art|3dart|3d art|midjourney|stable ?diffusion|dall-?e|generative art|render|blender|painting|illustration)$/i;

const wordIn = (text: string, stem: string) => new RegExp(`\\b${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(text);

/** How well a search result fits the words it was found for: title and tags must name the subject; big landscape photos win. */
export function photoFit(hit: OpenverseHit, words: string[], usedCreators: Set<string>, titleWords: string[] = []): number {
  const title = hit.title.toLowerCase();
  const tags = hit.tags.join(" ");
  if (NOT_A_SUBJECT_PHOTO.some((pattern) => pattern.test(hit.title))) return 0;
  // Artwork uploaded as a "photograph": one uploader's AI paintings, all titled "Artificial intelligence" and tagged
  // "ai, art", put a lighthouse on "What is AI?" (2026-12-11). A deck about art keeps them.
  if (!words.some((word) => /^(arts?|artworks?|artists?|paintings?)$/.test(word)) && hit.tags.some((tag) => ARTWORK_TAG.test(tag))) return 0;
  let score = 0;
  let specific = 0;
  const specificWords = words.filter((word) => !BROAD_WORDS.has(word));
  for (const word of words) {
    const stem = word.length > 5 ? word.slice(0, -1) : word; // "volcanoes" ~ "volcano"
    const inTitle = wordIn(title, stem);
    const inTags = !inTitle && wordIn(tags, stem);
    if (inTitle) score += 3;
    else if (inTags) score += 1.5;
    if ((inTitle || inTags) && !BROAD_WORDS.has(word)) specific += 1;
  }
  if (score === 0) return 0; // nothing in common with the slide: never used, however pretty
  if (specificWords.length && specific === 0) return 0; // only broad words in common: not about this subject
  // A slide's photo names the slide's own subject in its title. Tags alone put a Latin treatise on "Deep learning", and
  // the topic word alone a film still ("A.I. Artificial Intelligence (2001)") on it (2026-12-11). The cover passes none.
  if (titleWords.length && !titleWords.some((word) => wordIn(title, word.length > 5 ? word.slice(0, -1) : word))) return 0;
  // A two-word subject needs both words: "mobile banking" must not accept a "Mobile Food Pantry" photo.
  if (specificWords.length >= 2 && specific < 2) return 0;
  if (hit.orientation === "landscape") score += 1.5;
  else if (hit.orientation === "portrait") score -= 1;
  if ((hit.width ?? 0) >= 1600) score += 1;
  else if ((hit.width ?? 0) < 900) score -= 1;
  if (hit.category && hit.category !== "photograph") score -= 1;
  if (hit.creator && usedCreators.has(hit.creator)) score -= 1.5; // variety: not every photo from one person
  return score;
}

/**
 * Web photos for the deck: the best slides for a picture (the cover, then concrete subjects) each get the free-licence
 * photograph (CC0, public domain, CC BY or CC BY-SA, from Openverse) that fits them best, stored with its creator and
 * licence so the credit shows. A photo must actually name the slide's subject in its title or tags. Searches are spaced
 * as Openverse asks; the first provider failure stops the run instead of retrying in a loop.
 */
export async function webPictureDeck(input: { projectId: string; limit?: number }) {
  const loaded = await loadDeck(input.projectId);
  if (!loaded) throw Object.assign(new Error("Project not found"), { status: 404 });
  const { open, skipped } = await pictureSlots(input.projectId, "impact");
  const limit = Math.max(1, Math.min(8, input.limit ?? 3));
  const topicWords = subjectWords(loaded.deck.topic);
  const done: { slide: number; title: string; placement: string; credit: string }[] = [];
  const errors: string[] = [];
  const used = new Set<string>();
  const usedCreators = new Set<string>();
  let unreachable = false;
  let searches = 0;
  const downloads: Promise<{ slot: Slot; hit: OpenverseHit; assetId: string | null }>[] = [];
  for (const slot of open) {
    if (downloads.length >= limit || searches >= limit + 3) {
      skipped.push({ slide: slot.index + 1, title: slot.title, reason: `Limit of ${limit} photos reached.` });
      continue;
    }
    // The cover is about the whole topic; other slides about their own subject, anchored to the topic.
    const own = keywordsFrom(slot.title, 4).filter((word) => !ABSTRACT_WORDS.has(word) && !AUDIENCE_WORDS.has(word) && !topicWords.includes(word));
    // A slide with a subject of its own never falls back to a topic-only search: that is how a generic "Artificial
    // intelligence" painting landed on "Machine learning". No photo beats a wrong one.
    const cover = slot.layout === "title";
    const queries = cover ? [topicWords.slice(0, 3)] : own.length ? [[...own.slice(0, 2), ...topicWords.slice(0, 1)]] : [topicWords.slice(0, 2)];
    const named = own.length ? own.slice(0, 2) : topicWords.slice(0, 2);
    const specific = named.filter((word) => !BROAD_WORDS.has(word));
    // A slide whose own subject is a broad word still needs a photo that names it: "AI in business" got a hiker on a
    // cliff that matched only the topic word "artificial" (2026-12-11).
    // The cover names the topic too: with nothing required, "Hybrid work policy" got a mule from "Hybrid (biology)" and
    // "Launching an electric scooter" a boat from "Electric Launch Company" (review 2026-12-13).
    const mustName = cover ? topicWords.filter((word) => !BROAD_WORDS.has(word)).slice(0, 2) : specific.length || !own.length ? specific : named;
    let picked: { hit: OpenverseHit; words: string[] } | null = null;
    for (const words of queries) {
      if (!words.length || picked) continue;
      searches += 1;
      const outcome = await searchOpenverse({ query: words.join(" "), licence: "cc0,pdm,by,by-sa", category: "photograph", limit: 16 });
      if (!outcome.ok) {
        errors.push(outcome.message);
        unreachable = outcome.kind === "unreachable";
        break;
      }
      const ranked = outcome.hits
        .filter((hit) => !used.has(hit.id))
        .map((hit) => ({ hit, fit: photoFit(hit, words, usedCreators, mustName) }))
        .filter((entry) => entry.fit > 0)
        .sort((a, b) => b.fit - a.fit);
      if (ranked[0]) picked = { hit: ranked[0].hit, words };
    }
    if (errors.length && !picked) break; // offline, throttled or refused: stop rather than hammer the provider
    // No stock photo names the subject: the lead photo of its Wikipedia article usually does ("Deep learning",
    // "AI in healthcare" had none on Openverse, 2026-12-11).
    if (!picked) {
      const query = cover ? topicWords.slice(0, 2) : [...own.slice(0, 2), ...topicWords.slice(0, 2)];
      const hit = await searchWikipediaImage(query.join(" "), mustName).catch(() => null);
      // A slide's article stays in the topic: "Thermal energy storage" named "storage" but not the water cycle (2026-12-13).
      const inTopic = cover || !topicWords.length || topicWords.some((word) => wordIn(hit?.title.toLowerCase() ?? "", word.length > 5 ? word.slice(0, -1) : word));
      if (hit && inTopic && !used.has(hit.id)) picked = { hit, words: query };
    }
    if (!picked) {
      skipped.push({ slide: slot.index + 1, title: slot.title, reason: "No photo matched this slide's subject closely enough." });
      continue;
    }
    // Searches stay one at a time (Openverse asks for spacing); the downloads run side by side while the next search goes.
    const chosen = picked;
    used.add(chosen.hit.id);
    if (chosen.hit.creator) usedCreators.add(chosen.hit.creator);
    downloads.push(
      importWebPhoto(input.projectId, chosen.hit).then(
        (assetId) => ({ slot, hit: chosen.hit, assetId }),
        () => ({ slot, hit: chosen.hit, assetId: null as string | null }),
      ),
    );
  }
  for (const { slot, hit, assetId } of await Promise.all(downloads)) {
    if (!assetId) {
      skipped.push({ slide: slot.index + 1, title: slot.title, reason: "The best photo could not be downloaded." });
      continue;
    }
    try {
      const applied = await applyAsset({ projectId: input.projectId, slideId: slot.id, assetId, placement: slot.placement });
      done.push({ slide: slot.index + 1, title: slot.title, placement: applied.placement, credit: hit.creator ?? hit.title });
    } catch (error) {
      errors.push(`Slide ${slot.index + 1}: ${error instanceof Error ? error.message : "failed"}`);
    }
  }
  done.sort((a, b) => a.slide - b.slide);
  return { done, skipped, errors, unreachable };
}

/**
 * "Best for the topic": the 2–3 pictures that help this deck most. Real photographs from the web come first (they are
 * evidence of the subject and carry a credit); when none fit and the web is reachable, the free image generator fills
 * the gap in the deck's style. Offline, nothing is substituted: the slides stay clean.
 */
export async function autoPictureDeck(input: { projectId: string; limit?: number }) {
  const limit = Math.max(1, Math.min(5, input.limit ?? 3));
  const web = await webPictureDeck({ projectId: input.projectId, limit });
  // A generator that stamps its mark on each picture is never chosen for the person: a watermarked AI "book" was put on a
  // slide of a professional deck (2026-12-11). "AI pictures", asked for by name, still uses it.
  if (web.done.length >= Math.min(2, limit) || web.unreachable || providerStatus().watermark) return { ...web, source: web.done.length ? ("web" as const) : ("none" as const) };
  try {
    const ai = await illustrateDeck({ projectId: input.projectId, limit: limit - web.done.length });
    return {
      done: [...web.done, ...ai.done.map((entry) => ({ ...entry, credit: "" }))],
      skipped: ai.skipped,
      errors: [...web.errors, ...ai.errors],
      unreachable: false,
      source: web.done.length && ai.done.length ? ("mixed" as const) : ai.done.length ? ("ai" as const) : web.done.length ? ("web" as const) : ("none" as const),
    };
  } catch (error) {
    return { ...web, errors: [...web.errors, error instanceof Error ? error.message : "AI pictures failed"], source: web.done.length ? ("web" as const) : ("none" as const) };
  }
}
/**
 * Illustrate the deck: one picture per suitable slide (smart placement decides where, data slides are skipped), all in the
 * deck's style. Bounded to `limit` slides per run so a request stays within time limits; returns what was done and why.
 */
export async function illustrateDeck(input: { projectId: string; style?: ImageStyleId | null; limit?: number }) {
  const loaded = await loadDeck(input.projectId);
  if (!loaded) throw Object.assign(new Error("Project not found"), { status: 404 });
  const style = input.style ?? deckStyle(loaded.settings);
  if (input.style) await setDeckStyle(input.projectId, input.style);
  const rows = await db.select().from(slides).where(eq(slides.projectId, input.projectId)).orderBy(slides.position);
  const limit = Math.max(1, Math.min(8, input.limit ?? 5));
  const done: { slide: number; title: string; placement: string; quality: number; watermark: boolean }[] = [];
  const skipped: { slide: number; title: string; reason: string }[] = [];
  const errors: string[] = [];
  for (const [index, row] of rows.entries()) {
    const content = row.content as SlideContent;
    if (content.image?.assetId || content.background?.assetId) {
      skipped.push({ slide: index + 1, title: row.title, reason: "Already has a picture." });
      continue;
    }
    const decision = smartPlacement(row.layout, content);
    if (decision.placement === "none") {
      skipped.push({ slide: index + 1, title: row.title, reason: decision.reason });
      continue;
    }
    if (done.length >= limit) {
      skipped.push({ slide: index + 1, title: row.title, reason: `Run limit of ${limit} pictures reached — run again to continue.` });
      continue;
    }
    try {
      const purpose: ImagePurpose = decision.placement === "background" ? "background" : "illustration";
      const candidate = await generateOne(loaded.deck, { id: row.id, layout: row.layout, title: row.title, content }, purpose, style, 0);
      await applyAsset({ projectId: input.projectId, slideId: row.id, assetId: candidate.assetId, placement: decision.placement });
      done.push({ slide: index + 1, title: row.title, placement: decision.placement, quality: candidate.quality.score, watermark: candidate.watermark });
    } catch (error) {
      errors.push(`Slide ${index + 1}: ${error instanceof Error ? error.message : "failed"}`);
      if (/busy|switched off|not reachable|not set|timed out/i.test(String(error))) break; // systemic: stop early
    }
  }
  return { style, done, skipped, errors, provider: providerStatus() };
}
