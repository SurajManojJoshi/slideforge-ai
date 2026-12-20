# Feature comparison & attribution

## Verification status of the third-party columns

The comparison below records **publicly documented capabilities** of the referenced open-source projects. They were
**not** cloned or executed in this runtime, so their column must be read as *documented / inferred*, never as a
verified benchmark. No code, templates, themes or assets were copied into SlideForge; only architectural ideas
(planning-first generation, document grounding, native deck generation, render/validate feedback loops) were used as
inspiration. All licenses remain with their authors.

| Capability | PPT Master (tomoro-ai) | Presenton | PPTAgent (ICIP-CAS) | Slidev | SmartSlideAI | SlideForge (executed) |
| --- | --- | --- | --- | --- | --- | --- |
| Primary purpose | Documentation-to-deck generation | Self-hosted AI presentation generator | Research-grade agentic PowerPoint generation | Developer slide authoring (Markdown/Vue) | LLM-assisted slide drafting | Presentation engineering studio |
| Planning stage | Reported outline generation | Reported outline/template selection | Agent workflow with editing actions | Manual authoring | LLM outline | **Deterministic narrative architect + 6 domain profiles (verified)** |
| Document input | Reported document ingestion | Reported document ingestion | Presentation exemplar analysis | Manual | Varies | **PDF/DOCX/PPTX/XLSX/CSV/MD/TXT with chunking + locators (verified)** |
| Editable PPTX output | Reported | Reported `.pptx` export | Uses `python-pptx`-style generation | Add-on export | Varies | **`pptxgenjs` native shapes/tables/charts/notes (verified, archive-checked)** |
| Layout/visual QA | Reported focus on design fidelity | Reported template-driven design | Uses rendering for evaluation | Browser preview | Not documented | **Geometry, density, contrast, duplicates, provenance + bounded repair (verified)** |
| Render-based inspection | Renderer dependent | Renderer dependent | Rendering-based evaluation approach | Browser only | Not documented | **Renderer probed at runtime; honestly reports absence (T12 skipped)** |
| Grounded citations | Not verified | Provider dependent | Not verified | N/A | Not verified | **Real file names + page/slide/sheet locators; no invented URLs (verified)** |
| Provider abstraction | Not verified | Multiple providers reported | LLM provider configured in research code | N/A | OpenAI-centric | **Gemini REST provider behind an interface with retries/timeouts/schema checks** |
| Self-hosted runtime | Python | Docker/Node | Python research stack | Node/Vite | Node | **Next.js + embedded PGlite (or optional PostgreSQL), no containers required** |
| Live test suite in-repo | Not verified | Not verified | Research evaluation scripts | Unit tests | Not verified | **12-test suite executed via `POST /api/system/diagnostics` or `npm run diagnostics`** |

## Notes on specific projects

- **PPT Master** — repositories under this name describe AI-driven document-to-deck generation with an emphasis on
  design quality. Public documentation is limited; capabilities above marked *reported* should be re-verified against
  the exact revision before relying on them.
- **Presenton** — an actively maintained, self-hosted presentation generator with template-based rendering and
  multi-provider model support. SlideForge adopts the template/design-system idea but implements its own token model and
  renderer rather than importing Presenton templates.
- **PPTAgent** — a research system for agentic PowerPoint generation and editing, typically evaluated with rendered
  deck comparisons. SlideForge adopts the "generate → evaluate → refine" loop, but replaces model-driven geometry with
  deterministic layout rules.
- **Slidev** — a developer-first Markdown/Vue slide framework, not an AI generator. Useful model for authoring
  ergonomics; SlideForge uses structured JSON specs instead of Markdown.
- **SmartSlideAI** — a smaller AI slide drafting project. Its lightweight UX informed the brief-first creation flow.

## Attribution

- Native PPTX generation: [`pptxgenjs`](https://github.com/gitbrent/PptxGenJS) (MIT).
- PDF text extraction: [`unpdf`](https://github.com/unjs/unpdf) (MIT).
- DOCX extraction: [`mammoth`](https://github.com/mwilliamson/mammoth.js) (BSD-2-Clause).
- XLSX/CSV parsing: [`xlsx`](https://github.com/SheetJS/sheetjs) (Apache-2.0).
- ZIP/OOXML inspection: [`jszip`](https://github.com/Stuk/jszip) (MIT/GPL dual).
- Schema validation: [`zod`](https://github.com/colinhacks/zod) (MIT).
- Optional OCR: `tesseract.js`.

No third-party presentation templates, themes or generated assets were copied. Reports were not verified by running the
referenced repositories in this environment, and this document says so rather than implying otherwise.
