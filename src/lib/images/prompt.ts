/**
 * AI image prompt writer. Deterministic: the same slide, deck and style always produce the same prompt and seed, so a
 * deck's pictures stay consistent and "More like this" is reproducible.
 *
 *  - Context-aware: the subject comes from the slide (title, key nouns) and the deck topic; abstract business titles are
 *    turned into concrete visual metaphors ("Risks, controls and owners" → a shield and safety net, not a stock photo of
 *    the word "risk").
 *  - Consistent: one style preset and the deck's colour palette are written into every prompt; seeds come from a deck
 *    seed family.
 *  - Text-free: every prompt asks for no text, letters, numbers, logos or watermarks (and the negative prompt repeats it
 *    for local Stable Diffusion). Generators do not always obey; see the quality report.
 */
import type { SlideContent, ThemeTokens } from "@/lib/types";
import { getImageStyle, type ImageStyleId } from "@/lib/images/styles";
import { hashString } from "@/lib/text";

export type ImagePurpose = "illustration" | "background";

export type ImagePrompt = {
  prompt: string;
  negativePrompt: string;
  subject: string;
  seed: number;
  width: number;
  height: number;
  style: ImageStyleId;
  purpose: ImagePurpose;
};

const NO_TEXT = "no text, no letters, no words, no numbers, no captions, no logos, no watermark, no signature";
const BASE_NEGATIVE = "text, letters, words, numbers, typography, caption, watermark, logo, signature, label, blurry, low quality, jpeg artifacts, distorted, deformed, disfigured, extra limbs, extra fingers, bad anatomy, cropped, frame, border, collage";

/** Abstract words → concrete, drawable metaphors. Checked against the slide title and points. */
const METAPHORS: [RegExp, string][] = [
  [/\b(?:risks?|threat|security|safety|protect|compliance|control)/i, "a protective shield over a calm landscape, safety net, sense of security"],
  [/\b(?:growth|increase|scale|expand|rise|revenue|profit)/i, "an upward path climbing a gentle hill toward the light, sense of growth"],
  [/\b(?:decision|choice|option|trade-?offs?|crossroads)/i, "a crossroads with two clear paths, choosing a direction"],
  [/\b(?:team|people|owner|collaborat|stakeholder|culture|leadership)/i, "a diverse team collaborating around a table, warm and focused"],
  [/\b(?:process|workflow|steps?|pipeline|operat)/i, "interlocking gears and a smooth conveyor of objects moving forward"],
  [/\b(?:data|analytics|metric|measure|evidence|insight)/i, "glowing abstract data streams and charts floating in space"],
  [/\b(?:strategy|plan(?!et)|roadmap|vision|future|goal)/i, "a winding road toward a distant horizon at sunrise, a clear destination"],
  [/\b(?:innovation|idea|creative|ai\b|artificial intelligence|technology|digital)/i, "a glowing lightbulb of connected nodes, innovation and new ideas"],
  [/\b(?:cost|budget|saving|efficien|finance)/i, "neatly stacked coins and a balanced scale, careful resource planning"],
  [/\b(?:customer|user|patient|client)/i, "a person being helped with care and attention, human-centred service"],
  [/\b(?:challenge|problem|barrier|obstacle|limitation)/i, "a climber facing a steep rock face, a challenge to overcome"],
  [/\b(?:learn|education|teach|student|lesson|knowledge)/i, "an open book with light and simple shapes rising from its pages"],
  [/\b(?:environment|climate|sustainab|green|energy|renewable)/i, "wind turbines and solar panels in a green landscape under a clear sky"],
  [/\b(?:health|medical|hospital|care\b|clinic)/i, "a bright modern hospital setting with caring staff"],
  [/\b(?:summary|takeaway|conclusion|recap)/i, "a calm summit view after a journey, sense of completion"],
  [/\b(?:question|discussion|q&a)/i, "an open conversation between people, speech and listening, friendly atmosphere"],
  // Last (a fallback), so IT words are never drawn literally ("cloud" -> sky) yet specific metaphors still win.
  [/\b(?:cloud|migrat|infrastructure|platform|software|servers?\b|it systems?|saas|devops|api\b|microservices?)/i, "a modern data centre with rows of softly glowing servers and light trails of network connections"],
];

const STOP = new Set("a an the and or but of for to in on at by with from into over under about as is are was were be this that these those it its our your their we you they how why what when where which who will can should more most key main slide our next new".split(" "));

function keyNouns(text: string, max = 5): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/\s+/)) {
    if (raw.length < 3 || STOP.has(raw) || /^\d+$/.test(raw) || out.includes(raw)) continue;
    out.push(raw);
    if (out.length >= max) break;
  }
  return out;
}

