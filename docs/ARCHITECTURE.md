# Architecture: keyless, local-first generation

Status: proposal, awaiting approval. Companion to PRD.md, DESIGN.md and IMPLEMENTATION_PLAN.md.

## 1. Today

```
POST /api/projects/{id}/generate ─► pipeline.ts (651 lines)
  0 research        research-store.ts ─► research.ts (Wikipedia API) + web-pages.ts (cited pages, DuckDuckGo HTML)
  1 brief/evidence  evidence.ts: facts (statistic | definition | claim), numeric series, references
  2 knowledge       summarize.ts: definition, key points, steps, examples, challenges, benefits, milestones
  3 story           arcs.ts (explainer, teacher, pitch) | blueprint.ts (decision, technical, research slides)
  4 copy (AI)       ai/deck-writer.ts ─► ai/gemini.ts        ◄── only with a key; rewrites words, not structure
  5 layout          design/director.ts: chooses among 50 layouts + 24 drawn scene layouts, no repeats
  6 review/repair   generate/quality.ts + validation/review.ts, 3 passes
  7 build           pptx/build.ts (pptxgenjs, native shapes/charts/tables)
  8 verify/repair   pptx/matrix.ts + pptx/matrix-repair.ts (reads the built file; repairs fit problems)
  9 export          export.ts: integrity check, stored as base64, served for download

Studio preview: components/SlideCanvas.tsx draws the same layouts in HTML (second geometry implementation).
Pictures: images/service.ts (Openverse, Pollinations, offline art): only from studio buttons, never during generation.
```

## 2. Target

```
  0 research        + Wikipedia tables ─► numeric series (C2)                      keyless, robots.txt, net-guard
  1 evidence        unchanged
  2 knowledge       + sentence-quality filter (B1): drop fragments, you/your, context openers
                    + source preference: Wikipedia, then uploads, then other web pages
  3 story           + figures beat (C1): 2+ sourced figures ─► big-number / kpi slide
                    + takeaway titles (B2) from the slide's strongest sentence (headline.ts)
                    − per-slide "Source:" footnotes (A1); sources stay on slide.sources
  4 copy (AI)       REMOVED (A3)
  5 layout          + rules: at most 2 card grids, alternate dense/visual (E1)
  6 review/repair   unchanged
  6b pictures (D1)  images/service.autoPictureDeck after the first build: Openverse photos only by default
                    (Pollinations opt-in) ─► director re-plans with picture layouts ─► rebuild
  7 build           − decoration on content slides (A2)
  8 verify/repair   + deck checks (E2): picture coverage, data slide, layout variety, card-grid cap, title quality
  9 export          unchanged; References slide lists "used on slides …" (A1)
```

Every new step reuses an existing module; no new dependency is added.

## 3. Components and responsibilities

| Component | File(s) | Change |
|---|---|---|
| Research | generate/research.ts, web-pages.ts, research-store.ts | C2: parse `wikitable` HTML from the same article fetch into `NumericSeries` (label column + numeric columns only) |
| Knowledge | generate/summarize.ts | B1 filter in `collect()`; B3 source ranking |
| Story | generate/arcs.ts, blueprint.ts, headline.ts | C1 figures beat; B2 titles; A1 footnotes removed |
| Layout director | design/director.ts | E1 card-grid cap; picture layouts eligible once pictures exist |
| Pictures | images/service.ts | D1 called from pipeline.ts; generator fallback off by default |
| Builder | pptx/build.ts | A2 decoration only on title/section slides |
| Matrix | pptx/matrix.ts | E2 deck-level checks |
| AI layer | ai/*, capabilities.ts, template-ai.ts, visuals/suggest route | A3 delete; keyless fallbacks already in place |

## 4. Data contracts (unchanged types)

- `SourceDocument { filename, content, chunks[{text, locator}], numericSeries[], meta{sourceType, url, license} }`
- `KnowledgeBase { definition, keyPoints, concepts, steps, examples, challenges, benefits, milestones, types, causes }`
- `SlideDraft { layout, title, content: SlideContent, sources: Reference[] }`
- `DeckMatrix { rows[{checks, positions, fonts, images, visual}], deckChecks, verdict }`

New fields: none. A figure on a kpi slide carries `origin: "source"`, and its slide's `sources` names the document.

## 5. External calls (all keyless)

| Call | When | Limits | Offline |
|---|---|---|---|
| Wikipedia API (extracts, extlinks; + HTML for tables in C2) | research, once per project | cached; 1 article per subject | skipped, stated |
| DuckDuckGo HTML + up to 5 pages | research | 15 s search + 15 s pages; robots.txt; SSRF guard | skipped |
| Openverse API (anonymous) | pictures, at most 3–4 per deck | spaced about 1 request/s; stops at first failure | skipped, stated |
| Pollinations (free generator) | only if switched on | n/a | n/a |

All go through `visuals/net-guard.ts` (https, public addresses, size caps), with an honest User-Agent.

## 6. Performance budget

| Stage | Budget |
|---|---|
| Research | at most 30 s (existing budgets) |
| Knowledge, story, director, review | at most 2 s |
| Pictures | at most 8 s (3–4 searches + downloads) |
| Build + matrix + one repair pass | at most 4 s |

Memory: at most 1 GB peak (baseline 942 MB, mostly PGlite + sharp + compile).

## 7. Deferred (not in this plan)

- One layout-geometry table shared by `pptx/build.ts` and `SlideCanvas.tsx` (about -800 lines). It removes the
  "fix it twice" risk, but touches every layout, so it gets its own plan.
- A local language model (for example Ollama) for rewriting text. Optional, never required.
