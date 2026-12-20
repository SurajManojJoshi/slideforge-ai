/**
 * Custom template specification (v1).
 *
 * A custom template is DATA that the existing theme pipeline already understands: it compiles to a regular `ThemeTokens`
 * (`specToTheme`), which the existing canvas and PPTX renderers consume exactly like a built-in. There is no second template
 * engine. Per-layout "variants" are limited to options the existing renderers already honour (accent usage, decoration,
 * eyebrow chrome, margin, density, cover/table/chart style) and are resolved into derived tokens per layout (`applyLayoutVariant`);
 * they add no geometry.
 *
 * Everything is validated: hex colours, font names (strict pattern + allow-list warning), numeric ranges, total size.
 * Nothing in a spec is ever executed or rendered as HTML.
 */
import { z } from "zod";
import { COVER_STYLES, DECORATIONS, LAYOUT_IDS, type LayoutId, type TemplateSignature, type ThemeTokens } from "@/lib/types";
import { contrastRatio, relativeLuminance } from "@/lib/themes";

export const TEMPLATE_SPEC_VERSION = 1 as const;
/** Hard cap on the serialised spec. A realistic spec is ~2 KB. */
export const MAX_SPEC_BYTES = 16 * 1024;

/** Families PowerPoint installs on both Windows and macOS (or substitutes predictably). Anything else is allowed but warned. */
export const SAFE_FONTS = [
  "Arial", "Calibri", "Cambria", "Candara", "Century Gothic", "Consolas", "Constantia", "Corbel", "Courier New", "Garamond", "Georgia",
  "Gill Sans MT", "Helvetica", "Helvetica Neue", "Palatino Linotype", "Rockwell", "Segoe UI", "Tahoma", "Times New Roman", "Trebuchet MS", "Verdana",
] as const;
const SERIF_HINT = /(georgia|garamond|palatino|times|cambria|constantia|rockwell|book|serif|iowan|baskerville|didot|bodoni|caslon)/i;
const MONO_HINT = /(consolas|courier|mono|menlo|code)/i;

const hexSchema = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Use a hex colour such as #1a2b3c.")
  .transform((value) => {
    const lower = value.toLowerCase();
    return lower.length === 4 ? `#${lower[1]}${lower[1]}${lower[2]}${lower[2]}${lower[3]}${lower[3]}` : lower;
  });

const fontSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9 \-]{1,39}$/, "Font names may contain letters, digits, spaces and hyphens only.");

const int = (min: number, max: number) => z.number().int().min(min).max(max);

const signatureSchema = z.object({
  coverStyle: z.enum(COVER_STYLES),
  accentUsage: z.enum(["rule", "sidebar", "block", "none"]),
  chartStyle: z.enum(["flat", "outline", "gradient"]),
  tableStyle: z.enum(["zebra", "lines", "block"]),
  headingWeight: z.union([z.literal(600), z.literal(700), z.literal(800)]),
  motif: z.string().regex(/^[A-Za-z][A-Za-z \-]{0,39}$/, "Motif: letters, spaces and hyphens only.").default("custom"),
});

const chromeSchema = z.object({
  footer: z.boolean(),
  pageNumbers: z.boolean(),
  eyebrowRule: z.boolean(),
  decoration: z.enum(DECORATIONS),
  uppercaseEyebrow: z.boolean(),
});

/** The fixed, validated set of per-layout options. Each maps onto a token the renderers already read. */
export const layoutVariantSchema = z
  .object({
    density: z.enum(["compact", "regular", "airy"]).optional(),
    margin: z.enum(["narrow", "standard", "wide"]).optional(),
    accentUsage: z.enum(["rule", "sidebar", "block", "none"]).optional(),
    decoration: z.enum(DECORATIONS).optional(),
    eyebrowRule: z.boolean().optional(),
    uppercaseEyebrow: z.boolean().optional(),
    /** Honoured by the cover (`title`) layout only. */
    coverStyle: z.enum(COVER_STYLES).optional(),
    /** Honoured by the `table` layout only. */
    tableStyle: z.enum(["zebra", "lines", "block"]).optional(),
    /** Honoured by the `chart` layout only. */
    chartStyle: z.enum(["flat", "outline", "gradient"]).optional(),
  })
  .strict();

