# AI Image & Diagram Engine

Implements the **native-shape** strategy (Approach B from the brief) plus a real image asset pipeline.
Licences verified via GitHub API: Mermaid (MIT), React Flow / xyflow (MIT), PptxGenJS (MIT), Excalidraw (MIT),
Openverse (API, per-image licences).

## 1. Repository audit before this change

Existing and reused: slide model + 25-layout registry, theme tokens, PPTX builder and archive validator, geometric +
raster render QA (`recordSlideGeometry`), context store, template registry, editor, version history.
Gaps closed here: no diagram model, no diagram export, no image assets (only labelled placeholders), no image search.

## 2. Diagram engine — what was built

**Shared model** (`src/lib/visuals/diagram.ts`): a zod-validated, versioned `DiagramSpec`
(`version`, `type`, `title`, `nodes[]`, `edges[]`, `caption`, `source`) supporting 12 diagram types
(flowchart, architecture, process, timeline, mindmap, comparison, hierarchy, cycle, funnel, roadmap, data-flow,
before-after). Nodes carry id, label, detail, shape, tone, column, row; edges carry source, target, label, style.

**One model, two renderers.** `layoutDiagram()` computes positions, measured label wrapping, font sizes, connector
anchors and collision warnings deterministically. The **browser canvas** renders it as SVG from that layout; the
**PPTX builder** renders the *same* layout as native shapes:

- node → `addShape(roundRect | ellipse | diamond)` + a real text frame,
- connector → a real line with `endArrowType: "triangle"` (dashes preserved),
- labels → real text runs,
- both sides are recorded into the render-QA geometry, so validation sees diagrams too.

**Verified native editability** (T25): a 4-node diagram exports as **26 native shapes, 3 arrow connectors, 8 text runs**
inside a valid OOXML archive — not an image.

**Text → diagram.** A deterministic parser accepts the Mermaid syntax subset that covers the common cases:
`flowchart/graph` with `-->` edges, node labels/`(ellipse)`/`{diamond}` shapes, edge labels `-->|approved|`,
`sequenceDiagram` (participants + `->>` arrows), `timeline`, `mindmap` (indentation-based). Invalid input returns `null`
and the API responds 422 — nothing is guessed. `diagramToMermaid()` serialises back so diagrams remain portable and
reviewable.

**Content → diagram.** `diagramFromContent()` derives a process, timeline, architecture or hierarchy diagram from a
slide's own steps/tiers/hierarchy/timeline. Exposed as “Build from this slide's content”.

**Not claimed:** full Mermaid rendering. Mermaid itself needs a browser DOM; wiring `@mermaid-js/mermaid-cli` (Puppeteer)
would add a headless Chrome dependency to every deploy. The subset above parses server-side with no such dependency, and
anything outside it is rejected honestly rather than rendered wrong.

## 3. Image engine — what was built

| Capability | Status | Detail |
| --- | --- | --- |
| Upload | **shipped** | PNG/JPEG/WebP/GIF/SVG, 4MB cap, MIME + decode validation via `sharp` |
| Licensed search | **shipped** | Openverse proxy (`/api/assets/search`), orientation filter, licence + creator returned per hit |
| Import from search | **shipped** | server-side fetch (https only, size/type checked), attribution and licence stored with the asset |
| Insert / replace / remove | **shipped** | writes `content.image.assetId`, persists to the slide model |
| Aspect ratio + fit | **shipped** | orientation recorded (landscape/portrait/square), `cover`/`contain` |
| Smart placement | **shipped** | a bullets/content slide with an image reserves a **330px visual column first**, then fits text into the remainder (58% text / 42% visual) in both canvas and PPTX |
| Embedding in PPTX | **shipped** | bytes resolved at export time → `addImage({ data })`; **T26** verifies `<p:pic>` + `r:embed` and a real media part |
| Attribution | **shipped** | credit + licence stored and rendered on the slide |
| Placeholder fallback | **shipped** | a slide with no image renders a labelled slot, never a broken picture |
| Cropping / focal point | **not implemented** | fit modes only; interactive crop remains roadmap |
| Image generation provider | **not implemented** | deliberately deferred; no GPU dependency in the core path |

## 4. Where images and diagrams appear in the UI

Studio → **Assets** tab: upload, thumbnail grid, Openverse search with licence badges, insert/replace/remove, and the
diagram builder (from content or from a Mermaid-style definition). All copy states plainly which parts are native shapes
versus embedded pictures.

## 5. Tests actually executed

```
T25 Diagram model: parse, validate, deterministic layout, native PPTX shapes
    4 nodes → 26 native shapes, 3 arrow connectors, 8 text runs; sequence/timeline/mindmap parsers OK; layout collision-free
T26 Image assets: validation, embedding and aspect-ratio handling
    2 embedded media part(s), <p:pic> + r:embed verified, placeholder fallback intact
Full suite: 24 passed, 0 failed, 2 skipped
```

T25 also asserts: schema validation, rejection of non-diagram text, edge-label preservation, no two nodes at the same
position, and every node inside the diagram area. T26 asserts: an image is embedded as media (not a link), slide 2 still
renders a placeholder, and fixture dimensions are honoured.

## 6. Defects found while building this

