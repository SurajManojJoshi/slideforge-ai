# Test results — actually executed

Command: `npx tsx scripts/run-diagnostics.ts` (the same suite runs via
`POST /api/system/diagnostics`; there is no `/system` page).

Environment at execution time (latest run — after the context/content engine increment):

- Node.js 22.23.4, Next.js 16.2.6, PostgreSQL-compatible storage (see README: embedded PGlite or external server), Drizzle ORM 0.45.2
- `GEMINI_API_KEY`: **not configured** → provider integration test skipped, deterministic engine used and labelled
- LibreOffice: **not installed** → pixel-rendering test skipped, geometric + OOXML validation used instead
- OCR add-on (`tesseract.js`): not installed

## Result summary

```
22 passed, 0 failed, 2 skipped
Generator: Deterministic SlideForge Blueprint engine (no Gemini key configured)
Renderer:  Not available
```

## Per-test output (verbatim)

```
[PASS] T01 Basic topic generation (5 slides) 
       5 slides, 5 layouts: title, agenda, bullets, conclusion, qa
[PASS] T02 Academic deck planning (10 slides) with references behaviour 
       10 slides, no invented citations, no data-free charts
[PASS] T03 CSV extraction, numeric series + chart fidelity 
       series “quarterly-revenue · Revenue” with 4 exact values; chart verified against source
[PASS] T04 Source extraction from DOCX-style text + chunking 
       3 chunks, 9 slides, provenance slide names the uploaded file
[PASS] T05 File security: type, size, traversal and malformed input 
       rejected exe/zip/oversized/empty/malformed inputs; sanitised filename to “passwd.txt”
[PASS] T06 Layout validation catches overflow and repair is targeted 
       4 issues detected, title and bullets repaired, neighbour unchanged
[PASS] T07 Theme integrity across all 33 design systems 
       33 themes pass WCAG AA body contrast and 3:1 accent contrast; content preserved when switching to “Minimal Dark”
[PASS] T08 PowerPoint integrity: native PPTX opens, slide count matches 
       8 slides, 8 notes, 181 KB, 0 archive problems
[PASS] T09 Multiple documents merge without duplicate slide titles 
       10 slides, 10 unique titles, 3 sources referenced
[PASS] T10 Regression: repairing one slide leaves the export size stable 
       defect isolated to slide 1; 5 other slides byte-identical
[PASS] T11 Outline approval: retitle, reorder, remove before generation 
       7 approved slides · 1 retitled · 1 removed · order preserved
[PASS] T14 Template laboratory: every layout × every theme builds a valid archive 
       33 themes × 25 layouts = 825 native slides, 0 fallbacks, all archives valid
[PASS] T15 Layout alias resolution + brand token application 
       6 aliases resolved, 72 alias rules valid, brand tokens keep WCAG contrast
[PASS] T16 Template library: registry integrity, smart matching, filtering 
       33 systems across 10 categories (25 light / 8 dark); matching + filters verified
[PASS] T17 Template stress test: long titles, dense tables, 10-point charts, multilingual 
       12 systems × 10 stress slides → valid archives, 0 fallbacks, 60 issues correctly detected
[PASS] T18 Context store: cross-document hybrid retrieval with locators 
       2 passages across 2 documents; filter + absence handled
[PASS] T19 Coverage report: sections mapped to slides, gaps flagged, not a correctness score 
       3 sections: 1 covered, 2 missing, score 33
[PASS] T20 Intent analysis + content settings shape the deck predictably 
       board→executive/intermediate, students→basic, 2 structural removals, depth shaping verified
[PASS] T21 Content quality gate: repetition, unsupported claims, weak conclusion, targeted repair 
       9 issues (0 critical), conclusion + repetition + citations flagged, repair scoped to slide 2
[PASS] T22 AI slide editor commands: deterministic, scoped, never invents sources 
       7 commands applied deterministically; unlabeled example and missing-source citation handled honestly
[PASS] T23 Measured text fitting shrinks to fit instead of clipping 
       18pt→9pt under pressure, overflow flagged when impossible, floor respected
[PASS] T24 Rendered-slide QA: rasterises export geometry, catches defects, passes golden fixtures 
       PNG 33496B at 1280px, ink 43.4%, collisions caught, 73 cases, mean score 100, 0 overflows, 0 critical
[SKIP] T12 Gemini credential + model discovery (integration) 
       GEMINI_API_KEY is not configured in this environment. Generation runs on the deterministic engine and reports that fact in the UI.
[SKIP] T13 LibreOffice pixel rendering (environment capability) 
       LibreOffice is not installed, so rasterised slide inspection cannot run here. Geometric layout validation and PPTX archive validation ran instead.
Generator: Deterministic SlideForge Blueprint engine (no Gemini key configured)
Renderer: Not available
Summary: 22 passed, 0 failed, 2 skipped
```

## End-to-end pipeline run (real database + real artifact)