export type LayoutVariant = z.infer<typeof layoutVariantSchema>;
export type LayoutVariants = Partial<Record<LayoutId, LayoutVariant>>;

export const templateSpecSchema = z
  .object({
    version: z.literal(TEMPLATE_SPEC_VERSION),
    tokens: z.object({
      colors: z.object({
        primary: hexSchema,
        secondary: hexSchema,
        accent: hexSchema,
        neutral: hexSchema,
        background: hexSchema,
        ink: hexSchema,
        muted: hexSchema,
        surface: hexSchema,
      }),
      fonts: z.object({ heading: fontSchema, body: fontSchema, mono: fontSchema.default("Consolas") }),
      typeScale: z.object({
        display: int(28, 96),
        title: int(20, 60),
        h1: int(16, 48),
        h2: int(12, 36),
        body: int(11, 24),
        small: int(9, 18),
        caption: int(8, 14),
      }),
      spacing: z.object({ margin: int(24, 96), gutter: int(8, 48), radius: int(0, 32) }),
    }),
    signature: signatureSchema,
    chrome: chromeSchema,
    layoutVariants: z.partialRecord(z.enum(LAYOUT_IDS), layoutVariantSchema).default({}),
    /** Reserved. Template-level assets are referenced by id only; per-project assets cannot yet be shared, so this is validated but not rendered. */
    assets: z.object({ logoAssetId: z.string().uuid().nullable().default(null) }).default({ logoAssetId: null }),
    export: z.object({ safeFonts: z.boolean().default(false) }).default({ safeFonts: false }),
  })
  .superRefine((spec, ctx) => {
    const t = spec.tokens.typeScale;
    const order = [t.display, t.title, t.h1, t.h2, t.body, t.small, t.caption];
    if (order.some((value, index) => index > 0 && value > order[index - 1])) {
      ctx.addIssue({ code: "custom", message: "Type sizes must not increase from display down to caption.", path: ["tokens", "typeScale"] });
    }
    if (JSON.stringify(spec).length > MAX_SPEC_BYTES) ctx.addIssue({ code: "custom", message: `The template is larger than ${MAX_SPEC_BYTES / 1024} KB.`, path: [] });
  });

export type TemplateSpecV1 = z.output<typeof templateSpecSchema>;

export type SpecValidation = { ok: true; spec: TemplateSpecV1 } | { ok: false; message: string; issues: { path: string; message: string }[] };

export function validateSpec(input: unknown): SpecValidation {
  // Reject oversized input BEFORE zod walks it.
  let size = 0;
  try {
    size = JSON.stringify(input)?.length ?? 0;
  } catch {
    return { ok: false, message: "The template could not be read.", issues: [] };
  }
  if (size > MAX_SPEC_BYTES * 2) return { ok: false, message: `The template is larger than ${MAX_SPEC_BYTES / 1024} KB.`, issues: [] };
  const parsed = templateSpecSchema.safeParse(input);
  if (parsed.success) return { ok: true, spec: parsed.data };
  return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid template.", issues: parsed.error.issues.slice(0, 12).map((issue) => ({ path: issue.path.join("."), message: issue.message })) };
}

/**
 * Key-order-independent serialisation. Postgres `jsonb` does not preserve key order, so comparing `JSON.stringify` of a spec read
 * back from the database with one built in memory gives false "changed" results (it would create a spurious version).
 */
export function canonicalJson(value: unknown): string {
  const walk = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(walk);
    if (input && typeof input === "object") return Object.fromEntries(Object.keys(input as object).sort().map((key) => [key, walk((input as Record<string, unknown>)[key])]));
    return input;
  };
  return JSON.stringify(walk(value));
}

