import type { ThemeOverrides, TemplateSignature, ThemeTokens } from "@/lib/types";
import { EXTRA_THEMES } from "@/lib/template-themes";
import { MORE_THEMES } from "@/lib/template-themes-more";

// PowerPoint gets only the first family and no embedded font file, so each stack leads with a font Office ships on
// Windows and Mac. "Inter" / "Iowan Old Style" first made PowerPoint substitute: words doubled at line ends and table
// text spread out (seen 2026-12-11). The site never loaded Inter, so the studio already showed these fallbacks.
const SANS = 'Arial, "Helvetica Neue", sans-serif';
// Palatino, not Georgia: Georgia runs wide enough that two-word timeline labels wrapped over the text below them.
const SERIF = '"Palatino Linotype", Palatino, Georgia, serif';
const MONO = 'Consolas, "JetBrains Mono", Menlo, monospace';

const BASE_THEMES: ThemeTokens[] = [
  {
    id: "minimal-light",
    name: "Minimal Light",
    mood: "Quiet confidence, editorial restraint",
    mode: "light",
    colors: {
      bg: "#FBFAF7",
      surface: "#FFFFFF",
      surfaceAlt: "#F1EEE7",
      ink: "#15171C",
      muted: "#6B6F77",
      primary: "#1F2937",
      secondary: "#0F766E",
      accent: "#E4572E",
      line: "#DDD8CD",
      onPrimary: "#FFFFFF",
      positive: "#15803D",
      negative: "#B91C1C",
      palette: ["#15171C", "#E4572E", "#0F766E", "#B08968", "#6B6F77", "#D6A04A"],
    },
    fonts: { heading: SANS, body: SANS, mono: MONO },
    type: { display: 54, title: 34, h1: 28, h2: 19, body: 15, small: 12, caption: 10 },
    spacing: { margin: 56, gutter: 24, radius: 4 },
    chrome: { footer: true, pageNumbers: true, eyebrowRule: true, decoration: "none", uppercaseEyebrow: true },
  },
  {
    id: "minimal-dark",
    name: "Minimal Dark",
    mood: "Focused control room",
    mode: "dark",
    colors: {
      bg: "#0E1116",
      surface: "#161B22",
      surfaceAlt: "#1D242D",
      ink: "#F2F4F7",
      muted: "#9AA4B2",
      primary: "#7DD3C0",
      secondary: "#F2B544",
      accent: "#F2B544",
      line: "#2A323D",
      onPrimary: "#08110F",
      positive: "#4ADE80",
      negative: "#FB7185",
      palette: ["#7DD3C0", "#F2B544", "#93A4FF", "#FB7185", "#4ADE80", "#C4B5FD"],
    },
    fonts: { heading: SANS, body: SANS, mono: MONO },
    type: { display: 52, title: 33, h1: 27, h2: 18, body: 15, small: 12, caption: 10 },
    spacing: { margin: 54, gutter: 22, radius: 10 },
    chrome: { footer: true, pageNumbers: true, eyebrowRule: true, decoration: "orb", uppercaseEyebrow: true },
  },
  {
    id: "corporate-blue",
    name: "Corporate Blue",
    mood: "Trusted enterprise standard",
    mode: "light",
    colors: {
      bg: "#F4F7FB",
      surface: "#FFFFFF",
      surfaceAlt: "#E8EFF9",
      ink: "#0B1F3A",
      muted: "#5A6B82",
      primary: "#1D4ED8",
      secondary: "#0EA5E9",
      accent: "#0369A1",
      line: "#CBD9EC",
      onPrimary: "#FFFFFF",
      positive: "#0F766E",
      negative: "#BE123C",
      palette: ["#1D4ED8", "#0EA5E9", "#0B1F3A", "#60A5FA", "#94A3B8", "#F59E0B"],
    },
    fonts: { heading: SANS, body: SANS, mono: MONO },
    type: { display: 50, title: 32, h1: 26, h2: 18, body: 15, small: 12, caption: 10 },
    spacing: { margin: 54, gutter: 22, radius: 8 },
    chrome: { footer: true, pageNumbers: true, eyebrowRule: true, decoration: "arc", uppercaseEyebrow: true },
  },
  {
    id: "executive-business",
    name: "Executive Business",
    mood: "Boardroom, warm authority",
    mode: "light",
    colors: {
      bg: "#F8F5EF",
      surface: "#FFFDF9",
      surfaceAlt: "#EDE7DA",
      ink: "#1C2430",
      muted: "#6C6558",
      primary: "#1F3A5F",
      secondary: "#8C6531",
      accent: "#8C6531",
      line: "#DCD2BF",
      onPrimary: "#FFFDF9",
      positive: "#3F6212",
      negative: "#9A3412",
      palette: ["#1F3A5F", "#B4884B", "#3F6212", "#7C2D12", "#475569", "#C2A878"],
    },
    fonts: { heading: SERIF, body: SANS, mono: MONO },
    type: { display: 52, title: 33, h1: 27, h2: 18, body: 15, small: 12, caption: 10 },
    spacing: { margin: 58, gutter: 24, radius: 2 },
    chrome: { footer: true, pageNumbers: true, eyebrowRule: true, decoration: "arc", uppercaseEyebrow: true },
  },
  {
    id: "academic-research",
    name: "Academic Research",
    mood: "Scholarly, evidence first",
    mode: "light",
    colors: {
      bg: "#FFFFFF",
      surface: "#FAFAF8",
      surfaceAlt: "#F0EEE8",
      ink: "#1A1A1A",
      muted: "#5F5F5F",
      primary: "#7A1F2B",
      secondary: "#2F5D50",
      accent: "#2F5D50",
      line: "#D8D5CD",
      onPrimary: "#FFFFFF",
      positive: "#2F5D50",
      negative: "#7A1F2B",
      palette: ["#7A1F2B", "#2F5D50", "#1A1A1A", "#8C6D3F", "#5F5F5F", "#A9B4A0"],
    },
    fonts: { heading: SERIF, body: SERIF, mono: MONO },
    type: { display: 48, title: 31, h1: 25, h2: 17, body: 14, small: 11, caption: 9 },
    spacing: { margin: 60, gutter: 22, radius: 0 },
    chrome: { footer: true, pageNumbers: true, eyebrowRule: true, decoration: "none", uppercaseEyebrow: true },
  },
  {
    id: "technical-engineering",
    name: "Technical Engineering",
    mood: "Systems diagram, blueprint precision",
    mode: "dark",
    colors: {
      bg: "#0B1219",
      surface: "#111C26",
      surfaceAlt: "#17252F",
      ink: "#E6EDF3",
      muted: "#8A9BA8",
      primary: "#38BDF8",
      accent: "#F59E0B",
      secondary: "#34D399",
      line: "#223543",
      onPrimary: "#04121B",
      positive: "#34D399",
      negative: "#F87171",
      palette: ["#38BDF8", "#F59E0B", "#34D399", "#A78BFA", "#F87171", "#8A9BA8"],
    },
    fonts: { heading: SANS, body: SANS, mono: MONO },
    type: { display: 48, title: 31, h1: 25, h2: 17, body: 14, small: 11, caption: 9 },
    spacing: { margin: 52, gutter: 20, radius: 6 },
    chrome: { footer: true, pageNumbers: true, eyebrowRule: true, decoration: "grid", uppercaseEyebrow: true },
  },
  {
    id: "startup-pitch",
    name: "Startup Pitch",
    mood: "Momentum, bold contrast",
    mode: "dark",
    colors: {
      bg: "#0B0F1A",
      surface: "#151B2C",
      surfaceAlt: "#1D2540",
      ink: "#F8FAFC",
      muted: "#A5B0C5",
      primary: "#8B5CF6",
      secondary: "#22D3EE",
      accent: "#22D3EE",
      line: "#2A3350",
      onPrimary: "#FFFFFF",
      positive: "#4ADE80",
      negative: "#FB7185",
      palette: ["#8B5CF6", "#22D3EE", "#FBBF24", "#F472B6", "#4ADE80", "#93C5FD"],
    },
    fonts: { heading: SANS, body: SANS, mono: MONO },
    type: { display: 58, title: 36, h1: 29, h2: 19, body: 15, small: 12, caption: 10 },
    spacing: { margin: 54, gutter: 22, radius: 14 },
    chrome: { footer: true, pageNumbers: true, eyebrowRule: true, decoration: "orb", uppercaseEyebrow: true },
  },
  {
    id: "financial-report",
    name: "Financial Report",
    mood: "Audited numbers, sober palette",
    mode: "light",
    colors: {
      bg: "#FBFAF6",
      surface: "#FFFFFF",
      surfaceAlt: "#EDF2EC",
      ink: "#10231C",
      muted: "#54665C",
      primary: "#0F5132",
      secondary: "#0E7490",
      accent: "#B58900",
      line: "#D3DCD4",
      onPrimary: "#FFFFFF",
      positive: "#0F5132",
      negative: "#B91C1C",
      palette: ["#0F5132", "#B58900", "#0E7490", "#7F1D1D", "#54665C", "#A3B18A"],
    },
    fonts: { heading: SANS, body: SANS, mono: MONO },
    type: { display: 48, title: 31, h1: 25, h2: 17, body: 14, small: 11, caption: 9 },
    spacing: { margin: 54, gutter: 20, radius: 4 },
    chrome: { footer: true, pageNumbers: true, eyebrowRule: true, decoration: "bars", uppercaseEyebrow: true },
  },
  {
    id: "modern-editorial",
    name: "Modern Editorial",
    mood: "Magazine layout, strong typography",
    mode: "light",
    colors: {
      bg: "#FCF8F2",
      surface: "#FFFFFF",
      surfaceAlt: "#F3EAE0",
      ink: "#1B1B1B",
      muted: "#6B6259",
      primary: "#111827",
      secondary: "#E11D48",
      accent: "#E11D48",
      line: "#E4D8C9",
      onPrimary: "#FFFFFF",
      positive: "#166534",
      negative: "#BE123C",
      palette: ["#111827", "#E11D48", "#B45309", "#0F766E", "#6B6259", "#DB2777"],
    },
    fonts: { heading: SERIF, body: SANS, mono: MONO },
    type: { display: 56, title: 35, h1: 28, h2: 18, body: 15, small: 12, caption: 10 },
    spacing: { margin: 58, gutter: 24, radius: 0 },
    chrome: { footer: true, pageNumbers: true, eyebrowRule: true, decoration: "arc", uppercaseEyebrow: true },
  },
  {
    id: "data-visualization",
    name: "Data Visualization",
    mood: "Analyst workstation, high signal",
    mode: "dark",
    colors: {
      bg: "#0F172A",
      surface: "#16213A",
      surfaceAlt: "#1D2A44",
      ink: "#E2E8F0",
      muted: "#94A3B8",
      primary: "#22D3EE",
      secondary: "#A3E635",
      accent: "#A3E635",
      line: "#26344F",
      onPrimary: "#06121F",
      positive: "#A3E635",
      negative: "#FB7185",
      palette: ["#22D3EE", "#A3E635", "#FBBF24", "#F472B6", "#818CF8", "#94A3B8"],
    },
    fonts: { heading: SANS, body: SANS, mono: MONO },
    type: { display: 48, title: 30, h1: 24, h2: 17, body: 14, small: 11, caption: 9 },
    spacing: { margin: 50, gutter: 18, radius: 6 },
    chrome: { footer: true, pageNumbers: true, eyebrowRule: true, decoration: "grid", uppercaseEyebrow: true },
  },
  {
    id: "university-project",
    name: "University Project",
    mood: "Clear, defensible coursework",
    mode: "light",
    colors: {
      bg: "#FFFFFF",
      surface: "#F7F9FC",
      surfaceAlt: "#E8EEF7",
      ink: "#14213D",
      muted: "#5C6B84",
      primary: "#1D3557",
      secondary: "#457B9D",
      accent: "#E63946",
      line: "#CFD8E6",
      onPrimary: "#FFFFFF",
      positive: "#2A9D8F",
      negative: "#E63946",
      palette: ["#1D3557", "#457B9D", "#E63946", "#2A9D8F", "#F4A261", "#6D6875"],
    },
    fonts: { heading: SANS, body: SANS, mono: MONO },
    type: { display: 50, title: 32, h1: 26, h2: 18, body: 15, small: 12, caption: 10 },
    spacing: { margin: 54, gutter: 22, radius: 8 },
    chrome: { footer: true, pageNumbers: true, eyebrowRule: true, decoration: "arc", uppercaseEyebrow: true },
  },
  {
    id: "creative-portfolio",
    name: "Creative Portfolio",
    mood: "Expressive, gallery-like",
    mode: "dark",
    colors: {
      bg: "#111014",
      surface: "#1A181F",
      surfaceAlt: "#241F2B",
      ink: "#FAF6F2",
      muted: "#B3A9A0",
      primary: "#FF7A59",
      secondary: "#FFD166",
      accent: "#FFD166",
      line: "#332C3B",
      onPrimary: "#1A0D07",
      positive: "#86EFAC",
      negative: "#FDA4AF",
      palette: ["#FF7A59", "#FFD166", "#86EFAC", "#A5B4FC", "#FDA4AF", "#B3A9A0"],
    },
    fonts: { heading: SERIF, body: SANS, mono: MONO },
    type: { display: 60, title: 36, h1: 29, h2: 19, body: 16, small: 12, caption: 10 },
    spacing: { margin: 56, gutter: 24, radius: 18 },
    chrome: { footer: true, pageNumbers: false, eyebrowRule: false, decoration: "orb", uppercaseEyebrow: true },
  },
];

