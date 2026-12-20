# Product feature matrix

Evidence classes used throughout these docs:

| Label | Meaning |
| --- | --- |
| **[V-API]** | Verified from a live GitHub REST API response during this audit |
| **[V-CODE]** | Verified by reading files/dependencies present in this repository or its installed packages |
| **[V-RUN]** | Verified by executing code in this environment (test id cited) |
| **[D-DOC]** | Documented by a vendor/README, **not** independently executed here |
| **[P]** | Proposed engineering improvement (no claim about other products) |
| **[U]** | Unverified assumption requiring further research |

## Commercial products

No commercial product was accessed, cloned, scraped or reverse-engineered at the implementation level. Rows below are
**[D-DOC]** behaviours documented publicly; they are used as design targets, not as evidence of internal architecture.

| Capability | Gamma | Figma Slides | Canva | Beautiful.ai | SlideForge status |
| --- | --- | --- | --- | --- | --- |
| Prompt → deck | [D-DOC] | [D-DOC] | [D-DOC] | [D-DOC] | **[V-RUN]** T01/T02 |
| Outline approval before generation | [D-DOC] | [D-DOC] | [D-DOC] | [D-DOC] | **[V-RUN]** T11 + `/api/projects/plan` + inline outline editor |
| Research-grounded content | [D-DOC] | — | — | — | Document-grounded **[V-RUN]** T03/T04/T09; live web research **not implemented** |
| Import existing deck / doc | [D-DOC] | [D-DOC] PowerPoint import | [D-DOC] | — | Text-level import of PDF/DOCX/PPTX/XLSX/CSV/MD/TXT **[V-RUN]**; layout preservation **not implemented** |
| Restyle vs preserve original design | [D-DOC] | — | [D-DOC] | — | Restyle into any of 12 token systems **[V-RUN]**; preserve-original **not implemented** |
| Content-aware layout choice | [D-DOC] | — | [D-DOC] | [D-DOC] "Smart Slides" | Deterministic layout planner (25 archetypes) **[V-RUN]** T01 |
| Canvas object editing / layers | — | [D-DOC] | [D-DOC] | — | Structured per-layout editing **[V-RUN]**; freeform object canvas/layers **not implemented** |
| Brand kit | [D-DOC] | [D-DOC] libraries | [D-DOC] brand kit | [D-DOC] | Theme tokens + live overrides **[V-RUN]**; **saved brand kits** (save/apply/delete) shipped this increment) |
| Template gallery | [D-DOC] | [D-DOC] | [D-DOC] | [D-DOC] | 12-theme gallery **[V-RUN]**; category/filter/search gallery **not implemented** |
| Version history | — | [D-DOC] | [D-DOC] | — | **Shipped**: full slide snapshots, reversible restore, pre-restore safety snapshot, bounded ring of 20 |
| Template regression testing | — | — | — | — | **Shipped**: template laboratory, 25 layouts × 12 themes verified per run (T14) |
| Presenter mode + notes | [D-DOC] | [D-DOC] | [D-DOC] | [D-DOC] | `/present/[id]` keyboard presenter route **[V-RUN]** |
| Editable PPTX export | [D-DOC] | [D-DOC] | [D-DOC] | [D-DOC] | Native OOXML **[V-RUN]** T08 + archive validation |
| Collaboration / comments | [D-DOC] | [D-DOC] | [D-DOC] | — | **Not implemented** (single tenant) |
| AI edit of a selected object | [D-DOC] | [D-DOC] | [D-DOC] | — | Slide-level regeneration **[V-RUN]**; object-level intent **not implemented** |

## Prioritised capability backlog (decision record)

| # | Capability | Reference | Evidence | Implementation approach | Complexity | Priority | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Outline approval | Gamma, AIPPT | [D-DOC] | `POST /api/projects/plan` returns keyed outline; `applyApprovedOutline` reorders/retitles/removes before generation | M | P1 | **Shipped** [V-RUN] T11 |
| 2 | Native editable PPTX | PPT Master, PptxGenJS | [V-API] PptxGenJS MIT; [V-CODE] used here | pptxgenjs shapes/tables/charts/notes + independent JSZip validation | L | P1 | **Shipped** [V-RUN] T08 |
| 3 | Content-aware layout selection | Beautiful.ai | [D-DOC] | Deterministic beat→layout mapping with availability rules | M | P2 | **Shipped** |
| 4 | Deterministic layout QA + repair | own engineering | [P] | Geometry/density/contrast rules, 3-pass targeted repair | M | P2 | **Shipped** T06/T10 |
| 5 | Presenter mode | Slidev | [V-API] Slidev MIT | Client route with keyboard nav, notes, thumbnails, progress | S | P3 | **Shipped** |
| 6 | Per-slide regeneration | AIPPT-style workbench | [D-DOC] | `POST /api/projects/:id/slides/:slideId` preserves neighbours | S | P3 | **Shipped** |
| 7 | Object canvas + layers | Figma Slides, PPTist | [V-API] PPTist AGPL-3.0 | Build own object model; do **not** copy AGPL editor code | XL | P3 | Proposed |
| 8 | Saved brand kits | Canva | [D-DOC] | `brand_profiles` table + save/apply/delete UI in the Design tab | M | P5 | **Shipped** |
| 9 | Preserve-original import | Gamma | [D-DOC] | Keep source masters on PPTX import; restyle optional | L | P4 | Proposed |
| 10 | Live web research with citations | Gamma | [D-DOC] | Needs an approved search provider; must never fabricate URLs | L | P4 | **Blocked** (no provider/credential) |
| 11 | OCR for scanned PDFs | Document intelligence | [P] | Optional `tesseract.js`; page-image pipeline | M | P4 | Dependency optional; explicit rejection shipped |
| 12 | LibreOffice pixel QA | own engineering | [P] | `soffice --convert-to pdf/png` + image checks | M | P2 | Detected, unavailable here [V-RUN] T13 |
| 13 | Slide-level AI assistant | Figma, Gamma | [D-DOC] | Needs object model (#7) first | L | P5 | Proposed |
| 14 | Template test laboratory | own engineering; pattern seen in MIT openwebui `examples/golden` | [V-RUN] T14 | Fixtures per layout → PPTX → archive assertions, fallback = failure | M | P2 | **Shipped** |
| 16 | Deterministic layout aliases for imported/model outlines | openwebui `_LAYOUT_ALIASES` | [V-API] symbols read | 72-rule alias map + safe fallback | S | P3 | **Shipped** [V-RUN] T15 |
| 17 | Version history + restore | AIPPT-style workbench | [D-DOC] | `project_versions` snapshots, restorable | M | P3 | **Shipped** |

**Deliberate non-goals for this increment:** real-time collaboration, comments, freeform vector canvas, PPTX master
preservation. Each needs weeks of work and would destabilise the verified generation/export path.