/** Versioned migration entry point (only v1 exists today). */
export function migrateSpec(raw: unknown, version = 1): SpecValidation {
  if (version !== TEMPLATE_SPEC_VERSION) return { ok: false, message: `Unsupported template spec version ${version}.`, issues: [] };
  return validateSpec(raw);
}

/* ── Text hygiene for names/descriptions/tags (stored as plain text; React escapes on render) ── */

export function cleanText(value: unknown, max: number): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export const templateMetaSchema = z.object({
  name: z.string().transform((v) => cleanText(v, 80)).pipe(z.string().min(2, "Give the template a name (at least 2 characters).")),
  description: z.string().default("").transform((v) => cleanText(v, 280)),
  category: z.string().default("custom").transform((v) => cleanText(v, 40) || "custom"),
  tags: z.array(z.string().transform((v) => cleanText(v, 24)).pipe(z.string().min(1))).max(12).default([]),
});

/* ── Colour helpers ─────────────────────────────────────────────────────────────── */

const toRgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
export function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = toRgb(a);
  const [br, bg, bb] = toRgb(b);
  return toHex([ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t]);
}
const bestOn = (bg: string) => (contrastRatio("#ffffff", bg) >= contrastRatio("#0b0f14", bg) ? "#ffffff" : "#0b0f14");

/* ── Contrast gate ──────────────────────────────────────────────────────────────── */

export type ContrastIssue = { id: string; severity: "block" | "warn"; message: string; ratio: number; required: number };

/** Block below WCAG AA (4.5:1) for body text; warn for muted text (4.5:1) and for accent/graphics below 3:1. */
export function checkSpecContrast(spec: TemplateSpecV1): ContrastIssue[] {
  const c = spec.tokens.colors;
  const issues: ContrastIssue[] = [];
  const add = (id: string, severity: ContrastIssue["severity"], label: string, fg: string, bg: string, required: number) => {
    const ratio = Math.round(contrastRatio(fg, bg) * 100) / 100;
    if (ratio < required) issues.push({ id, severity, message: `${label} contrast is ${ratio}:1; ${required}:1 is required.`, ratio, required });
  };
  add("ink-background", "block", "Body text on the background", c.ink, c.background, 4.5);
  add("ink-surface", "block", "Body text on cards (surface)", c.ink, c.surface, 4.5);
  add("muted-background", "warn", "Secondary text on the background", c.muted, c.background, 4.5);
  add("accent-background", "warn", "Accent on the background", c.accent, c.background, 3);
  add("primary-background", "warn", "Primary on the background", c.primary, c.background, 3);
  return issues;
}

function nudge(color: string, toward: string, bgs: string[], required: number): string {
  let current = color;
  for (let step = 0; step < 40; step += 1) {
    if (bgs.every((bg) => contrastRatio(current, bg) >= required)) return current;
    current = mix(current, toward, 0.06);
  }
  return bgs.every((bg) => contrastRatio(toward, bg) >= required) ? toward : current;
}

/**
 * Deterministic repair: moves failing colours (ink, muted, accent, primary) toward black or white — whichever can reach the
 * ratio — in small steps. No randomness, no model. Returns the repaired spec and a note per change.
 */
