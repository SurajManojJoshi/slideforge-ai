# Competitive feature matrix (functional study)

Method: publicly documented behaviour of commercial products and public repositories. **No private source code was
accessed, no access controls bypassed, no proprietary assets or protected designs copied.** Every SlideForge column
reflects code in this repository; statuses are **[shipped]**, **[shipped, untested against live provider]**,
**[partial]**, **[not implemented]**.

## A. Product behaviour → what SlideForge does

| Area | Public behaviour studied | Product | SlideForge status |
| --- | --- | --- | --- |
| Prompt → deck | Topic-to-presentation with an editable structure | Gamma | **[shipped]** deterministic planner + optional model rewrite inside a fixed structure |
| Outline approval | Approve/edit the storyline before full generation | Gamma, AIPPT | **[shipped]** `POST /api/projects/plan` → editable outline → generate (no model spend while planning) |
| Per-slide regeneration | Rework one slide without rebuilding the deck | Gamma, AIPPT | **[shipped]** per-slide regenerate + 11-command editor with explicit scopes |
| Content-aware layouts | Comparison→compare, process→flow, stats→metrics | Beautiful.ai | **[shipped]** 25 archetypes selected by content shape + evidence availability |
| Measured text fitting | Text never clips regardless of length/language | Beautiful.ai, PowerPoint | **[shipped]** binary-search fitting to an 8.5pt floor, shared by canvas and exporter (T23) |
| Rendered-slide QA | Quality judged on the rendered slide, not the model | Beautiful.ai, PowerPoint | **[shipped]** 1280px raster from export geometry + collision/overflow/structure rules (T24) |
| Template discovery | Search, filters, previews, favourites | Canva, Gamma | **[shipped]** 33 systems, 10 categories, filters, favourites, 4-slide preview |
| Theme without content loss | Restyle a deck, keep the words | Canva, Gamma | **[shipped]** template swap touches tokens only |
| Thumbnails + notes + presenter | Slide navigator, speaker notes, presentation mode | PowerPoint, Figma Slides, Slidev | **[shipped]** |
| Native PPTX export | Editable shapes/tables/charts, notes preserved | PowerPoint, PptxGenJS | **[shipped]** pptxgenjs + independent OOXML archive validation |
| Source-grounded generation | Ground claims in supplied material, show provenance | Gamma, research tools | **[shipped]** context store, locators, coverage report |
| Citations | Real, verifiable references | research tools | **[partial]** document locators only; **live web research not implemented** (no provider configured — nothing is fabricated) |
| Object-level canvas editing | Select/drag/resize/align/layer objects | Figma Slides, PowerPoint | **[not implemented]** structured per-layout editing exists; freeform objects remain roadmap |
| Collaboration / sharing | Comments, live sharing links | Pitch, Figma | **[not implemented]** single-tenant |
| Version history | Restore a previous deck state | PowerPoint, AIPPT | **[shipped]** full slide snapshots + reversible restore |
| Brand kits | Reusable brand profiles | Canva | **[shipped]** save/apply/delete theme-token kits |
| Project management | Recent decks, duplicate, rename, export history | Pitch, PowerPoint | **[shipped]** duplicate/rename/delete + export history with download |
| Speaker notes | Talk track per slide | PowerPoint | **[shipped]** generated and editable |
| Accessibility | Contrast and legibility guarantees | PowerPoint | **[partial]** WCAG AA body contrast asserted for all 33 themes; no screen-reader audit |
| Responsive UI | Works on mobile | all | **[shipped]** three-pane studio collapses to a bottom sheet; home/gallery mobile-first |

## B. Implementation notes required by the brief

**Shared slide representation.** The single most important compatibility requirement is that editor, layout engine and
exporter agree. SlideForge enforces this by construction: the exported layout functions are the *only* layout code, and
`recordSlideGeometry` re-executes them with stub pptx objects to produce the validated geometry (see
`docs/RENDERED_SLIDE_QA.md`). There is no second layout model to drift.

**Layout selection** stays deterministic and evidence-aware; the model never computes coordinates.

**Open-source evaluation** (licences verified via GitHub API, see `REPOSITORY_AUDITS.md`): Presenton (Apache-2.0) —
data-driven layouts, score-based chunking, async export patterns; PptxGenJS (MIT) — the output layer actually used;
PPTAgent (MIT) — reflective generate/review loop; Slidev (MIT) — presenter UX; PPTist/AiPPT/OpenPPT (AGPL/GPL) —
study-only, no code reused. Nothing was merged wholesale.

**Product-management additions in this increment**

| Feature | API | Behaviour |
| --- | --- | --- |
| Duplicate deck | `POST /api/projects/:id/duplicate` | Copies project, ordered slides and (by default) project knowledge so deleting a copy cannot mutate the original |
| Rename deck | `POST /api/projects/:id/rename` | Validates title, records a revision entry |
| Delete deck | `DELETE /api/projects/:id` (existing) | Cascade removes slides, sources and exports |
| Export history | `GET /api/projects/:id` → `exports[]` | Stored artifacts re-downloadable; each carries its validation snapshot |

## C. Deliberate non-goals

Object canvas with drag/resize/layers, real-time collaboration, PPTX master preservation, live web research, and
multi-user auth. Each needs weeks of work; shipping a convincing-looking imitation would break the project's rule that no
control may be decorative.
