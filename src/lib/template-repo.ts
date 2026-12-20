/**
 * Persistence for custom templates. Every multi-row write runs in a transaction.
 * OWNERSHIP: lists, defaults, favourites and recents take the owner; functions that take a template id do not check it,
 * their callers do (ownedParams in the routes, the deck's own owner in template-apply.ts).
 */
import { and, desc, eq, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { templateUsage, templateVersions, templates, type TemplateRow } from "@/db/schema";
import { THEMES } from "@/lib/themes";
import { canonicalJson, checkSpecContrast, cleanText, templateMetaSchema, validateSpec, type TemplateSpecV1 } from "@/lib/template-spec";

export const VERSION_RING = 20;
export const MAX_TEMPLATES = 200;
const RECENT_CAP = 24;

export class TemplateError extends Error {
  constructor(message: string, readonly status = 422) {
    super(message);
    this.name = "TemplateError";
  }
}

export type TemplateSummary = {
  id: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  baseThemeId: string | null;
  isDefault: boolean;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  spec: TemplateSpecV1 | null;
};

function toSummary(row: TemplateRow): TemplateSummary {
  const validated = validateSpec(row.spec);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    tags: row.tags ?? [],
    baseThemeId: row.baseThemeId,
    isDefault: row.isDefault,
    currentVersion: row.currentVersion,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    archived: row.archivedAt !== null,
    // A stored spec that no longer validates is surfaced as null (the UI shows "needs repair"), never rendered.
    spec: validated.ok ? validated.spec : null,
  };
}

export async function listTemplates(options: { includeArchived?: boolean; ownerId?: string } = {}): Promise<TemplateSummary[]> {
  const rows = await db
    .select()
    .from(templates)
    .where(and(eq(templates.ownerId, options.ownerId ?? ""), options.includeArchived ? undefined : isNull(templates.archivedAt)))
    .orderBy(desc(templates.updatedAt))
    .limit(MAX_TEMPLATES);
  return rows.map(toSummary);
}

/** With `ownerId`, only a template of that owner. */
export async function getTemplate(id: string, ownerId?: string): Promise<TemplateSummary | null> {
  const [row] = await db.select().from(templates).where(and(eq(templates.id, id), ownerId === undefined ? undefined : eq(templates.ownerId, ownerId))).limit(1);
  return row ? toSummary(row) : null;
}

function parseMeta(input: unknown) {
  const parsed = templateMetaSchema.safeParse(input);
  if (!parsed.success) throw new TemplateError(parsed.error.issues[0]?.message ?? "Invalid template details.");
  return parsed.data;
}

/** Server-side gate: a spec that fails WCAG AA for body text can never be saved, whatever the client did. */
function requireSpec(input: unknown): TemplateSpecV1 {
  const validated = validateSpec(input);
  if (!validated.ok) throw new TemplateError(validated.message);
  const blockers = checkSpecContrast(validated.spec).filter((issue) => issue.severity === "block");
  if (blockers.length) throw new TemplateError(`${blockers[0].message} Use “Fix contrast” or choose different colours.`);
  return validated.spec;
}

export async function createTemplate(input: { ownerId?: string; meta: unknown; spec: unknown; baseThemeId?: string | null; note?: string }): Promise<TemplateSummary> {
  const meta = parseMeta(input.meta);
  const spec = requireSpec(input.spec);
  const baseThemeId = input.baseThemeId && THEMES.some((theme) => theme.id === input.baseThemeId) ? input.baseThemeId : null;
  const ownerId = input.ownerId ?? "";
  return db.transaction(async (tx) => {
    const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(templates).where(and(eq(templates.ownerId, ownerId), isNull(templates.archivedAt)));
    if (count >= MAX_TEMPLATES) throw new TemplateError(`The workspace is limited to ${MAX_TEMPLATES} templates. Archive some first.`, 409);
    const [row] = await tx.insert(templates).values({ ownerId, ...meta, baseThemeId, spec, specVersion: spec.version, currentVersion: 1 }).returning();
    await tx.insert(templateVersions).values({ templateId: row.id, versionNo: 1, spec, note: cleanText(input.note ?? "Created", 120) });
    return toSummary(row);
  });
}

