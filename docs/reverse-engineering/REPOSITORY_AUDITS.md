# Repository audits

> **Correction (2026-11-01):** the entries for `tomoro-ai/ppt-master-tomoro` and `veasion/AiPPT` below are *not* the repositories requested (`hugohe3/ppt-master`, MIT, and `LRriver/AIPPT`, Apache-2.0), and reveal.js was never audited. See [AUDIT_ADDENDUM_2026-11-01.md](AUDIT_ADDENDUM_2026-11-01.md).

Method: GitHub REST API metadata (license, activity, primary language), default-branch tree listing, and README
heading extraction, executed on the audit date. **No repository was cloned, built or executed here.** Source paths and
symbols are therefore recorded only where they were observed in API responses; anything deeper is labelled **[U]**.

## Presenton — `presenton/presenton`

| Field | Value |
| --- | --- |
| License | **Apache-2.0** [V-API] |
| Language / activity | TypeScript · pushed 2026-10-28 · not archived [V-API] |
| Stated purpose | "Open-Source AI Presentation Generator and API (Gamma, Canva, Beautiful AI, Decktopus, Presentations AI Alternative)" [V-API] |

**Observed structure** [V-API] (default-branch contents): `.do/`, `.github/`, `Dockerfile`, `Dockerfile.dev`, `LICENSE`,
`NOTICE`, `README.md`, `VISION.md`, `docker-compose.yml`, `docs/`, `electron/`, `layouts.json`, `nginx.conf`,
`package.json`, `package-lock.json`, `scripts/`, **`servers/`**, `templates/`, `test_server.py`, `test-local.sh`.
`servers/` contains **`fastapi/`** and **`nextjs/`**.

**Readme headings** [V-API]: Features · In-Built AI Presentation Templates for PowerPoint · Presenton Desktop ·
Presenton Cloud · Presenton Enterprise · Running Presenton · Deployment Configurations · Generate Presentation via API ·
Roadmap.

**Source artefacts inspected this pass** [V-API / V-CODE-equivalent, fetched via `raw.githubusercontent.com`]

- `layouts.json` — layouts are a **component tree**, not a template string. Observed shape:
  `{ "layouts": { "layouts": [ { "id": "business_proposal_cover_layout", "description": "Dark business proposal cover
  with full-bleed building photo, dotted corner overlays…", "components": [ { "id": "background_component",
  "position": { "x": 0, "y": 0 }, "size": { … } } ] } ] } }`.
  ⇒ Confirms the object-spec → renderer pattern: even decorative “layouts” are described as positioned components.
  SlideForge reaches the same separation with `SlideContent` + a layout registry + one renderer.
- `servers/fastapi/` contains `alembic/` (real migrations), `services/`, `tests/`, `mcp_server.py`, `openai_spec.json`,
  `static/`, `templates/` — i.e. a server with persistence, API spec and an MCP surface, not a script.
- `servers/fastapi/services/` module names observed: `documents_loader.py`, `office_document_service.py`,
  `document_conversion_service.py`, **`score_based_chunker.py`**, `export_task_service.py`, `async_tasks.py`,
  `image_generation_service.py`, `icon_finder_service.py`, `provider_settings.py`, `liteparse_service.py`,
  `webhook_service.py`, `presenton_cloud*.py`.
  ⇒ Independent confirmation of two ideas SlideForge implements: **score-based chunking** (`lib/generate/evidence.ts`
  scores extracts against topic keywords) and **async export tasks** (SlideForge stores validated exports and serves
  them from `/api/projects/:id/export/:exportId`).
- `templates/` contains 16 named theme packs: `civic, dynamic, editorial, executive, general, horizon, landmark, modern,
  momentum, mosaic, nova, pulse, signal, standard, swift, verdant`.
  ⇒ Their design systems are **data packs**, not code branches. SlideForge's 12 theme token objects follow the same
  principle; the counts differ because the token shape differs.

**Not investigated:** their prompt templates, chart builders and PPTX reconstruction internals (would require cloning and
reading a large Python codebase; not done here). No code was copied, and their assets are not used.

**What this evidence supports**
- [V-API] A split architecture: FastAPI generation service + Next.js front end, deployed together via Docker and
  optionally packaged as a desktop app. SlideForge reaches the same separation with Next.js route handlers + server
  modules, which is the correct adaptation for this runtime.
