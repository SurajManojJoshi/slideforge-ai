# Editor plan

## 1. What exists now [V-CODE]

Route `/studio/[id]`, four regions, every control bound to the real model:

| Region | Capability | Persistence path |
| --- | --- | --- |
| Left rail | new deck, recent decks, uploaded documents, exports, slide list | `GET /api/projects`, `/api/documents` |
| Thumbnail column | live thumbnails, selection | in-memory model |
| Canvas | full slide render + speaker notes + source line | in-memory model |
| Right inspector | Content / Design / Sources / QA tabs | see below |
| Toolbar | undo, redo, add, duplicate, delete, ↑, ↓, Generate, Preview, **Present**, Export PPTX | per-action API |

Content editing is **layout-aware**, not a generic textarea: columns/cards/timeline/steps/metrics/findings/chart
data/table rows each get a dedicated editor, and opaque structures (tiers, hierarchy, comparison, code, formula,
references, image) get validated JSON editors that reject invalid input on blur. Autosave is debounced 650 ms to
`PATCH /api/projects/:id/slides/:slideId`; bulk autosave and reorder use `PATCH`/`PUT` on the collection route.

Undo/redo is snapshot-based in the client and replayed through the bulk `updates` API, so it survives a page reload
after the next fetch. Every mutation also writes a `revisions` row (visible in the studio's activity/revision lists).

## 2. Object model vs. freeform canvas

Figma Slides / Canva / PPTist (AGPL-3.0, study-only) all expose a freeform object canvas with layers. SlideForge
deliberately does **not** fake that: pretending to offer object dragging while exporting a different structure would
break the promise that preview equals export.

**Proposed object model (not yet built):**

```ts
type SlideObject =
  | { id: string; kind: "text"; box: Box; text: string; style: TypeToken }
  | { id: string; kind: "shape"; box: Box; shape: "rect" | "roundRect" | "ellipse" | "line"; fill: ColourToken }
  | { id: string; kind: "chart"; box: Box; chart: ChartSpec }
  | { id: string; kind: "table"; box: Box; table: TableSpec }
  | { id: string; kind: "image"; box: Box; assetId: string; sizing: "cover" | "contain" };
type Box = { x: number; y: number; w: number; h: number; z: number }; // 960×540 design space
```

Export mapping is one-to-one: `text → addText`, `shape → addShape`, `chart → addChart`, `table → addTable`,
`image → addImage`. Because boxes are already in the design space used by both renderers, no conversion layer is needed.

**Migration path:** generate a `SlideObject[]` from today's `SlideContent` per layout (pure function), store it alongside
`content`, and let the inspector write to objects first, with `content` derived for backward compatibility. That keeps
existing decks working while enabling drag/select/align/layers later. Do this only when the object editor exists — not
before, to avoid storing a second source of truth.

## 3. Conversational / object editing (proposal)

The blueprint asks for "select three cards and align them". That requires the object model above plus an intent parser.
Proposed design: a small deterministic command grammar first (`align(row|column)`, `distribute`, `equal-size`,
`set-token(primary|accent|body-size)`, `shorten(to N words)`), with Gemini used only to map free text → command JSON,
validated by zod, previewed as a diff before applying. Geometry is computed in code, never by the model.

## 4. Version history (shipped this increment)

`project_versions` stores the **full slide array** per snapshot (layout, title, eyebrow, purpose, notes, content,
sources, origin) with a label, action and engine. Behaviour:

- a snapshot is written automatically after every generation/regeneration;
- users can take named manual snapshots from the **History** tab;
- restore is reversible: a `pre-restore` snapshot is taken before overwriting, then slides are rebuilt in order;
- the ring is bounded to 20 snapshots per project, pruned oldest-first;
- snapshots capture **slides only** — theme/token changes are not part of a version. This is deliberate (a design change
  is not content history) and stated in the UI copy as "full slide snapshots".

APIs: `GET/POST /api/projects/:id/versions`, `POST {action:"restore", versionId}`. The editor's bulk autosave endpoint
remains the path for ordinary edits.

## 5. PPTX import mapping (proposal)

Today a PPTX upload is treated as a text source (slide-by-slide text with locators). True transformation requires:
unzip → per-slide shape tree → map text frames to `SlideContent` (or objects) with position normalisation from EMU to the
960×540 space → user chooses *preserve design* (reuse source colours/fonts as token overrides) or *restyle* (current
behaviour). Preserving masters/animations is explicitly out of scope: it would produce a file we cannot validate.

## 6. Known editor gaps (honest list)

- No freeform drag/resize, no layer panel, no multi-select, no comments/collaboration.
- Theme changes re-render instantly but do not re-run layout QA until the user clicks **Run inspection + repair**.
- Undo history remains per-session for keystrokes; durable checkpoints are the version snapshots (slides only, no theme).
- Adding a slide uses a generic `bullets` placeholder; there is no "insert this layout with sample content" menu yet.
- No image upload/asset library; image slots are labelled placeholders.