/** Independent copy: new id, version 1, its own history, never the default. */
export async function duplicateTemplate(id: string, ownerId = ""): Promise<TemplateSummary> {
  const source = await getTemplate(id);
  if (!source) throw new TemplateError("Template not found", 404);
  if (!source.spec) throw new TemplateError("That template's stored design is invalid and cannot be duplicated.", 409);
  return createTemplate({
    ownerId,
    meta: { name: `Copy of ${source.name}`.slice(0, 80), description: source.description, category: source.category, tags: source.tags },
    spec: JSON.parse(JSON.stringify(source.spec)),
    baseThemeId: source.baseThemeId,
    note: `Duplicated from “${source.name}” v${source.currentVersion}`,
  });
}

export async function updateTemplate(
  id: string,
  input: { meta?: unknown; spec?: unknown; note?: string; expectedVersion?: number },
): Promise<TemplateSummary> {
  const metaPatch = input.meta ? parseMeta({ ...(await currentMeta(id)), ...(input.meta as object) }) : null;
  const spec = input.spec !== undefined ? requireSpec(input.spec) : null;
  return db.transaction(async (tx) => {
    const [locked] = await tx.select().from(templates).where(eq(templates.id, id)).for("update").limit(1);
    if (!locked) throw new TemplateError("Template not found", 404);
    if (locked.archivedAt) throw new TemplateError("Archived templates cannot be edited. Restore it first.", 409);
    if (input.expectedVersion !== undefined && input.expectedVersion !== locked.currentVersion) {
      throw new TemplateError(`This template changed (now version ${locked.currentVersion}). Reload to continue.`, 409);
    }
    const specChanged = spec !== null && canonicalJson(spec) !== canonicalJson(locked.spec);
    const nextVersion = specChanged ? locked.currentVersion + 1 : locked.currentVersion;
    if (specChanged) {
      await tx.insert(templateVersions).values({ templateId: id, versionNo: nextVersion, spec: spec!, note: cleanText(input.note ?? "Edited", 120) });
      // Bounded ring: keep the newest VERSION_RING snapshots.
      await tx.delete(templateVersions).where(and(eq(templateVersions.templateId, id), lte(templateVersions.versionNo, nextVersion - VERSION_RING)));
    }
    const [row] = await tx
      .update(templates)
      .set({ ...(metaPatch ?? {}), ...(specChanged ? { spec: spec!, specVersion: spec!.version, currentVersion: nextVersion } : {}), updatedAt: new Date() })
      .where(eq(templates.id, id))
      .returning();
    return toSummary(row);
  });
}

async function currentMeta(id: string) {
  const current = await getTemplate(id);
  if (!current) throw new TemplateError("Template not found", 404);
  return { name: current.name, description: current.description, category: current.category, tags: current.tags };
}

export async function listTemplateVersions(id: string) {
  const rows = await db.select().from(templateVersions).where(eq(templateVersions.templateId, id)).orderBy(desc(templateVersions.versionNo));
  return rows.map((row) => ({ versionNo: row.versionNo, note: row.note, createdAt: row.createdAt.toISOString(), valid: validateSpec(row.spec).ok }));
}

export async function getTemplateVersionSpec(id: string, versionNo: number): Promise<TemplateSpecV1 | null> {
  const [row] = await db
    .select()
    .from(templateVersions)
    .where(and(eq(templateVersions.templateId, id), eq(templateVersions.versionNo, versionNo)))
    .limit(1);
  if (!row) return null;
  const validated = validateSpec(row.spec);
  return validated.ok ? validated.spec : null;
}

/** Restoring writes a NEW version (history is append-only). */
export async function restoreTemplateVersion(id: string, versionNo: number): Promise<TemplateSummary> {
  const spec = await getTemplateVersionSpec(id, versionNo);
  if (!spec) throw new TemplateError("That version no longer exists or is no longer valid.", 404);
  return updateTemplate(id, { spec, note: `Restored version ${versionNo}` });
}

/** Soft delete. Decks that used it are unaffected because they hold their own snapshot. */
export async function archiveTemplate(id: string, archived = true): Promise<TemplateSummary> {
  const [row] = await db
    .update(templates)
    .set({ archivedAt: archived ? new Date() : null, ...(archived ? { isDefault: false } : {}), updatedAt: new Date() })
    .where(eq(templates.id, id))
    .returning();
  if (!row) throw new TemplateError("Template not found", 404);
  return toSummary(row);
}

