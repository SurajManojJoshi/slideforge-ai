import type { ContentDepth, GenerationSettings } from "@/lib/types";
import { resolveLanguage } from "@/lib/i18n/languages";

/**
 * Stage 1 of the content engine: understand the request before writing anything.
 * Deterministic and inspectable — the model is never asked to guess the brief, and "Auto"
 * settings are resolved here with explicit reasons the UI can show.
 */

export type IntentAnalysis = {
  topic: string;
  subject: string;
  purpose: string;
  audience: string;
  audienceType: "executive" | "students" | "technical" | "academic" | "general" | "investors";
  depth: ContentDepth;
  tone: string;
  language: string;
  slideCount: number;
  format: string;
  includeExamples: boolean;
  includeReferences: boolean;
  autoDecisions: string[];
  missingInfo: string[];
  clarification: string | null;
};

const AUDIENCE_RULES: { pattern: RegExp; type: IntentAnalysis["audienceType"]; depth: ContentDepth; tone: string }[] = [
  { pattern: /(board|executive|cfo|ceo|director|committee|leadership)/i, type: "executive", depth: "intermediate", tone: "executive" },
  { pattern: /(student|class|lecture|course|undergrad|school)/i, type: "students", depth: "basic", tone: "educational" },
  { pattern: /(engineer|developer|technical|architect|sre|data scientist|ml)/i, type: "technical", depth: "expert", tone: "technical" },
  { pattern: /(academic|reviewer|peer|research|professor|thesis)/i, type: "academic", depth: "expert", tone: "academic" },
  { pattern: /(investor|vc|angel|fund|venture)/i, type: "investors", depth: "intermediate", tone: "persuasive" },
];

const DEPTH_HINTS: { pattern: RegExp; depth: ContentDepth }[] = [
  { pattern: /(beginner|basic|simple|intro|introduction|overview|101|school)/i, depth: "basic" },
  { pattern: /(intermediate|working knowledge|practitioner)/i, depth: "intermediate" },
  { pattern: /(expert|advanced|deep dive|technical deep|detailed|comprehensive|research)/i, depth: "expert" },
];

export function analyzeIntent(input: {
  topic: string;
  audience?: string;
  purpose?: string;
  tone?: string;
  slideTarget?: number;
  settings?: Partial<GenerationSettings> | null;
  documentCount?: number;
}): IntentAnalysis {
  const settings = input.settings ?? {};
  const autoDecisions: string[] = [];
  const topic = input.topic.trim().replace(/\s+/g, " ");
  const audience = (input.audience ?? settings.audienceType ?? "Cross-functional leadership team").trim();

  const audienceRule = AUDIENCE_RULES.find((rule) => rule.pattern.test(audience));
  let audienceType: IntentAnalysis["audienceType"] = audienceRule?.type ?? "general";
  if (!audienceRule) autoDecisions.push(`Audience “${audience}” has no specialist signal, so the deck uses a general professional register.`);

  let depth: ContentDepth = settings.depth ?? audienceRule?.depth ?? "intermediate";
  if (!settings.depth) {
    const hint = DEPTH_HINTS.find((rule) => rule.pattern.test(topic));
    if (hint) depth = hint.depth;
    autoDecisions.push(`Depth set to ${depth} from the audience and topic wording.`);
  }

  let slideCount = input.slideTarget ?? 10;
  if (!input.slideTarget) {
    const match = topic.match(/(\d{1,2})\s*(?:-|\s)?\s*(?:slide|page)/i);
    slideCount = match ? Number(match[1]) : 10;
    autoDecisions.push(`Length set to ${slideCount} slides${match ? " from the request" : " as a sensible default"}.`);
  }
  slideCount = Math.max(3, Math.min(24, slideCount));

  const purpose = (input.purpose ?? settings.purpose ?? (audienceType === "students" ? "Teach the topic clearly" : audienceType === "investors" ? "Secure investment" : "Inform and align a decision")).trim();
  const tone = (input.tone ?? settings.tone ?? audienceRule?.tone ?? "professional").trim();
  const language = (settings.language ?? "English").trim() || "English";
  const format = (settings.format ?? "16:9 presentation").trim();
  const includeReferences = settings.includeReferences ?? (input.documentCount ?? 0) > 0;
  const includeExamples = settings.includeExamples ?? true;
  if (settings.includeReferences === undefined) {
    autoDecisions.push(includeReferences ? "References enabled because sources are attached." : "References disabled because no sources are attached — nothing will be cited.");
  }

  const missingInfo: string[] = [];
  if (topic.length < 12) missingInfo.push("The topic is very short; add a sentence about what the deck must achieve.");
  if (!audienceRule && !settings.audienceType) missingInfo.push("Audience is generic; naming the room (board, students, engineers) sharpens the copy.");

  const clarification = missingInfo.length >= 2 ? "Add a little more detail about the audience or the decision this deck supports." : null;

  return {
    topic,
    subject: topic.replace(/^[^a-z0-9]+/i, "").replace(/[.?!]+$/, ""),
    purpose,
    audience,
    audienceType,
    depth,
    tone,
    language,
    slideCount,
    format,
    includeExamples,
    includeReferences,
    autoDecisions,
    missingInfo,
    clarification,
  };
}

/** Applies the resolved settings to the generated structure: honesty first, then depth. */
export function applyContentSettings<T extends { layout: string; title: string; eyebrow?: string | null; purpose?: string | null; content: Record<string, unknown>; sources?: unknown[] }>(
  slides: T[],
  intent: IntentAnalysis,
): { slides: T[]; removed: string[]; adjusted: number; warnings: string[] } {
  const warnings: string[] = [];
  const removed: string[] = [];
  let adjusted = 0;

  let next = slides.filter((slide) => {
    if (slide.layout === "references" && !intent.includeReferences) {
      removed.push("References slide removed (citations disabled)");
      return false;
    }
    if ((slide.layout === "case-study" || slide.layout === "product-showcase") && !intent.includeExamples) {
      removed.push(`${slide.layout} slide removed (examples disabled)`);
      return false;
    }
    return true;
  });

  next = next.map((slide) => {
    const content = { ...slide.content } as Record<string, unknown>;
    const bullets = Array.isArray(content.bullets) ? (content.bullets as string[]) : undefined;

    if (intent.depth === "basic" && bullets && bullets.length > 3) {
      content.bullets = bullets.slice(0, 3);
      adjusted += 1;
    }
    return { ...slide, content };
  });

  if (intent.language.toLowerCase() !== "english") {
    const known = resolveLanguage(intent.language);
    warnings.push(
      known?.labels
        ? `Requested language is ${known.name}. Offline mode localizes the fixed slide titles, dates and all text taken from your sources; the engine's own narrative sentences stay English unless a Gemini key is configured.`
        : `Requested language is ${intent.language}. No offline label pack exists for it, so fixed slide titles stay English; text taken from your sources keeps its own language. Gemini rewrites copy in the requested language when a key is configured.`,
    );
  }
  return { slides: next, removed, adjusted, warnings };
}
