/**
 * Applying a template to a deck.
 *
 *  - preview: a before/after report built from the SAME validators the studio already uses (deterministic review +
 *    geometry audit), plus the template's own contrast and font checks and any layout variants the renderers ignore.
 *    Nothing is changed, nothing is deleted.
 *  - apply: records a project version snapshot, then COPIES the resolved spec into the project (snapshot-on-apply).
 *    Later edits to, or deletion of, the template cannot alter the deck.
 *  - update-to-latest: the explicit way to pick up a newer template version (preview first).
 *  - revert: puts back exactly the design the deck had before the last template change.
 */
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { projects, revisions, slides } from "@/db/schema";
import { buildApplyReport, type ApplyReport, type DeckSlide } from "@/lib/template-report";
import { getProjectBundle, logRevision, snapshotProject } from "@/lib/repo";
import { readSnapshot, resolveTheme, templateTokens, type TemplateSnapshot } from "@/lib/resolve-theme";
import { getTemplate, recordRecent, TemplateError } from "@/lib/template-repo";

export { buildApplyReport, type ApplyReport } from "@/lib/template-report";

async function loadDeck(projectId: string) {
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) throw new TemplateError("Project not found", 404);
  const rows = await db.select().from(slides).where(eq(slides.projectId, projectId)).orderBy(asc(slides.position));
  const deck: DeckSlide[] = rows.map((row) => ({ id: row.id, layout: row.layout, title: row.title, eyebrow: row.eyebrow, content: row.content, notes: row.notes }));
  return { project, deck };
}

/** Only a template of the deck's own owner can be applied to it. */
async function loadTemplateForApply(templateId: string, ownerId: string) {
  const template = await getTemplate(templateId, ownerId);
  if (!template) throw new TemplateError("Template not found", 404);
  if (template.archived) throw new TemplateError("That template is archived.", 409);
  if (!template.spec) throw new TemplateError("That template's stored design is invalid; open it in the editor to repair it.", 409);
  return { template, spec: template.spec };
}

export async function previewTemplateApply(projectId: string, templateId: string): Promise<ApplyReport> {
  const { project, deck } = await loadDeck(projectId);
  const { template, spec } = await loadTemplateForApply(templateId, project.ownerId);
  const after = templateTokens(spec, { id: template.id, name: template.name, description: template.description });
  return buildApplyReport({ slides: deck, deckTitle: project.title, before: resolveTheme(project), after, spec, template: { id: template.id, name: template.name, version: template.currentVersion } });
}

export async function applyTemplate(projectId: string, templateId: string) {
  const { project } = await loadDeck(projectId);
  const { template, spec } = await loadTemplateForApply(templateId, project.ownerId);
  const report = await previewTemplateApply(projectId, templateId);
  if (report.blocking) throw new TemplateError(report.summary, 422);
  // History first: a restorable slide snapshot, and the previous DESIGN in the revision payload (snapshots hold slides only).
  await snapshotProject({ projectId, label: `Before applying template “${template.name}”`, action: "template" });
  const snapshot: TemplateSnapshot = { templateId: template.id, templateVersion: template.currentVersion, name: template.name, description: template.description, spec, appliedAt: new Date().toISOString() };
  await db
    .update(projects)
    .set({ templateId: template.id, templateVersion: template.currentVersion, templateSnapshot: snapshot, updatedAt: new Date() })
    .where(eq(projects.id, projectId));
  await logRevision(projectId, "template-applied", `Applied template “${template.name}” (v${template.currentVersion}).`, {
    previous: { themeId: project.themeId, themeOverrides: project.themeOverrides, templateId: project.templateId, templateVersion: project.templateVersion, templateSnapshot: project.templateSnapshot ?? null },
    templateId: template.id,
    templateVersion: template.currentVersion,
  });
  await recordRecent(template.id, project.ownerId);
  return { report, project: await getProjectBundle(projectId) };
}

/** Explicit "update this deck to the latest version of its template". */
export async function previewUpdateToLatest(projectId: string) {
  const { project } = await loadDeck(projectId);
  const snapshot = readSnapshot(project.templateSnapshot);
  if (!snapshot) throw new TemplateError("This deck does not use a custom template.", 409);
  const template = await getTemplate(snapshot.templateId, project.ownerId);
  if (!template || template.archived) throw new TemplateError("The original template was deleted or archived; the deck keeps its own copy and will not change.", 404);
  return { current: snapshot.templateVersion, latest: template.currentVersion, upToDate: template.currentVersion === snapshot.templateVersion, report: await previewTemplateApply(projectId, template.id) };
}

export async function updateDeckToLatest(projectId: string) {
  const preview = await previewUpdateToLatest(projectId);
  if (preview.upToDate) return { ...preview, project: await getProjectBundle(projectId) };
  return { ...preview, ...(await applyTemplate(projectId, preview.report.template.id)) };
}

/** Restores the design the deck had before the most recent template change. */
export async function revertLastTemplateChange(projectId: string) {
  const [latest] = await db
    .select()
    .from(revisions)
    .where(and(eq(revisions.projectId, projectId), eq(revisions.action, "template-applied")))
    .orderBy(desc(revisions.createdAt))
    .limit(1);
  const previous = (latest?.payload as { previous?: { themeId?: string; themeOverrides?: Record<string, unknown>; templateId?: string | null; templateVersion?: number | null; templateSnapshot?: unknown } } | undefined)?.previous;
  if (!previous?.themeId) throw new TemplateError("There is no template change to undo.", 404);
  await db
    .update(projects)
    .set({
      themeId: previous.themeId,
      themeOverrides: (previous.themeOverrides ?? {}) as never,
      templateId: previous.templateId ?? null,
      templateVersion: previous.templateVersion ?? null,
      templateSnapshot: previous.templateSnapshot ?? null,
      updatedAt: new Date(),
    })
    .where(eq(projects.id, projectId));
  // Consume the revision so a second undo does not re-apply the same state.
  await db.update(revisions).set({ action: "template-reverted" }).where(eq(revisions.id, latest.id));
  await logRevision(projectId, "template-reverted", "Reverted the last template change.");
  return getProjectBundle(projectId);
}