/** At most one default, enforced by a partial unique index; this clears the old default and sets the new one atomically. */
export async function setDefaultTemplate(id: string | null, ownerId = ""): Promise<TemplateSummary | null> {
  return db.transaction(async (tx) => {
    await tx.update(templates).set({ isDefault: false }).where(and(eq(templates.ownerId, ownerId), eq(templates.isDefault, true)));
    if (id === null) return null;
    const [row] = await tx.update(templates).set({ isDefault: true, updatedAt: new Date() }).where(and(eq(templates.id, id), eq(templates.ownerId, ownerId), isNull(templates.archivedAt))).returning();
    if (!row) throw new TemplateError("Template not found or archived", 404);
    return toSummary(row);
  });
}

export async function getDefaultTemplate(ownerId = ""): Promise<TemplateSummary | null> {
  const [row] = await db.select().from(templates).where(and(eq(templates.ownerId, ownerId), eq(templates.isDefault, true), isNull(templates.archivedAt))).limit(1);
  return row ? toSummary(row) : null;
}

/* ── Favourites & recents (server-side; replaces browser localStorage) ───────────── */

const KEY = /^(?:[a-z0-9][a-z0-9-]{1,60}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
export const validTemplateKey = (key: unknown): key is string => typeof key === "string" && KEY.test(key);

export async function getUsage(ownerId = ""): Promise<{ favourites: string[]; recents: string[] }> {
  const rows = await db.select().from(templateUsage).where(eq(templateUsage.ownerId, ownerId)).orderBy(desc(templateUsage.usedAt));
  return {
    favourites: rows.filter((row) => row.kind === "favourite").map((row) => row.templateKey),
    recents: rows.filter((row) => row.kind === "recent").map((row) => row.templateKey),
  };
}

const USAGE_KEY = [templateUsage.ownerId, templateUsage.templateKey, templateUsage.kind];

export async function recordRecent(key: string, ownerId = "") {
  if (!validTemplateKey(key)) throw new TemplateError("Invalid template key.");
  await db
    .insert(templateUsage)
    .values({ ownerId, templateKey: key, kind: "recent" })
    .onConflictDoUpdate({ target: USAGE_KEY, set: { usedAt: new Date() } });
  const mine = and(eq(templateUsage.ownerId, ownerId), eq(templateUsage.kind, "recent"));
  const keep = await db.select({ id: templateUsage.id }).from(templateUsage).where(mine).orderBy(desc(templateUsage.usedAt)).limit(RECENT_CAP);
  if (keep.length === RECENT_CAP) {
    await db.delete(templateUsage).where(and(mine, sql`${templateUsage.id} not in (${sql.join(keep.map((row) => sql`${row.id}`), sql`, `)})`));
  }
}

export async function setFavourite(key: string, on: boolean, ownerId = "") {
  if (!validTemplateKey(key)) throw new TemplateError("Invalid template key.");
  if (on) await db.insert(templateUsage).values({ ownerId, templateKey: key, kind: "favourite" }).onConflictDoNothing();
  else await db.delete(templateUsage).where(and(eq(templateUsage.ownerId, ownerId), eq(templateUsage.templateKey, key), eq(templateUsage.kind, "favourite")));
}

/** One-time migration of the browser's localStorage lists. Idempotent; invalid keys are dropped; capped. */
export async function importLocalUsage(input: { favourites?: unknown; recents?: unknown }, ownerId = "") {
  const clean = (value: unknown) => (Array.isArray(value) ? value.filter(validTemplateKey).slice(0, 100) : []);
  const favourites = clean(input.favourites);
  const recents = clean(input.recents).slice(0, RECENT_CAP);
  if (favourites.length) await db.insert(templateUsage).values(favourites.map((key) => ({ ownerId, templateKey: key, kind: "favourite" }))).onConflictDoNothing();
  // Preserve the browser's order (index 0 = most recent) with strictly decreasing timestamps; never overwrite newer server data.
  const now = Date.now();
  if (recents.length) {
    await db
      .insert(templateUsage)
      .values(recents.map((key, index) => ({ ownerId, templateKey: key, kind: "recent", usedAt: new Date(now - (index + 1) * 1000) })))
      .onConflictDoNothing();
  }
  return { favourites: favourites.length, recents: recents.length };
}

export async function templatesUsedByDecks(templateId: string): Promise<number> {
  const { projects } = await import("@/db/schema");
  const rows = await db.select({ id: projects.id }).from(projects).where(eq(projects.templateId, templateId));
  return rows.length;
}