/** Plain colour words for a hex value (generators understand "navy blue" far better than "#1f3a5f"). */
export function colourName(hex: string): string {
  const value = hex.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(value)) return "neutral";
  const r = parseInt(value.slice(0, 2), 16) / 255;
  const g = parseInt(value.slice(2, 4), 16) / 255;
  const b = parseInt(value.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  const sat = max === min ? 0 : light > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
  if (sat < 0.12) return light > 0.88 ? "off-white" : light < 0.18 ? "charcoal" : light > 0.6 ? "light grey" : "slate grey";
  let hue = 0;
  if (max === r) hue = ((g - b) / (max - min) + (g < b ? 6 : 0)) * 60;
  else if (max === g) hue = ((b - r) / (max - min) + 2) * 60;
  else hue = ((r - g) / (max - min) + 4) * 60;
  const names: [number, string][] = [[15, "red"], [40, "orange"], [65, "golden yellow"], [150, "green"], [190, "teal"], [250, "blue"], [290, "purple"], [335, "magenta"], [360, "red"]];
  const base = names.find(([limit]) => hue <= limit)?.[1] ?? "red";
  const shade = light < 0.3 ? "deep " : light > 0.72 ? "pale " : "";
  return base === "blue" && light < 0.35 ? "navy blue" : `${shade}${base}`;
}

export function paletteWords(theme: Pick<ThemeTokens, "colors">): string {
  const colours = [theme.colors.primary, theme.colors.accent, theme.colors.bg].map(colourName);
  const unique = colours.filter((value, index) => colours.indexOf(value) === index);
  return `colour palette of ${unique.join(", ")}`;
}

/** Stable seed family per deck; variation n shifts it by a large prime so variants differ clearly. */
export function seedFor(projectId: string, slideId: string, variation = 0): number {
  const base = parseInt(hashString(`${projectId}:${slideId}`).slice(0, 6), 36) % 900_000;
  return 1000 + ((base + variation * 7919) % 2_000_000_000);
}

export function writeImagePrompt(input: {
  projectId: string;
  slideId: string;
  slide: { title: string; layout: string; content: SlideContent };
  deck: { topic: string; title: string };
  theme: Pick<ThemeTokens, "colors">;
  style: ImageStyleId;
  purpose: ImagePurpose;
  variation?: number;
  /** A user-edited subject replaces the derived one (the style, palette and no-text rules still apply). */
  subjectOverride?: string | null;
}): ImagePrompt {
  const style = getImageStyle(input.style);
  const { slide, deck } = input;
  const slideText = [slide.title, slide.content.subtitle ?? "", slide.content.body ?? "", ...(slide.content.bullets ?? []).slice(0, 3)].join(" ");
  const metaphor = METAPHORS.find(([pattern]) => pattern.test(slide.title))?.[1] ?? METAPHORS.find(([pattern]) => pattern.test(slideText))?.[1];
  const deckNouns = keyNouns(deck.topic, 4);
  const slideNouns = keyNouns(slide.title, 4).filter((noun) => !deckNouns.includes(noun));

  let subject: string;
  if (input.subjectOverride?.trim()) {
    subject = input.subjectOverride.trim().slice(0, 300);
  } else if (input.purpose === "background") {
    subject = `subtle atmospheric scene inspired by ${deckNouns.join(" ") || "the topic"}`;
  } else if (slide.layout === "title" || !slideNouns.length) {
    // Cover or a slide whose title only repeats the topic: picture the topic itself, through its metaphor when there is
    // one (bare topic nouns are taken literally: "cloud migration" became a picture of sky and clouds).
    const topic = deckNouns.join(" ");
    subject = metaphor ? (topic ? `${metaphor}, in the context of ${topic}` : metaphor) : topic || "the subject of the presentation";
  } else {
    // Concrete slide subject in the context of the deck; abstract titles get a visual metaphor.
    subject = metaphor ? `${metaphor}, in the context of ${deckNouns.join(" ")}` : `${slideNouns.join(" ")} in the context of ${deckNouns.join(" ")}`;
  }

  const composition =
    input.purpose === "background"
      ? "wide composition with large calm empty areas, soft focus, low contrast, nothing in the centre, suitable as a slide background"
      : "single clear focal subject, uncluttered background, balanced composition with breathing room";
  const prompt = [style.prefix, subject, composition, paletteWords(input.theme), style.suffix, NO_TEXT].filter(Boolean).join(", ");
  const negativePrompt = [BASE_NEGATIVE, style.negative].filter(Boolean).join(", ");
  const variation = input.variation ?? 0;
  return {
    prompt: prompt.slice(0, 900),
    negativePrompt,
    subject,
    seed: seedFor(input.projectId, `${input.slideId}:${input.purpose}`, variation),
    width: input.purpose === "background" ? 1280 : 1024,
    height: input.purpose === "background" ? 720 : 768,
    style: style.id,
    purpose: input.purpose,
  };
}