- [V-API] Layouts live in data (`layouts.json`) and visual templates in `templates/` — i.e. a **data-driven layout
  registry**, which SlideForge mirrors in `src/lib/layouts.ts` (25 archetypes) rather than hardcoding each slide.
- [D-DOC] Prompt/document/design inputs and PPTX/PDF/PNG outputs, plus an HTTP API.

**Do not copy**: their templates/assets (Apache-2.0 requires NOTICE attribution), or their FastAPI service. SlideForge
implements its own token system, renderer and exporter.

**Lesson adopted:** separate *layout data* from *rendering code*; expose generation as an API, not just a UI.

## PPT Master — `tomoro-ai/ppt-master-tomoro`

| Field | Value |
| --- | --- |
| License | **MIT** [V-API] |
| Language / activity | `language: null` (no dominant language reported) · pushed 2026-07-29 · 0 stars [V-API] |
| Stated purpose | "AI turns documents or topics into real, native PowerPoint decks—with native shapes, transitions and animations, data-backed charts and tables on demand" [V-API] |

**Caveat** [V-API]: zero stars, no dominant language and a very recent push. This looks like a low-visibility or
placeholder publication. **No source files were inspected**, so claims about its slide-master or chart implementation
are **[U]** and were *not* used to justify any SlideForge design decision.

**Lesson adopted regardless:** the *objective* — native shapes/charts/tables rather than full-slide screenshots — is
exactly what SlideForge's exporter does [V-RUN] T08 plus the archive check that rejects image-only decks (no
`<a:t>` text runs ⇒ validation failure).

## PPTAgent — `icip-cas/PPTAgent`

| Field | Value |
| --- | --- |
| License | **MIT** [V-API] |
| Language / activity | Python · 5,168 stars · pushed 2026-10-26 · topics include `agent`, `mcp`, `presentation` [V-API] |
| Stated purpose | "An Agentic Framework for Reflective PowerPoint Generation" [V-API] |

**Observed structure** [V-API]: `.github/`, `AGENTS.md`, `CLAUDE.md`, `LICENSE`, `README.md`, **`resource/`**,
**`skills/`**, pre-commit config. README headings: News · Install PPTAgent Skill · Install the runtime · Register with
your coding agent · Quick Start with Atria Dawn Preview · **Set up text-mode visual review** · Launch your coding agent ·
Create your first presentation · Citation.

**What this evidence supports**
- [V-API] The current distribution is packaged as an agent **skill** installed into a coding agent, with a separate
  runtime — not a monolithic web app. Their "reflective generation" idea is therefore exercised through a review loop.
- [D-DOC] "Text-mode visual review" indicates the project inspects a *rendered* artifact and feeds observations back.
  SlideForge implements the same generate→review→repair→re-export loop deterministically [V-RUN] T06/T10, and stops
  short of claiming pixel review when LibreOffice is absent [V-RUN] T13.

**Lesson adopted:** the feedback loop is the product. **Not adopted:** Python agent framework and MCP registration —
out of scope for a Next.js runtime, and unnecessary for the deterministic checks that actually caught defects.

**Follow-up inspected** [V-API]: `skills/` contains exactly one package (`pptagent`), consistent with the README's
“install the skill into your coding agent” distribution model. There is no web application in the repository root, which
means the blueprint's assumption of a full-stack generation service does **not** hold for PPTAgent at this revision.

## Native JSON-spec generator — `ianustec/openwebui-generate-slides`

| Field | Value |
| --- | --- |
| License | **MIT** [V-API] |
| Size | **7,528-line `generate_slides.py`** [V-API fetch] |
| Stars / activity | 67★ · pushed within the last year [V-API] |

**Symbols observed by reading the fetched source** (not copied):

- `_LAYOUT_ALIASES: dict[str, str]` + `_resolve_layout(slide)` ⇒ accepts model-emitted layout names and maps them to
  canonical renderers instead of failing. **Adopted as a follow-up idea** for SlideForge's outline/JSON ingestion.
- `_DIAGRAM_LAYOUTS = ("funnel", "pyramid", "cycle", "venn", "quadrant", …)` ⇒ diagram layouts are a declared family.
- `_resolve_theme(spec, slides)`, `_pick_palette_name(requested, title, slides)` ⇒ theme resolution is deterministic and
  has a fallback ladder.