| Finding | Resolution |
| --- | --- |
| Arrow assertion looked for `endArrowType` in XML, but pptxgenjs writes `<a:tailEnd type="triangle"/>` | Test corrected — the export was already native; asserting on the real artefact is what matters |
| Mindmap parser assumed the root was the first non-indented line, so an indented fixture produced zero branches | Root is now the least-indented line, branches strictly deeper |
| Diagrams/images were invisible to render QA | Both now emit recorded geometry (`role: diagram-node` / `image`), and diagram-like layouts are exempted from the row-balance rule |

## 6b. Live verification and the one integration that could not be verified

| Check | Result |
| --- | --- |
| Upload 960×540 PNG | stored, `landscape`, served back over `/api/projects/:id/assets/:assetId` |
| Attach to a slide | persisted to `content.image.assetId` with credit + licence |
| Export with diagram + image | 12 slides, valid archive, **native arrow connectors present**, diagram labels as text runs |
| Invalid diagram definition | **422** — rejected, not guessed |
| Diagram from slide content | produced a `process` diagram from the slide's own steps |
| Openverse search | **could not be verified**: this sandbox blocks the outbound request. The endpoint now returns `unavailable: true` with an explicit message and suggests uploading instead. No image is substituted or invented. |

That last row is the honest status: the provider integration is implemented server-side with licence/creator metadata,
size and MIME validation, but live search results were never retrieved here. It must be re-tested in a deployment with
outbound network access before being described as working.

## 7. Limits (stated, not hidden)

- Native diagram editability covers **nodes, labels and straight connectors**. Curved/orthogonal routing, grouped
  containers and automatic obstacle avoidance are not implemented; complex graph layouts should use an SVG fallback that
  this build does not yet ship.
- No React Flow interactive editor. The stored model is already interactive-ready (positions, ids, styles), but a canvas
  editor with drag/resize/layers is still the separate editor track.
- No Excalidraw drawing mode; no ComfyUI or any local image generation.
- Image search quality and licences depend on Openverse; the UI always shows the licence and never implies unrestricted
  commercial use.
- Image cropping/focal-point selection is not implemented (fit modes only).
- Openverse search is unverified in this environment (egress blocked), as recorded above.
- Images attached to layouts other than `image-focus` and bullet/content slides are stored but not drawn; the Assets panel
  targets the layouts that reserve a visual region.


---

## Increment 2 (this change set)

### Which paths are native/editable and which are pictures

| Source | How it is stored | In PowerPoint | Editable there |
|---|---|---|---|
| Mermaid subset (flowchart/graph, sequenceDiagram, timeline, mindmap) | `content.diagram`, `version: 2`, `render: "native"` | native shapes + arrow connectors | **yes** |
| Content-derived diagrams (steps, tiers, timeline, hierarchy) | same | same | **yes** |
| Diagrams drawn in the editor (manual layout) | same, `layout: "manual"` (x/y/w/h, anchors, waypoints) | same | **yes** |
| Other valid Mermaid (class, state, ER, gantt, …) | `render: "image"`; sanitised SVG in `assets` (`kind: diagram-svg`), Mermaid text in `assets.source_text` and `diagram.mermaidSource` | one 2× PNG picture rendered from the SVG at export | **no — picture** |
| Uploaded / imported photos | `assets` (EXIF stripped on upload) | picture (cropped at export when a crop is set) | picture |

The studio shows "This slide: native editable shapes" or "picture (not editable shapes)"; `POST /api/projects/:id/export`
returns `diagrams: { native: [slide numbers], picture: [slide numbers], notes }`.

### Model v2

`DiagramSpec` version 2 adds optional `x,y,w,h` (in an 800×300 design space), edge `fromSide/toSide/waypoints`, `layout`
(`auto|manual`), `render` (`native|image`), `imageAssetId/imageUrl/mermaidSource`. Every reader goes through `readDiagram` /
`migrateDiagram`; stored v1 data is never rewritten. Limits: **v1 ≤ 14 nodes / 24 edges (unchanged), v2 ≤ 20 nodes / 32 edges / 6
waypoints per edge**. `diagramToMermaid` drops geometry (Mermaid cannot express it).

### Editor

`DiagramEditor` (React Flow, MIT) opens from the Assets panel and is code-split (not in the studio's initial bundle). The
`DiagramSpec` is the only thing persisted, via `POST …/diagram {action:"update-spec"}` (422 on invalid models), debounced 650 ms,
with a revision logged. Keyboard: arrow keys nudge (Shift = 10), Delete, Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z (or Ctrl+Y), Esc closes.
Below 768 px wide it is a read-only preview with a message.

### Pre-existing bugs found and fixed on the way
* Upward/leftward connectors were exported with **negative extents** (`cy="-1701800"`), which is invalid OOXML.
* Ellipses and diamonds were drawn on top of a **square panel** whose corners showed.
* `sizing: cover/contain` was given the box as the image size, so **pictures with a different aspect ratio than their slot were
  stretched**, never cropped.
* Pictures had **no alt text** in the PPTX.
* SVG uploads were stored and served **unsanitised from the app origin** (stored XSS if opened directly).
* URL import had no SSRF guard and buffered whole responses before checking size.
