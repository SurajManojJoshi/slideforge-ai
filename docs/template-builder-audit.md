# Custom Template Builder — audit, decisions, delivery

Environment: Node 22.22.2, PostgreSQL 16 (installed in the sandbox for verification), LibreOffice 24.2 (visual checks), no browser,
no Gemini key. Anything needing those is marked *not run*.

## Baseline (before any Prompt 2 change = end state of Prompt 1)

| Command | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `npm run lint` | 4 errors (the same 4 pre-existing `react-hooks/set-state-in-effect` findings) |
| `npm run build` | OK |
| `npx tsx scripts/run-diagnostics.ts` (no DB) | 32 passed, 0 failed, 1 skipped (T12 Gemini) |
| `npx tsx scripts/render-lab.ts` | pass, 92/92 cases |

## How a theme flows today (verified in source)

`projects.theme_id` + `projects.theme_overrides` → **`getTheme(id, overrides)`** (`themes.ts`) → `ThemeTokens` →
* canvas: `SlideCanvas` (`theme` prop, resolved once per project in `repo.getProjectBundle` → `bundle.theme`),
* PPTX: `buildPptx({ theme })` → per-slide `Ctx.theme`, and `recordSlideGeometry` for render QA,
* validation/QA: `pipeline.ts`, `export.ts`, `validate/route.ts`, `render/visual.ts`.

Direct `getTheme(project.themeId, …)` call sites for a project (all replaced by `resolveTheme(project)`):
`repo.ts` (bundle), `pipeline.ts`, `export.ts`, `api/projects/[id]/validate/route.ts`, `render/visual.ts`, `AssetsPanel.tsx`
(now uses `project.theme`). `THEMES.some(...)` validations in project routes are unchanged because a deck with a custom template
keeps a valid built-in `theme_id` as its base.

Tokens consumed by BOTH renderers: colours, fonts (first family only in PPTX), type scale, margin/gutter/radius, `chrome.*`,
`signature.accentUsage`, `signature.coverStyle`, `signature.tableStyle`. **Not** consumed by either renderer: `signature.chartStyle`.
Canvas only: `signature.headingWeight` (PPTX is always bold). Geometry of all 26 layouts remains hard-coded in
`SlideCanvas.tsx` / `build.ts`.

## Discrepancies with the brief
* The brief says 25 layout archetypes; `LAYOUT_IDS` has **26**. All 26 are covered by the labs.
* `chartStyle` exists in the signature but nothing reads it → the editor locks it to "flat" and the export notes say so.
* The brief's `assets` field (references by asset id) cannot be rendered: assets are per-project, so a template cannot own images.
  The field is validated and stored (`assets.logoAssetId`) but is **reserved/inert**.
* There was no `drizzle/` migrations directory; a baseline migration was generated from the original schema first so later migrations are small.

## Decisions
1. **Ownership.** No authentication exists, so none was invented. `templates.owner_id` and `template_usage.owner_id` are nullable and
   unused. Templates are **workspace-scoped**: anyone who can reach the app can see, edit, archive and apply every template.
   This is stated in the library UI, the editor, the list API response (`ownershipNote`) and in code comments. Per-user isolation is
   **not** enforced.
2. **Tiers.** Delivered: **A** (token templates) and **B** (per-layout variants). **Not delivered: C** (slot-based layout renderer /
   free-form element editor). Reason: layout geometry is code in two renderers; a generic slot renderer would have to be written and
   made to agree between canvas and PPTX, which was not attempted. No drag-and-drop master designer exists, and the UI does not claim one.
3. **How variants work without new geometry.** A variant is resolved into *derived tokens for one layout*
   (`applyLayoutVariant(theme, layoutId)`), applied at the single entry point of each renderer. For every built-in theme it returns the
   same object, so built-in output is unchanged. Options: density, margin, accent usage, decoration, eyebrow rule, uppercase eyebrow,
   cover style (title only), table style (table only). Options a layout does not honour are listed as "falls back to the base design".

## Delivered

* `src/lib/template-spec.ts` — `TemplateSpecV1` (zod): validated hex colours, safe font-name pattern + allow-list warning, ranged type
  scale (body ≥ 11 pt, caption ≥ 8 pt, non-increasing), margins, signature/chrome enums, strict per-layout variants, 16 KB cap, versioned
  `migrateSpec`, `canonicalJson`, contrast gate (`checkSpecContrast`, deterministic `repairSpecContrast`), `exportNotes`.
* `src/lib/resolve-theme.ts` — `resolveTheme(project)`; built-ins identical to `getTheme` (same object).
* Tables `templates`, `template_versions` (ring of 20), `template_usage`; `projects.template_id/template_version/template_snapshot`;
  migration `drizzle/0002_custom_templates.sql` (partial unique index → at most one default, enforced by the database).
* Snapshot-on-apply, preview (before/after + validators), update-to-latest, revert (previous design stored in the revision payload).
* API `/api/templates/**`, `/api/projects/:id/template`; UI: library ("My templates"), editor `/templates/:id/edit`, apply dialog,
  create flows (blank / built-in / brand kit / AI), studio template status, deck-creation selector, server-side favourites/recents
  with one-time localStorage migration.
* AI: structured JSON only; every field snapped to allowed values; contrast auto-repair; deterministic keyword fallback labelled as such.

## Not delivered / limitations
* Tier C; drag-and-drop master designer; PowerPoint import (still "designed, not implemented" in `docs/templates/IMPORT_USER_TEMPLATES.md`).
* Thumbnails are rendered live by `SlideCanvas`; there is no server thumbnail cache (nothing to invalidate).
* No authentication → no per-user isolation. `assets.logoAssetId` inert. `chartStyle` not rendered anywhere.
* Heading weights 600/800 only show in the studio; PPTX headings are bold.
* The `bars`/`orb` decorations can overlap content near the right edge (existing behaviour, also for built-ins).
* The AI path against live Gemini was **not run** (no key); only a fake provider and the fallback were exercised.
* The editor and library UIs were server-rendered, type-checked, linted and built, but **not exercised in a browser** (none available).