Executed with `npx tsx scripts/seed.ts`:

```
Generated sample deck 5238b1a3-446b-4278-99d5-975b3feae434
Engine: blueprint · slides: 12 · quality: 100/100 · export: 4eaa0ff2-5529-4c4a-bdff-6c4ffe3c8910
Integrity: {"ok":true,"slideCount":12,"expectedSlides":12,"notesSlides":12,"bytes":323447,"problems":[]}
Sample written to samples/enterprise-server-infrastructure-strategy-for-the-next-18-mo-2026-10-28.pptx (316 KB)
```

Independent archive inspection of that file (Python `zipfile` + XML regex, run outside the app):

```
slide parts: 12 | notes: 12
ppt/slides/slide1.xml -> TECHNOLOGY & INFRASTRUCTURE | Enterprise Server Infrastructure Strategy for the Next 18 Months | Executive leadership team · Approve a phased platform investment
ppt/slides/slide2.xml -> AGENDA | What we will cover | ...
ppt/slides/slide3.xml -> CONTEXT | Why enterprise server infrastructure is on the agenda now | ...
ppt/slides/slide4.xml -> THE MODEL | Three levers that move enterprise server infrastructure | ...
```

The exported deck contains the two uploaded sources (a CSV with measured quarterly values and a markdown review),
a chart built from the CSV values, a source-grounded findings slide, a provenance slide, and speaker notes on every
slide.

## Fifth increment — rendered-slide validation

Real rasterisation added (sharp renders the exported geometry to 1280px PNG), measured text fitting, and a visual
regression laboratory. New tests **T23** (fitting) and **T24** (render audit, collision detection, 73-case sweep);
suite re-executed: **22 passed, 0 failed, 2 skipped**.

## Fourth increment — Context Store + Content Generation Engine

Added project-scoped knowledge store (full text + chunks + metadata, dedupe, corrections, deletion), hybrid retrieval,
coverage report, intent analysis with Auto settings, content-quality gate, and an 11-command AI slide editor with
one/selected/deck scopes. New tests **T18–T22**; suite re-executed: **20 passed, 0 failed, 2 skipped**.

## Third increment — original template library

33 original template systems, gallery + smart matching, template stress laboratory (**T17**), and licence documentation.
Suite re-executed: **15 passed, 0 failed, 2 skipped** (T14 now covers 33 systems × 25 layouts = 825 slides).

## Second increment after the reverse-engineering audit

Added: template test laboratory (T14), layout-alias + brand-token resolution (T15), version history with
reversible restore, brand kits, and Generate/Transform/Research entry points. Full suite re-executed:
**13 passed, 0 failed, 2 skipped**.

## First increment after the reverse-engineering audit

T11 was added with the outline-approval workflow (`plan → approve → generate`). The full suite was re-executed after the
change: **11 passed, 0 failed, 2 skipped**. Presenter mode (`/present/[id]`) is covered by the production build and a
route smoke test only — there is **no automated browser test** for it yet, and this document does not claim one.

## Defects found by this suite and fixed

| Discovery | Root cause | Fix |
| --- | --- | --- |
| T01/T02 produced one slide too many | Slide budget counted title/conclusion/Q&A but not the agenda | Budget now reserves title + agenda + conclusion + Q&A (+ references when grounded) |
| Grounded decks omitted the measured chart | Evidence beats were scheduled after design beats and lost the budget | Planner order now prioritises `data`/`findings` when source evidence exists |
| Quality score 56/100 on the sample deck | Generated titles embedded the whole user request; duplicate check compared titles only; a truncated title was not counted as a repair | Added concise subject derivation, content-based duplicate detection, and title-change detection in the repair pass; raised low-contrast accent tokens (corporate blue, executive gold, financial green) |
| Seed run crashed with `Spread syntax requires ...iterable` | Extracted-metadata key collision (`numericSeries` count overwrote the series array) | Renamed metadata counters, canonical fields spread last, repository reader now type-guards arrays |
| Chart title read “CSV · Workloads” | CSV series used a literal `CSV` prefix | Series names now incorporate the real filename |

## Not tested (and why)

- **Gemini generation path** — no credential in this environment. The provider code (retries, timeout, JSON parsing,
  zod validation, error mapping) is implemented and its failure paths are surfaced to the UI, but it has not been
  exercised against the live API here. Do not read this as a passing integration test.
- **Pixel-level visual inspection / PDF export** — requires LibreOffice, which is not installed. No screenshots or
  rendered slide images were inspected. Geometric checks and OOXML validation were used instead.
- **OCR of scanned PDFs** — optional `tesseract.js` not installed; scanned PDFs are rejected with an explicit message.
- **Third-party projects** — PPT Master, Presenton, PPTAgent, Slidev and SmartSlideAI were not cloned or executed in
  this environment; see `docs/FEATURE-MATRIX.md` for how their columns should be interpreted.
