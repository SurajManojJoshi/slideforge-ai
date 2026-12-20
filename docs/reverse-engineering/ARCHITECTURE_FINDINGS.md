# Architecture findings & application audit

Audit of the actual SlideForge codebase before this increment, followed by the changes made. Everything marked [V-CODE]
was read from this repository; [V-RUN] was executed.

## 1. Three-layer split — confirmed and enforced

The blueprint recommends Content / Design / Rendering separation. SlideForge already follows it, and the new outline
stage strengthens the boundary:

| Layer | Module(s) | Responsibility | Forbidden |
| --- | --- | --- | --- |
| **Content** | `lib/generate/blueprint.ts`, `lib/generate/profiles.ts`, `lib/generate/evidence.ts`, `lib/generate/outline.ts`, `lib/ai/deck-writer.ts`, `lib/documents/extract.ts` | brief, evidence, narrative, outline, copy, notes, citations | must never emit coordinates, colours or font sizes |
| **Design** | `lib/themes.ts`, `lib/layouts.ts`, `SlideCanvas.tsx` | tokens, layout selection, type scale, spacing, chart palette | must never invent facts or numbers |
| **Rendering** | `lib/pptx/build.ts`, `lib/pptx/validate.ts`, `lib/export.ts` | native OOXML, archive verification | must never call a model |

The model provider (`lib/ai/gemini.ts`) is injected at exactly one seam: it may rewrite *wording* inside an
already-decided structure. It never decides layout, position, order, numbers or citations. [V-CODE]

## 2. Pipeline stages (implemented)

`lib/pipeline.ts` [V-CODE] runs, in order: Intent Analyst → Research Analyst → **Outline Approver** (new) → Storyline
Architect → Content Writer (optional Gemini) → Visual Designer → Diagram/Data Specialist → Quality Reviewer → Visual
Inspector → PowerPoint Engineer → Final Delivery Manager. Each stage writes a `generation_runs` row with real timing and
status (`complete` / `failed` / `skipped`) surfaced in the editor's QA panel. There are no synthetic percentages.

New: `POST /api/projects/plan` computes the deterministic outline **without any model call**, persists it on
`projects.plannedOutline`, and returns it for human approval. `POST /api/projects/:id/generate` accepts the approved
outline; `applyApprovedOutline` then reorders, retitles, removes or appends slides while preserving each beat's
generated content and evidence. [V-CODE][V-RUN] T11

## 3. Persistence model [V-CODE]

`projects` (brief, theme, tokens, engine, model, status, stage, planned outline, validation, quality score) ·
`slides` (position, layout, title, eyebrow, purpose, notes, typed `content` JSON, `sources`, origin, locked) ·
`documents` (kind, bytes, chars, page count, chunk count, warnings, OCR flag, extracted text, metadata with chunks +
numeric series + headings) · `presentation_exports` (filename, bytes, slide count, engine, base64 payload, validation
snapshot) · `generation_runs` · `revisions`.

Design consequence: the **slide JSON spec is the single source of truth** for canvas preview, editor and PPTX export.
That is what makes "regenerate one slide" and "switch theme without touching content" safe.

## 4. Findings table

| Finding | Severity | Action |
| --- | --- | --- |
| Outline could only be reviewed after paying for full generation | High (product) | Added plan → approve → generate; Gemini is not called during planning [V-RUN] T11 |
| Duplicate-slide detection compared titles, producing false positives when every slide names the deck subject | Medium | Switched to supporting-content similarity [V-RUN] T06 |
| A repair that only truncated an over-long title was not counted as a change, wasting repair passes | Medium | Repair now reports title changes [V-CODE] |
| Extracted metadata key `numericSeries` (a count) overwrote the series array and crashed grounded generation | High | Renamed counters, canonical keys spread last, repository reader type-guards arrays |
| Accent colours in three themes failed 3:1 contrast on their backgrounds | Medium | Retuned tokens; test T07 now asserts body **and** accent contrast across all 12 themes |
| Grounded decks could lose their measured chart to the slide budget | High | Evidence beats prioritised in the planner [V-RUN] T03 |
| CSV series were titled "CSV · …" instead of using the real filename | Low | Series naming uses the sanitised filename |
| No presenter experience, only a preview modal | Medium | Added `/present/[id]` keyboard presenter mode [V-CODE] |
| `next.config.ts` lacked server externals for native-ish packages | Medium (risk) | `serverExternalPackages` for unpdf/mammoth/xlsx/pptxgenjs/jszip; verified by a clean production build |

## 5. Technical risks (open)

1. **No pixel rendering.** LibreOffice absent ⇒ geometric + archive validation only. Mitigation: the capability probe
   reports it in the UI and T13 records *skipped*, never *passed*. Install LibreOffice to enable real raster QA.
2. **Gemini path unexercised.** Provider code exists with retries/timeouts/schema checks, but no credential here. The
   deterministic engine is the production path until a key is configured; the UI labels which engine produced the deck.
3. **Uploads are in-memory.** 15 MB cap; no filesystem writes, so no traversal surface, but large decks of documents
   will be memory-bound. Next step: streaming extraction + object storage with retention policy.
4. **Single tenant.** No auth. Do not deploy with confidential material until identity and per-user isolation exist.
5. **JSON `content` is schema-validated by types, not runtime zod.** Acceptable for server-built content; must add a
   zod union per layout before accepting arbitrary client-authored JSON.

## 6. What was deliberately *not* rebuilt

Working components (theme token system, 25-layout registry, PPTX builder, archive validator, bounded repair loop,
autosave editor) were preserved. The increment added capability at the edges (planning, presenting) instead of a rewrite,
per the rule "do not replace working components without a clear engineering reason".
