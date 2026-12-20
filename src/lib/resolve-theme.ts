/**
 * The ONE place that turns a project into the theme its slides are rendered with — used by the canvas, presenter mode,
 * PPTX export, validation and the render lab. Do not call `getTheme(project.themeId, …)` directly for a project.
 *
 *  - no snapshot  → exactly what `getTheme` always returned (built-ins render identically);
 *  - snapshot     → built from the spec copied into the project when the template was applied, so editing or deleting
 *                   the template afterwards can never alter this deck (snapshot-on-apply).
 * An unreadable snapshot falls back to the project's base theme instead of failing the page.
 */
import { applyThemeOverrides, getTheme } from "@/lib/themes";
import { specToTheme, validateSpec, type TemplateSpecV1 } from "@/lib/template-spec";
import type { ThemeOverrides, ThemeTokens } from "@/lib/types";

export type TemplateSnapshot = {
  templateId: string;
  templateVersion: number;
  name: string;
  description?: string;
  spec: TemplateSpecV1;
  appliedAt: string;
};

export type ThemedProject = {
  themeId: string;
  themeOverrides?: Record<string, unknown> | ThemeOverrides | null;
  templateSnapshot?: unknown;
};

export const customThemeId = (templateId: string) => `custom:${templateId}`;

export function readSnapshot(raw: unknown): TemplateSnapshot | null {
  if (typeof raw !== "object" || raw === null) return null;
  const candidate = raw as Partial<TemplateSnapshot>;
  if (typeof candidate.templateId !== "string" || typeof candidate.name !== "string") return null;
  const validated = validateSpec(candidate.spec);
  if (!validated.ok) return null;
  return {
    templateId: candidate.templateId,
    templateVersion: typeof candidate.templateVersion === "number" ? candidate.templateVersion : 1,
    name: candidate.name,
    description: candidate.description,
    spec: validated.spec,
    appliedAt: typeof candidate.appliedAt === "string" ? candidate.appliedAt : "",
  };
}

export function templateTokens(spec: TemplateSpecV1, meta: { id: string; name: string; description?: string }): ThemeTokens {
  return specToTheme(spec, { id: customThemeId(meta.id), name: meta.name, mood: meta.description });
}

export function resolveTheme(project: ThemedProject): ThemeTokens {
  const overrides = (project.themeOverrides ?? null) as ThemeOverrides | null;
  const snapshot = project.templateSnapshot ? readSnapshot(project.templateSnapshot) : null;
  if (!snapshot) return getTheme(project.themeId, overrides);
  return applyThemeOverrides(templateTokens(snapshot.spec, { id: snapshot.templateId, name: snapshot.name, description: snapshot.description }), overrides);
}
