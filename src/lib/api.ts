import { validateImageGeometry } from "@/lib/visuals/image-crop";
import { safeParseDiagram } from "@/lib/visuals/diagram";
import { z } from "zod";
import { LAYOUT_IDS } from "@/lib/types";
import { parseBrief, stripRequest } from "@/lib/generate/understand";

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return Response.json({ error: message, ...extra }, { status });
}

export function handleRouteError(error: unknown) {
  if (error instanceof Error && error.message === "Project not found") {
    return jsonError("Project not found", 404);
  }
  const status = (error as { status?: number }).status ?? 500;
  const message = error instanceof Error ? error.message : "Unexpected server error";
  if (status >= 500) console.error("[slideforge] route error:", message);
  return jsonError(status >= 500 ? "Server error while processing this request. No partial deck was saved." : message, status);
}

export const createProjectSchema = z.object({
  topic: z.string().min(3, "Describe the topic in at least 3 characters.").max(400),
  audience: z.string().min(2).max(160).default("Cross-functional leadership team"),
  purpose: z.string().min(2).max(160).default("Inform and align"),
  tone: z.enum(["professional", "executive", "academic", "technical", "persuasive", "educational"]).default("professional"),
  slideTarget: z.coerce.number().int().min(3).max(24).default(10),
  themeId: z.string().min(2).max(60).default("minimal-light"),
  documentIds: z.array(z.string().uuid()).max(20).default([]),
  settings: z
    .object({
      purpose: z.string().min(2).max(200).optional(),
      audienceType: z.string().min(2).max(160).optional(),
      depth: z.enum(["basic", "intermediate", "expert"]).optional(),
      tone: z.string().min(2).max(40).optional(),
      language: z.string().min(2).max(40).optional(),
      format: z.string().min(2).max(60).optional(),
      includeExamples: z.boolean().optional(),
      includeReferences: z.boolean().optional(),
      aspect: z.literal("16:9").optional(),
      auto: z.boolean().optional(),
      audienceStyle: z.enum(["auto", "student", "teacher", "business", "investor", "technical", "general"]).optional(),
      research: z.boolean().optional(),
      autoSlideCount: z.boolean().optional(),
      rebuild: z.boolean().optional(),
    })
    .optional(),
});

type CreateProjectInput = z.infer<typeof createProjectSchema>;

/**
 * The topic box often holds details too ("…, for hospital managers, focus on costs, 10 slides"). They fill the matching
 * fields, and the stored topic is the subject alone, so the title, the research and every slide speak about the subject.
 */
export function applyBrief(input: CreateProjectInput): CreateProjectInput {
  const brief = parseBrief(input.topic);
  return {
    ...input,
    // The subject without request words ("give me a ppt on …", "… on topic give me"): it becomes the deck title.
    topic: stripRequest(input.topic),
    audience: brief.audience ?? input.audience,
    purpose: brief.purpose ?? input.purpose,
    tone: brief.tone ?? input.tone,
    slideTarget: brief.slides ? Math.max(3, Math.min(24, brief.slides)) : input.slideTarget,
    // projectSettingsFrom copies audience, purpose and tone from the fields above; a typed audience also picks the storyline.
    settings: {
      ...input.settings,
      ...(brief.audience ? { audienceStyle: "auto" as const } : {}),
      ...(brief.slides ? { autoSlideCount: false } : {}),
    },
  };
}

/** Settings stored on a new project, shared by the create and plan routes so both stay identical. */
export function projectSettingsFrom(input: z.infer<typeof createProjectSchema>) {
  return {
    purpose: input.purpose,
    audienceType: input.audience,
    depth: input.settings?.depth ?? ("intermediate" as const),
    tone: input.tone,
    language: input.settings?.language ?? "English",
    format: input.settings?.format ?? "16:9 presentation",
    includeExamples: input.settings?.includeExamples ?? true,
    includeReferences: input.settings?.includeReferences ?? true,
    aspect: "16:9" as const,
    auto: input.settings?.auto ?? true,
    audienceStyle: input.settings?.audienceStyle ?? "auto",
    research: input.settings?.research ?? true,
    autoSlideCount: input.settings?.autoSlideCount ?? false,
    rebuild: input.settings?.rebuild ?? false,
  };
}

/** A slide background may only point at one of the project's own stored assets (never an arbitrary URL). */
const backgroundSchema = z
  .object({
    assetId: z.string().uuid(),
    url: z.string().regex(/^\/api\/projects\/[0-9a-f-]{36}\/assets\/[0-9a-f-]{36}$/).optional(),
    alt: z.string().max(200).optional(),
    credit: z.string().max(200).optional(),
    licence: z.string().max(200).optional(),
    opacity: z.number().finite().min(0.1).max(0.9).optional(),
    focal: z.object({ x: z.number().finite().min(0).max(1), y: z.number().finite().min(0).max(1) }).optional(),
  })
  .strict();

/**
 * Checks untrusted nested slide content: bad crop/focal geometry is rejected rather than stored for the renderers to
 * second-guess, and new-style (v2) diagrams are validated in full (legacy v1 payloads keep their permissive behaviour).
 * Returns a problem description with its path, or null when the content is acceptable.
 */
export function slideContentProblem(content: Record<string, unknown> | undefined): { message: string; path: string[] } | null {
  const imageProblem = validateImageGeometry(content?.image);
  if (imageProblem) return { message: imageProblem, path: ["content", "image"] };
  const background = content?.background;
  if (background !== undefined && background !== null) {
    const parsed = backgroundSchema.safeParse(background);
    if (!parsed.success) return { message: `Invalid background: ${parsed.error.issues[0]?.message ?? "bad value"}`, path: ["content", "background"] };
  }
  const diagram = content?.diagram as { version?: unknown } | undefined;
  if (diagram && diagram.version === 2) {
    const parsed = safeParseDiagram(diagram);
    if (!parsed.success) return { message: parsed.message, path: ["content", "diagram"] };
  }
  return null;
}

export const slidePatchSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  layout: z.enum(LAYOUT_IDS).optional(),
  eyebrow: z.string().max(60).nullable().optional(),
  purpose: z.string().max(200).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
  content: z.record(z.string(), z.unknown()).optional(),
  locked: z.boolean().optional(),
}).superRefine((value, ctx) => {
  const problem = slideContentProblem(value.content);
  if (problem) ctx.addIssue({ code: "custom", message: problem.message, path: problem.path });
});

export const projectPatchSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  themeId: z.string().min(2).max(60).optional(),
  themeOverrides: z
    .object({
      primary: z.string().max(20).optional(),
      accent: z.string().max(20).optional(),
      background: z.string().max(20).optional(),
      ink: z.string().max(20).optional(),
      headingFont: z.string().max(120).optional(),
      bodyFont: z.string().max(120).optional(),
      margin: z.number().min(24).max(96).optional(),
      radius: z.number().min(0).max(28).optional(),
      footer: z.boolean().optional(),
      logoText: z.string().max(80).optional(),
    })
    .optional(),
  audience: z.string().min(2).max(160).optional(),
  purpose: z.string().min(2).max(160).optional(),
  tone: z.string().min(2).max(40).optional(),
});
