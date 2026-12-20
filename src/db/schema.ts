import {
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type {
  CoverageReport,
  GenerationSettings,
  OutlineItem,
  PresentationBrief,
  PresentationValidation,
  Reference,
  SlideContent,
  ThemeOverrides,
} from "@/lib/types";

/**
 * `owner_id` (projects, documents, brand_profiles, templates, template_usage): the anonymous visitor the row belongs to,
 * "" for a workspace without visitors (this computer, or behind the access password). See lib/security/visitor.ts.
 */
export const projects = pgTable("projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: text("owner_id").notNull().default(""),
  title: text("title").notNull(),
  topic: text("topic").notNull(),
  audience: text("audience").notNull().default("Cross-functional leadership team"),
  purpose: text("purpose").notNull().default("Inform and align"),
  tone: text("tone").notNull().default("professional"),
  themeId: text("theme_id").notNull().default("minimal-light"),
  themeOverrides: jsonb("theme_overrides").$type<ThemeOverrides>().default({}).notNull(),
  slideTarget: integer("slide_target").notNull().default(10),
  engine: text("engine").notNull().default("blueprint"),
  model: text("model"),
  status: text("status").notNull().default("draft"),
  stage: text("stage").notNull().default("idle"),
  provenance: text("provenance").notNull().default("generated"),
  brief: jsonb("brief").$type<PresentationBrief>(),
  settings: jsonb("settings").$type<GenerationSettings>(),
  coverage: jsonb("coverage").$type<CoverageReport>(),
  plannedOutline: jsonb("planned_outline").$type<OutlineItem[]>(),
  validation: jsonb("validation").$type<PresentationValidation>(),
  qualityScore: integer("quality_score"),
  /**
   * Snapshot-on-apply: when a custom template is applied, the resolved TemplateSpecV1 is COPIED here so later edits to, or deletion of,
   * the template never alter this deck. `template_id` has no foreign key on purpose. Null = the deck uses `theme_id` exactly as before.
   */
  templateId: uuid("template_id"),
  templateVersion: integer("template_version"),
  templateSnapshot: jsonb("template_snapshot").$type<unknown>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const slides = pgTable("slides", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  position: integer("position").notNull().default(0),
  layout: text("layout").notNull().default("bullets"),
  title: text("title").notNull().default("Untitled slide"),
  eyebrow: text("eyebrow"),
  purpose: text("purpose"),
  notes: text("notes"),
  content: jsonb("content").$type<SlideContent>().notNull(),
  sources: jsonb("sources").$type<Reference[]>().default([]).notNull(),
  origin: text("origin").notNull().default("ai"),
  locked: boolean("locked").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const documents = pgTable("documents", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: text("owner_id").notNull().default(""),
  projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
  filename: text("filename").notNull(),
  kind: text("kind").notNull(),
  mimeType: text("mime_type").notNull(),
  bytes: integer("bytes").notNull(),
  charCount: integer("char_count").notNull().default(0),
  pageCount: integer("page_count"),
  chunkCount: integer("chunk_count").notNull().default(0),
  status: text("status").notNull().default("ready"),
  ocrUsed: boolean("ocr_used").notNull().default(false),
  sourceType: text("source_type").notNull().default("upload"),
  contentHash: text("content_hash").notNull().default(""),
  ocrConfidence: integer("ocr_confidence"),
  included: boolean("included").notNull().default(true),
  reviewed: boolean("reviewed").notNull().default(false),
  warnings: jsonb("warnings").$type<string[]>().default([]).notNull(),
  content: text("content").notNull().default(""),
  meta: jsonb("meta").$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const exportsTable = pgTable("presentation_exports", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  format: text("format").notNull().default("pptx"),
  filename: text("filename").notNull(),
  bytes: integer("bytes").notNull(),
  slideCount: integer("slide_count").notNull(),
  engine: text("engine").notNull().default("blueprint"),
  dataBase64: text("data_base64").notNull(),
  validation: jsonb("validation").$type<PresentationValidation>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const runs = pgTable("generation_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  agent: text("agent").notNull(),
  stage: text("stage").notNull(),
  status: text("status").notNull().default("complete"),
  message: text("message").notNull().default(""),
  detail: jsonb("detail").$type<Record<string, unknown>>().default({}).notNull(),
  durationMs: integer("duration_ms").notNull().default(0),
  engine: text("engine").notNull().default("blueprint"),
  model: text("model"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const revisions = pgTable("revisions", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  action: text("action").notNull(),
  summary: text("summary").notNull().default(""),
  payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const assets = pgTable("assets", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  kind: text("kind").notNull().default("image"),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  bytes: integer("bytes").notNull(),
  width: integer("width"),
  height: integer("height"),
  orientation: text("orientation").notNull().default("landscape"),
  origin: text("origin").notNull().default("upload"),
  sourceUrl: text("source_url"),
  credit: text("credit"),
  licence: text("licence"),
  altText: text("alt_text").notNull().default(""),
  sha: text("sha").notNull().default(""),
  dataBase64: text("data_base64").notNull().default(""),
  /** Original source for generated assets, e.g. the Mermaid text behind a `diagram-svg` asset (so it can be regenerated). */
  sourceText: text("source_text"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const projectVersions = pgTable("project_versions", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  action: text("action").notNull().default("snapshot"),
  slideCount: integer("slide_count").notNull().default(0),
  engine: text("engine").notNull().default("blueprint"),
  slides: jsonb("slides").$type<unknown[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const brandProfiles = pgTable("brand_profiles", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: text("owner_id").notNull().default(""),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  themeId: text("theme_id").notNull().default("minimal-light"),
  overrides: jsonb("overrides").$type<ThemeOverrides>().default({}).notNull(),
  logoText: text("logo_text").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Custom templates, private to their owner like decks. */
export const templates = pgTable(
  "templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id").notNull().default(""),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    category: text("category").notNull().default("custom"),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    baseThemeId: text("base_theme_id"),
    spec: jsonb("spec").$type<unknown>().notNull(),
    specVersion: integer("spec_version").notNull().default(1),
    /** Current version number; mirrors the newest `template_versions.version_no`. */
    currentVersion: integer("current_version").notNull().default(1),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    // At most one default template per owner, enforced by the database, not just by application code.
    uniqueIndex("templates_single_default").on(table.ownerId).where(sql`${table.isDefault} = true`),
  ],
);

/** Immutable snapshots, a bounded ring (newest 20) mirroring project_versions. */
export const templateVersions = pgTable(
  "template_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    templateId: uuid("template_id")
      .notNull()
      .references(() => templates.id, { onDelete: "cascade" }),
    versionNo: integer("version_no").notNull(),
    spec: jsonb("spec").$type<unknown>().notNull(),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("template_versions_unique").on(table.templateId, table.versionNo)],
);

/** Server-side favourites and recents for built-in ids and custom template uuids (replaces browser localStorage). */
export const templateUsage = pgTable(
  "template_usage",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id").notNull().default(""),
    templateKey: text("template_key").notNull(),
    kind: text("kind").notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("template_usage_unique").on(table.ownerId, table.templateKey, table.kind)],
);

export type TemplateRow = typeof templates.$inferSelect;
export type TemplateVersionRow = typeof templateVersions.$inferSelect;
export type ProjectRow = typeof projects.$inferSelect;
export type VersionRow = typeof projectVersions.$inferSelect;
export type AssetRow = typeof assets.$inferSelect;
export type BrandRow = typeof brandProfiles.$inferSelect;
export type SlideRow = typeof slides.$inferSelect;
export type DocumentRow = typeof documents.$inferSelect;
export type ExportRow = typeof exportsTable.$inferSelect;
export type RunRow = typeof runs.$inferSelect;
export type RevisionRow = typeof revisions.$inferSelect;
