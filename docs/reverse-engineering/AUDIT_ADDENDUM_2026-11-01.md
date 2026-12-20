# Audit addendum — 2026-11-01

Scope of this pass: fix verified bugs and reliability gaps in the PPTX/editing path while preserving every existing
page, API, database behaviour and the AdSense integration. **Deliberately out of scope (owner decision):** AI-provider
integrations (Gemini/Ollama/other) and any database or schema change.

## Correction to earlier audit documents

The earlier audits examined different repositories from the ones requested:

| Requested | Earlier audit looked at | Effect |
|---|---|---|
| `hugohe3/ppt-master` (MIT) | `tomoro-ai/ppt-master-tomoro` | wrong project |
| `LRriver/AIPPT` (Apache-2.0) | `veasion/AiPPT` (GPL-3.0) | wrong project **and wrong licence class** |
| `hakimel/reveal.js` (MIT) | — | never audited |

## Repositories reviewed (README / documentation level — source code was not read or copied)

| Repository | Licence | What it offers | Used here? |
|---|---|---|---|
| presenton/presenton | Apache-2.0 | self-hosted generation, local models, one-call API | Layout-by-content idea only. Provider/API parts excluded by owner decision |
| hugohe3/ppt-master | MIT | Python agent skill: native shapes, transitions, masters/layouts, native charts | Idea: correct native-PowerPoint properties (language tagging). Python — no code reusable in this Node app |
| LRriver/AIPPT | Apache-2.0 | image-first generation, per-slide editing | Not adopted: image-first design is the opposite of SlideForge's native-shapes approach |
| gitbrent/PptxGenJS | MIT | PPTX generation | Already a dependency (4.0.1). Its typings have no transition support |
| slidevjs/slidev | MIT | themes, layouts, presenter mode | Not adopted this pass (presenter features were lower priority) |
| hakimel/reveal.js | MIT | transitions, speaker view, overview | Not adopted this pass |

All six licences are permissive. **No third-party code was copied**; all changes below are independent implementations,
so no licence notices are required. (Slidev's licence was confirmed from its legacy docs and third-party mirrors rather
than its own repository page.)

## Defects found by running the real code, and their fixes

| # | Defect (measured) | Fix | Files |
|---|---|---|---|
| 1 | Switching a slide's layout only changed the layout id. **7 of 9** switches from a bullets slide produced a title over an empty body, in the browser and in the exported PPTX, with no warning. | Content-aware conversion that derives the structure the layout needs from the slide's existing text (never deletes fields; never invents chart data, dates or quotes). Studio now saves the converted content with the layout. | `lib/layout-intelligence.ts`, `components/studio/Studio.tsx` |
| 2 | Nothing told the user a layout would render empty (e.g. Chart with no data). | Inline warning + suggested layouts in the Design tab; new opt-in review rule `layout-content-mismatch` enabled on the export path. | `components/studio/Inspector.tsx`, `lib/validation/review.ts`, `lib/export.ts` |
| 3 | Every text run was tagged `lang="en-US"` (274 slide runs + 40 notes runs in a 10-slide deck), even for Hindi, Chinese, Arabic… decks — wrong spell-check language, wrong voice for screen readers. | Post-process the finished file: non-Latin languages are tagged per run by script (English sentences stay `en-US`); Latin-script languages tag the whole deck. English decks are returned byte-identical. Cannot fail an export. | `lib/pptx/enhance.ts`, `lib/export.ts`, `lib/pipeline.ts` |

## Known limitations of the fixes

* Conversions are heuristics. Items split into halves (problem/response, before/after) and auto-shortened titles are
  flagged to the user in a notice and should be reviewed.
* Layout conversion runs in the studio before saving. API clients that PATCH only `layout` still get the old behaviour.
* A run that mixes Hindi and English is tagged Hindi as a whole (a run cannot carry two languages).
* Language-tagged (non-English) files are re-packed with compression, so they are smaller than untagged files. Content is
  identical (verified by text extraction).
* RTL paragraph direction for Arabic/Hebrew/Persian is still not set in the exported file.

## Not done

Native PPTX slide transitions, PowerPoint sections, real slide masters, presenter-window sync, free-form drag/resize
editing, PDF export. Transitions would need OOXML post-processing (PptxGenJS cannot write them) plus UI and an export
option; deferred as a feature rather than a bug fix.
