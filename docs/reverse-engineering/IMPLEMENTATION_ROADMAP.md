# Implementation roadmap

Status vocabulary: **Shipped & verified** (executed here), **Shipped** (code present, verified by build/typecheck),
**Proposed**, **Blocked** (external dependency). Every claim below maps to a test in `QUALITY_ASSURANCE_PLAN.md`.

## Increment 1 — this turn

| Change | Status | Verification |
| --- | --- | --- |
| Outline plan stage (`POST /api/projects/plan`) with no model spend | Shipped & verified | T11, live API |
| Human outline approval → retitle / reorder / remove / append, applied before generation | Shipped & verified | T11 asserts order, dropped count, retitle propagated into content |
| Two-step creation UX (brief → outline review → generation) | Shipped | production build + manual API flow |
| Presenter route `/present/[id]`: arrows/space/Home/End, `N` notes, `O` thumbnails, `F` fullscreen, timer, progress, sources | Shipped | build + typecheck; no automated browser test yet (stated) |
| Presenter entry points from toolbar and preview overlay | Shipped | build |
| Deterministic accents fixed for 3 themes; test now enforces accent contrast | Shipped & verified | T07 |
| Content-based duplicate detection; repair counts title-only fixes | Shipped & verified | T06/T10 |
| Extraction metadata collision fixed (crashed grounded seeds) | Shipped & verified | seed run + T03/T04 |
| Eight reverse-engineering documents with evidence labels | Shipped | this folder |

## Increment 3 — template library (delivered)

| Change | Status | Verification |
| --- | --- | --- |
| 21 new original template systems (33 total) with visual signatures, 10 categories | Shipped & verified | T07 (contrast), T14 (rendering), T16 (registry) |
| Gallery with search/filters/favourites/recents/previews/apply-in-place | Shipped | `/templates`, build |
| Deterministic smart template matching in the creation form and gallery | Shipped & verified | T16 |
| Template stress laboratory (long titles, dense tables, 10-point charts, multilingual) | Shipped & verified | T17: valid archives, 0 fallbacks, 60 issues detected |
| Licence research + sourcing rules + user-template import process | Documented | `docs/templates/` |
| Cover/accent/table signature variants mirrored in canvas and PPTX | Shipped & verified | T14/T17 archive checks |

## Increment 2 — design quality (partially delivered)

| Change | Status | Verification |
| --- | --- | --- |
| **Template Test Laboratory** — every registered layout × every theme built to real PPTX, archive re-opened, builder fallbacks treated as failures | Shipped & verified | T14: 12 themes × 25 layouts = 300 native slides, 0 fallbacks, all archives valid; console at `/system` |
| **Version history** with full slide snapshots, automatic post-generation snapshot, reversible restore (pre-restore snapshot auto-taken), bounded ring of 20 | Shipped | build + API; restore path exercised in production smoke test |
| **Brand kits** — save the current deck's theme tokens as a reusable profile, apply to any deck, delete | Shipped | build + production API test |
| **Generate / Transform / Research** entry points on the creation page, with honest capability copy per mode | Shipped | build + manual flow |
| Deeper repository audit using fetched source artefacts (Presenton `layouts.json`, FastAPI service modules; openwebui symbol-level read) | Documented | `REPOSITORY_AUDITS.md`, evidence-labelled |

### Remaining in Increment 2



1. **Measured text fitting** (`estimateTextHeight` → binary search; shared by canvas + PPTX). Acceptance: a 120-char
   title and 4×26-word bullets fit without truncation at every theme's type scale.
2. **Golden template laboratory**: 25 layouts × 12 themes fixtures → export → archive assertions; PNG baselines once a
   renderer is available. Acceptance: zero regressions across themes; failures named by layout/theme.
3. **Safe-area contract** in the layout registry, asserted by QA.
4. **Optional LibreOffice QA**: detect → convert → PNG → boundary/blank checks; vision review strictly opt-in.

## Increment 3 — editing depth

1. `SlideObject[]` projection per layout (pure function), stored beside `content`; inspector writes objects first.
2. Canvas selection, drag, resize with grid/guide snapping; layer panel; multi-select align/distribute/equal-size.
3. Deterministic command grammar for conversational edits (`align`, `distribute`, `equal-size`, `set-token`, `shorten`),
   with Gemini only mapping free text → validated command JSON, previewed as a diff.
4. Version history: full snapshot ring per project + restore, plus per-slide history.
5. PPTX transformation: preserve-design vs restyle modes.

## Increment 4 — document intelligence

1. Streaming extraction + object storage with retention/cleanup; per-user isolation.
2. OCR pipeline (optional `tesseract.js`) with page images and confidence reporting.
3. Retrieval: embedding-free query scoring today; add hybrid retrieval only for very large corpora, with provenance
   preserved end to end.
4. Contradiction workflow: resolve/annotate UI rather than a static warning table.
5. Live research **blocked**: requires an approved search provider and an explicit "no live research" badge when absent
   (already shown). Citations must always resolve to a retrieved source.

## Increment 5 — studio

Brand profiles, template gallery with categories/filters, collaboration/comments, export history analytics, and
additional outputs (PDF via renderer, PNG, web-share link).

## Sequencing rationale

Generation correctness and native export are the product's core promise, so they were finished and tested first. Design
quality follows because it is cheap, deterministic and directly visible. Object editing is deliberately last among the
editor items: it requires a second model layer and is the largest source of regression risk. Live research stays blocked
until provenance can be guaranteed.