/** Visual signatures for the 12 base systems (kept here to preserve their published token values). */
const BASE_SIGNATURES: Record<string, TemplateSignature> = {
  "minimal-light": { coverStyle: "stacked", accentUsage: "rule", chartStyle: "flat", tableStyle: "zebra", headingWeight: 700, motif: "Editorial whitespace with a single warm accent" },
  "minimal-dark": { coverStyle: "stacked", accentUsage: "sidebar", chartStyle: "gradient", tableStyle: "zebra", headingWeight: 700, motif: "Control-room darkness with mint instrumentation" },
  "corporate-blue": { coverStyle: "band", accentUsage: "block", chartStyle: "flat", tableStyle: "zebra", headingWeight: 700, motif: "Blue-chip clarity, strong division of information" },
  "executive-business": { coverStyle: "editorial", accentUsage: "rule", chartStyle: "outline", tableStyle: "lines", headingWeight: 700, motif: "Serif authority with brass detailing" },
  "academic-research": { coverStyle: "editorial", accentUsage: "rule", chartStyle: "outline", tableStyle: "lines", headingWeight: 700, motif: "Scholarly restraint, evidence before decoration" },
  "technical-engineering": { coverStyle: "panel", accentUsage: "sidebar", chartStyle: "flat", tableStyle: "lines", headingWeight: 700, motif: "Blueprint grid with monospace metadata" },
  "startup-pitch": { coverStyle: "split", accentUsage: "block", chartStyle: "gradient", tableStyle: "zebra", headingWeight: 800, motif: "Bold violet-cyan momentum" },
  "financial-report": { coverStyle: "stacked", accentUsage: "rule", chartStyle: "flat", tableStyle: "lines", headingWeight: 700, motif: "Audited figures, sober green" },
  "modern-editorial": { coverStyle: "editorial", accentUsage: "rule", chartStyle: "outline", tableStyle: "zebra", headingWeight: 700, motif: "Magazine hierarchy, rose accent" },
  "data-visualization": { coverStyle: "panel", accentUsage: "sidebar", chartStyle: "gradient", tableStyle: "lines", headingWeight: 700, motif: "Dark analyst workstation, high signal density" },
  "university-project": { coverStyle: "band", accentUsage: "block", chartStyle: "flat", tableStyle: "zebra", headingWeight: 700, motif: "Defensible coursework structure" },
  "creative-portfolio": { coverStyle: "split", accentUsage: "block", chartStyle: "gradient", tableStyle: "zebra", headingWeight: 700, motif: "Gallery-like darkness with expressive accents" },
};