- `_luminance`, `_rgb`, `_on(bg)`, `_mix`, `_darken`, `_lighten` ⇒ deterministic contrast maths to pick legible “on”
  colours. SlideForge independently implements `contrastRatio`/`relativeLuminance` and asserts ≥4.5:1 body / 3:1 accent
  across all themes in test **T07**.
- `_md_runs`, `_clean_bullet`, `_strip_md`, `_harvest_bullets` ⇒ markdown→text normalisation before rendering.
- `examples/` includes **`golden/`**, **`fixtures/`**, `check_baseline.py`, `clone_template_fixture.py`, `deck.json`,
  `edit_presentation_smoke.py`, `generate_slides_async_smoke.py` ⇒ they maintain a **golden-file template regression
  suite**. This directly informed SlideForge's new **Template Test Laboratory** (`src/lib/lab.ts`, test **T14**,
  `POST /api/system/template-lab`), implemented independently from fixtures generated in code.
- `_GEOMETRY` constants for LAYOUT_WIDE 16:9 ⇒ same canvas assumption as SlideForge (13.333 × 7.5 in).

**Why this matters:** this is the strongest direct precedent for the blueprint's “AI emits a JSON slide spec; deterministic
code renders native PowerPoint” recommendation, and it is MIT, so the *pattern* is safe to adopt. The 7.5k-line single
file also demonstrates the maintenance risk SlideForge avoids by splitting content/design/render into modules.

## Slidev — `slidevjs/slidev`

| Field | Value |
| --- | --- |
| License | **MIT** [V-API] |
| Language / activity | TypeScript · 49,258 stars · pushed 2026-10-23 · topics `markdown`, `vite`, `vue` [V-API] |
| Stated purpose | "Presentation Slides for Developers" [V-API] — authoring framework, **not** an AI generator |

**What this evidence supports:** separation of content from presentation, creator-first presentation mode, keyboard
navigation, presenter notes. SlideForge adopted the *presenter experience* (`/present/[id]`: arrow/space/Home/End, `N`
notes, `O` thumbnails, `F` fullscreen, timer, progress) while keeping JSON slide specs instead of Markdown [V-RUN].

## PptxGenJS — `gitbrent/PptxGenJS`

| Field | Value |
| --- | --- |
| License | **MIT** [V-API] |
| Language / activity | TypeScript · 6,329 stars · pushed 2025-11-28 [V-API] |
| Stated purpose | "Build PowerPoint presentations with JavaScript. Works with Node, React, web browsers" [V-API] |

**Verified in this project** [V-CODE]: dependency installed; `types/index.d.ts` inspected for `addTable`, `addChart`,
`addNotes`, `ChartType`, `IChartOpts.barDir`, `chartColors`, category/axis label options. Used for every export
[V-RUN] T08. This is the one library where the blueprint's recommendation ("use a library for the output layer rather
than reinventing OOXML") was followed directly — with an independent JSZip validation layer on top, because a builder's
own success report is not evidence.

## Additional projects discovered during the audit [V-API]

| Repository | License | Note | Relevance |
| --- | --- | --- | --- |
| `pipipi-pikachu/PPTist` | **AGPL-3.0** | 9,438★ Vue online presentation app replicating PowerPoint editing | Best public reference for an **object editor/layers**; AGPL means **read-only study**, no code reuse |
| `veasion/AiPPT` | GPL-3.0 | 1,915★ topic/file/URL → PPT with native charts and custom templates | Confirms multi-source input demand; GPL blocks code reuse |
| `YOOTeam/OpenPPT` | GPL-3.0 | 1,099★ AIPPT online editor based on ChatPPT | Confirms outline-editor + document-editing workflow |
| `ianustec/openwebui-generate-slides` | **MIT** | JSON spec in → native charts/icons/layouts out | Direct precedent for SlideForge's JSON-spec → deterministic renderer [V-RUN] T08 |

## Licensing position for SlideForge

- SlideForge contains **no copied third-party source, templates, themes or assets**.
- Runtime dependencies: pptxgenjs (MIT), unpdf (MIT), mammoth (BSD-2-Clause), xlsx (Apache-2.0), jszip (MIT/GPL dual),
  zod (MIT) — see `REFERENCES_AND_LICENSES.md`.
- AGPL/GPL projects (PPTist, AiPPT, OpenPPT) must remain study-only. If SlideForge ever adds a canvas editor, it will be
  an original implementation; a shared-object model is the requirement, not shared code.