export function repairSpecContrast(spec: TemplateSpecV1): { spec: TemplateSpecV1; changes: string[] } {
  const c = { ...spec.tokens.colors };
  const changes: string[] = [];
  const darkBg = relativeLuminance(c.background) < 0.4;
  const target = (bgs: string[]) => {
    const dark = "#000000";
    const light = "#ffffff";
    const reach = (t: string) => Math.min(...bgs.map((bg) => contrastRatio(t, bg)));
    return reach(dark) >= reach(light) ? dark : light;
  };
  const fix = (key: "ink" | "muted" | "accent" | "primary", bgs: string[], required: number) => {
    if (bgs.every((bg) => contrastRatio(c[key], bg) >= required)) return;
    const before = c[key];
    c[key] = nudge(c[key], key === "ink" ? target(bgs) : darkBg ? "#ffffff" : "#000000", bgs, required);
    if (bgs.every((bg) => contrastRatio(c[key], bg) < required)) c[key] = target(bgs);
    changes.push(`${key} ${before} → ${c[key]} (contrast ≥ ${required}:1)`);
  };
  fix("ink", [c.background, c.surface], 4.6);
  fix("muted", [c.background], 4.6);
  fix("accent", [c.background], 3.1);
  fix("primary", [c.background], 3.1);
  return { spec: { ...spec, tokens: { ...spec.tokens, colors: c } }, changes };
}

/* ── Fonts ──────────────────────────────────────────────────────────────────────── */

export const isSafeFont = (family: string) => (SAFE_FONTS as readonly string[]).some((font) => font.toLowerCase() === family.toLowerCase());

export function fontWarnings(spec: TemplateSpecV1): string[] {
  const out: string[] = [];
  for (const [role, family] of Object.entries(spec.tokens.fonts)) {
    if (!isSafeFont(family)) out.push(`${role} font “${family}” is not a universally installed PowerPoint font; viewers without it will see a substitute.`);
  }
  return out;
}

function fontStack(family: string, role: "heading" | "body" | "mono"): string {
  const generic = role === "mono" || MONO_HINT.test(family) ? 'Menlo, "Courier New", monospace' : SERIF_HINT.test(family) ? 'Georgia, "Times New Roman", serif' : '"Helvetica Neue", Arial, sans-serif';
  return `"${family}", ${generic}`;
}

/** Nearest installed family for PowerPoint when `export.safeFonts` is on. */
export function nearestSafeFont(family: string): string {
  if (isSafeFont(family)) return family;
  if (MONO_HINT.test(family)) return "Consolas";
  return SERIF_HINT.test(family) ? "Georgia" : "Arial";
}

/* ── Spec ⇄ ThemeTokens ─────────────────────────────────────────────────────────── */

export type TemplateIdentity = { id: string; name: string; mood?: string };

export function specToTheme(spec: TemplateSpecV1, identity: TemplateIdentity): ThemeTokens {
  const c = spec.tokens.colors;
  const darkMode = relativeLuminance(c.background) < 0.4;
  const t = spec.tokens;
  return {
    id: identity.id,
    name: identity.name,
    mood: identity.mood || "Custom template",
    mode: darkMode ? "dark" : "light",
    colors: {
      bg: c.background,
      surface: c.surface,
      surfaceAlt: mix(c.surface, c.ink, 0.07),
      ink: c.ink,
      muted: c.muted,
      primary: c.primary,
      secondary: c.secondary,
      accent: c.accent,
      line: c.neutral,
      onPrimary: bestOn(c.primary),
      positive: darkMode ? "#3ecf8e" : "#1f8a5b",
      negative: darkMode ? "#ff6b6b" : "#c0392b",
      palette: [c.primary, c.accent, c.secondary, mix(c.primary, c.accent, 0.5), mix(c.secondary, c.ink, 0.35), c.neutral],
    },
    fonts: { heading: fontStack(t.fonts.heading, "heading"), body: fontStack(t.fonts.body, "body"), mono: fontStack(t.fonts.mono, "mono") },
    type: { ...t.typeScale },
    spacing: { ...t.spacing },
    signature: { ...(spec.signature as TemplateSignature) },
    chrome: { ...spec.chrome },
    layoutVariants: Object.keys(spec.layoutVariants).length ? spec.layoutVariants : undefined,
    export: spec.export.safeFonts ? { safeFonts: true } : undefined,
  };
}