/** All template systems available to a deck: 12 base + original additions (100 in the template gallery). */
export const THEMES: ThemeTokens[] = [...BASE_THEMES, ...EXTRA_THEMES, ...MORE_THEMES].map((theme) => ({
  ...theme,
  signature: theme.signature ?? BASE_SIGNATURES[theme.id],
}));

export const DEFAULT_THEME_ID = "minimal-light";

/** Applies the per-project override set on top of any base theme (built-in or custom). */
export function applyThemeOverrides(base: ThemeTokens, overrides?: ThemeOverrides | null): ThemeTokens {
  if (!overrides) return base;
  const next: ThemeTokens = {
    ...base,
    colors: {
      ...base.colors,
      bg: overrides.background ?? base.colors.bg,
      ink: overrides.ink ?? base.colors.ink,
      primary: overrides.primary ?? base.colors.primary,
      accent: overrides.accent ?? base.colors.accent,
    },
    fonts: {
      ...base.fonts,
      heading: overrides.headingFont ?? base.fonts.heading,
      body: overrides.bodyFont ?? base.fonts.body,
    },
    spacing: {
      ...base.spacing,
      margin: overrides.margin ?? base.spacing.margin,
      radius: overrides.radius ?? base.spacing.radius,
    },
    chrome: {
      ...base.chrome,
      footer: overrides.footer ?? base.chrome.footer,
    },
  };
  return next;
}

export function getTheme(themeId?: string | null, overrides?: ThemeOverrides | null): ThemeTokens {
  const base = THEMES.find((theme) => theme.id === themeId) ?? THEMES[0];
  return applyThemeOverrides(base, overrides);
}

/** The theme over a background picture: the muted grey of a subtitle or date was almost unreadable on a photo cover (2026-12-19). */
export const onPhoto = (theme: ThemeTokens): ThemeTokens => ({ ...theme, colors: { ...theme.colors, muted: theme.colors.ink } });

export function withAlpha(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function relativeLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const channels = [0, 2, 4].map((offset) => {
    const value = parseInt(full.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const light = Math.max(la, lb);
  const dark = Math.min(la, lb);
  return (light + 0.05) / (dark + 0.05);
}

export function themeSwatch(theme: ThemeTokens): string[] {
  return [theme.colors.bg, theme.colors.primary, theme.colors.accent, theme.colors.ink];
}
