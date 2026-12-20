/**
 * Image style presets (client-safe). One style is used for every generated image in a deck, so pictures look like a
 * set rather than a collage. "abstract" is generated offline (no network) and is meant for backgrounds.
 */
export type ImageStyleId = "cinematic" | "corporate" | "illustration" | "isometric" | "watercolor" | "lineart" | "abstract";

export type ImageStyle = {
  id: ImageStyleId;
  label: string;
  description: string;
  icon: string;
  /** Leading style words for the prompt. */
  prefix: string;
  /** Trailing quality/lighting words. */
  suffix: string;
  /** Extra negative-prompt terms for local Stable Diffusion. */
  negative: string;
  /** Generated locally without any image service. */
  offline?: boolean;
};

export const IMAGE_STYLES: ImageStyle[] = [
  {
    id: "cinematic",
    label: "Cinematic photo",
    description: "Dramatic, realistic photography with film-like light",
    icon: "🎬",
    prefix: "cinematic photograph",
    suffix: "dramatic natural lighting, shallow depth of field, 35mm film look, rich colour grading, highly detailed, professional photography",
    negative: "cartoon, illustration, painting, 3d render, oversaturated",
  },
  {
    id: "corporate",
    label: "Clean corporate photo",
    description: "Bright, modern, professional photography",
    icon: "🏢",
    prefix: "professional editorial photograph",
    suffix: "bright soft daylight, clean modern setting, natural colours, sharp focus, high resolution",
    negative: "cartoon, illustration, painting, dark, gloomy, cluttered",
  },
  {
    id: "illustration",
    label: "Flat illustration",
    description: "Clean modern vector-style illustration",
    icon: "🖍️",
    prefix: "flat vector illustration",
    suffix: "clean geometric shapes, soft gradients, minimal modern editorial style, balanced composition",
    negative: "photo, photorealistic, noisy, cluttered, 3d",
  },
  {
    id: "isometric",
    label: "3D isometric",
    description: "Soft 3D scenes in an isometric view",
    icon: "🧊",
    prefix: "isometric 3D render",
    suffix: "soft clay materials, gentle studio lighting, clean pastel background, tidy composition, high detail",
    negative: "photo, flat, sketch, noisy, cluttered",
  },
  {
    id: "watercolor",
    label: "Watercolour",
    description: "Soft painted look with paper texture",
    icon: "🎨",
    prefix: "watercolour painting",
    suffix: "soft washes, visible paper texture, gentle colours, elegant and calm",
    negative: "photo, 3d render, harsh lines, oversaturated",
  },
  {
    id: "lineart",
    label: "Technical line art",
    description: "Precise blueprint-style drawings",
    icon: "📐",
    prefix: "technical line drawing in blueprint style",
    suffix: "precise thin lines, schematic, clean, monochrome with one accent colour",
    negative: "photo, painting, colourful, shading, noisy",
  },
  {
    id: "abstract",
    label: "Abstract (offline)",
    description: "Soft abstract shapes made on this computer — no internet needed",
    icon: "🌀",
    prefix: "abstract background",
    suffix: "soft gradient shapes, subtle texture, lots of empty space",
    negative: "",
    offline: true,
  },
];

export const DEFAULT_IMAGE_STYLE: ImageStyleId = "corporate";

export function getImageStyle(id: string | null | undefined): ImageStyle {
  return IMAGE_STYLES.find((style) => style.id === id) ?? IMAGE_STYLES.find((style) => style.id === DEFAULT_IMAGE_STYLE)!;
}

/** A sensible default style for a deck, from its audience/kind (students → illustration, technical → line art …). */
export function suggestImageStyle(input: { audience?: string; tone?: string; domain?: string }): ImageStyleId {
  const text = `${input.audience ?? ""} ${input.tone ?? ""} ${input.domain ?? ""}`.toLowerCase();
  if (/student|teacher|class|school|educational|kids|children/.test(text)) return "illustration";
  if (/technical|engineer|developer|architect/.test(text)) return "isometric";
  if (/investor|persuasive|pitch|startup/.test(text)) return "cinematic";
  return "corporate";
}