const firstFamily = (stack: string) => stack.split(",")[0].replace(/["']/g, "").trim();

/** Built-in (or brand-kit) theme → spec, used by "create from a built-in" and "create from a brand kit". */
export function themeToSpec(theme: ThemeTokens): TemplateSpecV1 {
  const sanitizeFamily = (stack: string, fallback: string) => {
    const family = firstFamily(stack);
    return /^[A-Za-z][A-Za-z0-9 \-]{1,39}$/.test(family) ? family : fallback;
  };
  const sig = theme.signature ?? { coverStyle: "stacked", accentUsage: "rule", chartStyle: "flat", tableStyle: "zebra", headingWeight: 700, motif: "custom" };
  const result = validateSpec({
    version: 1,
    tokens: {
      colors: { primary: theme.colors.primary, secondary: theme.colors.secondary, accent: theme.colors.accent, neutral: theme.colors.line, background: theme.colors.bg, ink: theme.colors.ink, muted: theme.colors.muted, surface: theme.colors.surface },
      fonts: { heading: sanitizeFamily(theme.fonts.heading, "Arial"), body: sanitizeFamily(theme.fonts.body, "Arial"), mono: sanitizeFamily(theme.fonts.mono, "Consolas") },
      typeScale: clampScale(theme.type),
      spacing: { margin: clampInt(theme.spacing.margin, 24, 96), gutter: clampInt(theme.spacing.gutter, 8, 48), radius: clampInt(theme.spacing.radius, 0, 32) },
    },
    signature: { ...sig, motif: String(sig.motif ?? "custom").replace(/[^A-Za-z \-]/g, "").slice(0, 40) || "custom" },
    chrome: theme.chrome,
    layoutVariants: {},
  });
  if (!result.ok) throw new Error(`Could not convert theme “${theme.name}” to a template: ${result.message}`);
  return result.spec;
}

const clampInt = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));
function clampScale(type: ThemeTokens["type"]) {
  return {
    display: clampInt(type.display, 28, 96), title: clampInt(type.title, 20, 60), h1: clampInt(type.h1, 16, 48), h2: clampInt(type.h2, 12, 36),
    body: clampInt(type.body, 11, 24), small: clampInt(type.small, 9, 18), caption: clampInt(type.caption, 8, 14),
  };
}

/** A sensible starting point for "create from blank". */
export function blankSpec(): TemplateSpecV1 {
  const result = validateSpec({
    version: 1,
    tokens: {
      colors: { primary: "#1f4e79", secondary: "#5b7c99", accent: "#b45309", neutral: "#d5dbe1", background: "#ffffff", ink: "#16202a", muted: "#5a6672", surface: "#f4f6f8" },
      fonts: { heading: "Calibri", body: "Calibri", mono: "Consolas" },
      typeScale: { display: 54, title: 34, h1: 28, h2: 19, body: 15, small: 12, caption: 10 },
      spacing: { margin: 56, gutter: 24, radius: 6 },
    },
    signature: { coverStyle: "stacked", accentUsage: "rule", chartStyle: "flat", tableStyle: "zebra", headingWeight: 700, motif: "custom" },
    chrome: { footer: true, pageNumbers: true, eyebrowRule: true, decoration: "none", uppercaseEyebrow: true },
    layoutVariants: {},
  });
  if (!result.ok) throw new Error(result.message);
  return result.spec;
}

/* ── Per-layout variants → derived tokens ───────────────────────────────────────── */

const DENSITY: Record<NonNullable<LayoutVariant["density"]>, { type: number; gutter: number; margin: number }> = {
  compact: { type: 0.92, gutter: 0.8, margin: 0 },
  regular: { type: 1, gutter: 1, margin: 0 },
  airy: { type: 0.97, gutter: 1.3, margin: 8 },
};
const MARGIN_DELTA = { narrow: -16, standard: 0, wide: 16 } as const;

/**
 * Which variant keys a layout actually honours; the others are reported as "ignored" in apply previews.
 * `chartStyle` is accepted for compatibility with the built-in signature but NEITHER renderer reads it today, so it is always ignored.
 */
