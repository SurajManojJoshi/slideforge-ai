# Implementation plan

Status: awaiting approval; no step below has been started. Every step reuses existing code, adds no dependency, and
ends with: `npx tsc --noEmit`, `npm run test:unit`, `npm run diagnostics`, one sample deck rendered in PowerPoint
and inspected, and the matrix. A step that fails its check is fixed or rolled back before the next one starts.

Sample decks for every check:
- S1 "Cloud computing" (general audience);
- S2 "Photosynthesis" (class 8 students);
- S3 a deck from an uploaded document (README.md);
- S4 a deck from an uploaded CSV.

## Phase A: remove (about -900 lines)

| Step | What | Files | Size |
|---|---|---|---|
| A1 | Remove per-slide "Source:" footnotes. References slide gains "used on slides 3, 5". Template guidance notes stay (they are not sources). | generate/arcs.ts, blueprint.ts | about -25 lines |
| A2 | Draw theme decoration on title and section slides only | pptx/build.ts (1 condition), SlideCanvas.tsx (same) | about 2 lines |
| A3 | **(needs your decision)** Delete the paid-AI layer; remove `GEMINI_API_KEYS` from `.env` and the provider settings from `.env.example`; capabilities report "built-in engine" | ai/*, capabilities.ts, template-ai.ts, visuals/suggest route, pipeline.ts, studio labels | about -850 lines |
| A4 | Replace `dotenv` with `process.loadEnvFile()` in 2 scripts; drop the dependency | scripts/seed.ts, scripts/verify-deck-render.ts, package.json | -1 dependency |
| A5 | No agenda in decks under 12 slides; summary must not repeat earlier bullets (similarity check exists) | arcs.ts, blueprint.ts | about 10 lines |

Check: S1–S3 rendered; there are no source lines or content-slide decoration; References lists every source; the app
starts and generates with no key; no feature is lost (template designer, slide edit commands and visual suggestions
run their keyless paths, which diagnostics already test).

## Phase B: keyless text quality (about +40 lines)

| Step | What | Files |
|---|---|---|
| B1 | Sentence filter in `collect()`: needs a verb; drops "you/your" sentences from web pages; extends NEEDS_CONTEXT ("For instance", "In practice", "The company's"); no compressClean cut that leaves no verb | generate/summarize.ts |
| B2 | Takeaway titles: a content slide's title becomes the claim of its strongest sentence, at most 12 words, via headline.ts; the label stays as the eyebrow | arcs.ts, headline.ts |
| B3 | Source preference: Wikipedia and uploads first, other web pages only to fill gaps | summarize.ts (score) |

Check: unit tests with the real fragments seen in S1 ("One of the primary challenges…", "You only pay…",
"The company's ambition…"); S1 and S2 have 0 topic-label titles.

## Phase C: data (about +120 lines)

| Step | What | Files |
|---|---|---|
| C1 | Figures beat: 2–4 statistic facts become kpi / big-number metrics (value, label, context), `origin: "source"`; only when 2 or more figures parse cleanly | arcs.ts (+ small parser in summarize.ts) |
| C2 | Wikipedia tables become `NumericSeries`: one label column plus numeric columns, at most 12 rows; existing chart beat picks them up | generate/research.ts |

Check: S1 shows a figures slide whose numbers appear verbatim in the stored sources (automated); S4 chart values
equal the CSV (existing T03); an article with a population or market table produces a native chart.

## Phase D: pictures (about +15 lines)

| Step | What | Files |
|---|---|---|
| D1 | After the first build, call `autoPictureDeck` (limit 3–4), re-run the director so picture layouts (split, image-full) can be chosen, then rebuild. Generator fallback off unless `SLIDEFORGE_IMAGE_PROVIDER` asks for it | pipeline.ts, images/service.ts |
| D2 | Pictures go only in split or full-bleed slots, never inside cards | design/director.ts (rule) |

Check: S1 and S2 online have 3 or more relevant pictures with alt text and credit; offline, the deck completes
without pictures and states why; time stays at most 30 s.

## Phase E: design rhythm and verification (about +40 lines)

| Step | What | Files |
|---|---|---|
| E1 | Director: at most 2 card-grid slides; a dense slide is followed by a visual one | design/director.ts |
| E2 | Matrix deck checks: picture coverage of at least 30%, a data slide when figures exist, at least 5 distinct layouts per 10 slides, at most 2 card grids, no topic-label titles; listed in the panel and CSV | pptx/matrix.ts, MatrixPanel.tsx |

## Phase F: quality loop (repeat until the PRD acceptance criteria pass)

1. Generate S1–S4. Export. Render every slide to PNG (PowerPoint COM, already used).
2. Inspect each slide against DESIGN.md §1–§6; record weaknesses in a table (slide, problem, cause, fix).
3. Fix the cause in the generator (never hand-edit a deck), regenerate, render again.
4. Stop when every PRD §6 criterion passes on all four decks. Report the before and after contact sheets and the
   measured numbers.

Test matrix:

| Area | How |
|---|---|
| Content accuracy | Every number and date on a slide is found in a stored source sentence or cell (script over the deck JSON) |
| Visual quality | Matrix (fit, fonts, overlap, bounds) + rendered screenshots reviewed |
| Diagram correctness | Timeline in date order; process steps in source order; comparison has both sides (unit tests exist, extended) |
| Image relevance | Picture title or tags contain the slide subject (existing rule) + visual review |
| Layout consistency | Matrix deck checks (E2) |
| PPTX export | Integrity re-validation (exists) + opens in PowerPoint (COM render) |
| API-key-free | Run with an empty environment and with the network off (upload deck) |
| Performance and memory | Time and peak memory per deck logged; at most 30 s and at most 1 GB |

## Order and decision points

A1, A2, A4, A5, then **A3 (only after your decision)**, then B, C1, D, E, C2, then F.
I stop and show results after Phase A, after Phases B–D, and at the end of Phase F.

## Decisions needed before starting

1. **A3:** delete the AI provider code and remove the key from `.env` (recommended: every feature has a keyless
   path), or only remove the key and keep the code dormant.
2. **Agenda (A5):** drop it in decks under 12 slides (recommended), or keep it always.
3. **AI pictures:** keep the free generator off by default (recommended: relevance over quantity), or on as a
   fallback when no photo fits.