export function ignoredVariantKeys(layout: LayoutId, variant: LayoutVariant): string[] {
  const ignored: string[] = [];
  if (variant.coverStyle && layout !== "title") ignored.push("coverStyle");
  if (variant.tableStyle && layout !== "table") ignored.push("tableStyle");
  if (variant.chartStyle) ignored.push("chartStyle");
  return ignored;
}

export type ExportNote = { topic: string; message: string; level: "info" | "warn" };

/**
 * What a person should know before relying on a design in PowerPoint. Derived from how the renderers actually behave
 * (verified in source), not from what the schema allows.
 */
export function exportNotes(spec: TemplateSpecV1): ExportNote[] {
  const notes: ExportNote[] = [];
  const { fonts } = spec.tokens;
  const unsafe = Object.entries(fonts).filter(([role, family]) => role !== "mono" && !isSafeFont(family));
  if (unsafe.length) {
    notes.push({
      topic: "Fonts",
      level: "warn",
      message: spec.export.safeFonts
        ? `${unsafe.map(([, family]) => family).join(", ")} may not be installed on the viewer's computer; the exported file uses the nearest safe font instead.`
        : `${unsafe.map(([, family]) => family).join(", ")} may not be installed on the viewer's computer. PowerPoint will substitute a font and line breaks can shift. Turn on “Use safe fonts in PowerPoint” to avoid this.`,
    });
  }
  notes.push({ topic: "Fonts", level: "info", message: "Only the first font family is written to PowerPoint; the fallback list is a browser feature." });
  if (spec.signature.headingWeight !== 700) notes.push({ topic: "Heading weight", level: "info", message: "Weights 600 and 800 show in the studio. PowerPoint headings are always regular or bold." });
  if (spec.signature.chartStyle !== "flat" || Object.values(spec.layoutVariants).some((v) => v?.chartStyle)) notes.push({ topic: "Chart style", level: "warn", message: "Chart style (outline/gradient) is not rendered by the studio or by PowerPoint yet; charts stay flat." });
  if (spec.chrome.decoration !== "none") notes.push({ topic: "Decoration", level: "info", message: "Background decoration is drawn from shapes in PowerPoint and may look slightly different from the studio." });
  if (spec.tokens.spacing.radius > 0) notes.push({ topic: "Corner radius", level: "info", message: "Rounded corners export as PowerPoint rounded rectangles; very large radii are clamped by PowerPoint." });
  notes.push({ topic: "Layout variants", level: "info", message: "Per-layout options change colours, type size, margins and chrome only. Slide geometry is not editable in a template." });
  return notes;
}

const variantCache = new WeakMap<ThemeTokens, Map<string, ThemeTokens>>();

// Built-in themes painted every slide the same colour (benchmark gap, 2026-12-11). Statement slides now take a wash of the
// accent and diagram slides a wash of the secondary, so a deck has a rhythm. Custom templates keep the background they chose.
const TONED: Record<string, "accent" | "secondary"> = {
  section: "accent", quote: "accent", qa: "accent", conclusion: "accent", statement: "accent", "big-number": "accent",
  process: "secondary", timeline: "secondary", cards: "secondary", kpi: "secondary", diagram: "secondary", "icon-grid": "secondary",
  cycle: "secondary", hub: "secondary", mindmap: "secondary", staircase: "secondary", funnel: "secondary", pyramid: "secondary",
  "timeline-vertical": "secondary", venn: "secondary",
};

/** Background for one layout of a built-in theme; the plain background when the wash would cost muted text its contrast. */
export function toneBg(theme: ThemeTokens, layout: string): string {
  const { colors } = theme;
  const tone = theme.id.startsWith("custom:") ? undefined : TONED[layout];
  if (!tone) return colors.bg;
  // Most built-ins set secondary = accent: diagram slides then take the primary, so the two kinds still differ.
  const wash = tone === "secondary" && colors.secondary.toLowerCase() === colors.accent.toLowerCase() ? colors.primary : colors[tone];
  const floor = Math.min(4.5, contrastRatio(colors.muted, colors.bg));
  for (const strength of theme.mode === "dark" ? [0.1, 0.05] : [0.06, 0.03]) {
    const bg = mix(colors.bg, wash, strength);
    if (contrastRatio(colors.muted, bg) >= floor) return bg;
  }
  return colors.bg;
}

/**
 * Theme as it should be rendered for one layout: the template's per-layout variant plus the layout's background tone.
 * Unchanged layouts get the SAME object back. Used at the single entry point of each renderer (canvas root, PPTX per slide).
 */
export function applyLayoutVariant(theme: ThemeTokens, layout: string): ThemeTokens {
  const variant = theme.layoutVariants?.[layout as LayoutId];
  const bg = toneBg(theme, layout);
  const plain = !variant || Object.keys(variant).length === 0;
  if (plain && bg === theme.colors.bg) return theme;
  let cache = variantCache.get(theme);
  if (!cache) variantCache.set(theme, (cache = new Map()));
  const hit = cache.get(layout);
  if (hit) return hit;
  if (plain) {
    const toned: ThemeTokens = { ...theme, colors: { ...theme.colors, bg }, layoutVariants: undefined };
    cache.set(layout, toned);
    return toned;
  }

  const density = DENSITY[variant.density ?? "regular"];
  const scale = (value: number, min: number) => Math.max(min, Math.round(value * density.type));
  const margin = clampInt(theme.spacing.margin + MARGIN_DELTA[variant.margin ?? "standard"] + density.margin, 24, 96);
  const next: ThemeTokens = {
    ...theme,
    colors: { ...theme.colors, bg },
    type: {
      display: scale(theme.type.display, 28), title: scale(theme.type.title, 20), h1: scale(theme.type.h1, 16), h2: scale(theme.type.h2, 12),
      body: scale(theme.type.body, 11), small: scale(theme.type.small, 9), caption: scale(theme.type.caption, 8),
    },
    spacing: { ...theme.spacing, margin, gutter: clampInt(theme.spacing.gutter * density.gutter, 8, 48) },
    chrome: {
      ...theme.chrome,
      ...(variant.decoration !== undefined ? { decoration: variant.decoration } : {}),
      ...(variant.eyebrowRule !== undefined ? { eyebrowRule: variant.eyebrowRule } : {}),
      ...(variant.uppercaseEyebrow !== undefined ? { uppercaseEyebrow: variant.uppercaseEyebrow } : {}),
    },
    signature: theme.signature
      ? {
          ...theme.signature,
          ...(variant.accentUsage ? { accentUsage: variant.accentUsage } : {}),
          ...(variant.coverStyle && layout === "title" ? { coverStyle: variant.coverStyle } : {}),
          ...(variant.tableStyle && layout === "table" ? { tableStyle: variant.tableStyle } : {}),
          ...(variant.chartStyle && layout === "chart" ? { chartStyle: variant.chartStyle } : {}),
        }
      : theme.signature,
    layoutVariants: undefined, // resolved; never apply twice
  };
  cache.set(layout, next);
  return next;
}

/** Theme for PowerPoint output: swaps non-installed fonts for the nearest safe family when the template asks for it. */
export function applyExportSettings(theme: ThemeTokens): ThemeTokens {
  if (!theme.export?.safeFonts) return theme;
  const swap = (stack: string, role: "heading" | "body" | "mono") => {
    const family = firstFamily(stack);
    const safe = nearestSafeFont(family);
    return safe === family ? stack : fontStack(safe, role);
  };
  return { ...theme, fonts: { heading: swap(theme.fonts.heading, "heading"), body: swap(theme.fonts.body, "body"), mono: swap(theme.fonts.mono, "mono") } };
}
