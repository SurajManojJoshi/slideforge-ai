# PRD: Gamma-level decks, local-first, no API keys

Status: proposal, awaiting approval. Date: 2026-12-07.

## 1. Problem (measured, not assumed)

Two "Cloud computing" decks were generated on 2026-12-07: one keyless (built-in engine), one with the Gemini key.
Both were exported and every slide was rendered in PowerPoint.

| Finding | Keyless | Gemini |
|---|---|---|
| Pictures | 0 | 0 |
| Charts or big-number slides | 0 | 0 |
| Number sentences shown as data ("US$1.2 trillion by 2026") | no | no (stays a bullet) |
| Titles that state a takeaway | 2 of 6 content slides | 6 of 6 |
| Copied fragments ("One of the primary challenges…, compared with…"), vendor voice ("You only pay…") | 4 slides | 0 |
| Visible "Source: ibm.com — …" lines on content slides | 5 of 6 | 4 of 6 |
| Card or grid structure (cards, icon grid, hub, summary cards) | 4 of 6 content slides | 4 of 6 |
| Decorative corner shape on every content slide | yes | yes |
| Layouts and slide order | same | same |

Conclusions:
- **The API key only changes the wording.** Structure, layouts and visuals are identical, so a key cannot close the gap with Gamma.
- **The gap is in visuals and data.** There are no pictures, data is never shown as data, card grids repeat, slides carry decoration and source footers, and keyless titles are topic labels.
- **The tools exist but are not wired in.** Licensed photo search (Openverse), native charts, 24 drawn "scene" layouts and a layout director already exist. Generation never adds pictures, so the picture layouts are never chosen.

Baseline (keyless, 10 slides): 20.8 s and 942 MB peak memory for the whole process (including the TypeScript compile).
The matrix scored 10/10, because it measures fit, not visual quality.

## 2. Goal

Every generated deck reads and looks like a designed presentation (the Gamma bar):
- one idea per slide;
- a takeaway headline;
- a visual that carries the point (picture, chart, big figure, diagram or timeline);
- varied composition and generous whitespace;
- no API key.

## 3. Users

People who type a topic, or upload their own document, notes or spreadsheet, and want a deck they can present or
edit in PowerPoint.

## 4. Requirements

| ID | Requirement |
|---|---|
| R1 | **No API keys.** No paid or key-based AI provider is called. Only keyless public sources: Wikipedia, web pages (robots.txt honoured, honest User-Agent), Openverse licensed images. With no network, uploads still produce a full deck. |
| R2 | **Meaningful content.** Every point is a complete sentence with a subject and a verb. No fragments, no "you/your" vendor copy, no sentence that needs the previous one ("For instance…", "The company's…"). Titles state the takeaway. |
| R3 | **Never invent.** Every figure, date and name on a slide traces to a source sentence or uploaded cell. Missing facts become visible guidance or a figure slot, flagged by the matrix. |
| R4 | **Data as data.** Uploaded series become native charts (exists). Two or more sourced figures become a big-number slide. Wikipedia tables with numbers become charts (phase C2). |
| R5 | **Diagrams by content shape.** Dated items become a timeline; ordered steps a process or flow; two sides a comparison; types a hierarchy; parts a hub; figures an infographic made of native shapes. |
| R6 | **Relevant pictures.** Licensed photos whose title or tags name the slide's subject, on about 30–50% of content slides, with alt text and a credit. No picture is better than an irrelevant one. |
| R7 | **Layout chosen per slide.** No layout twice in a row (exists). At most 2 card-grid slides per deck. Dense and visual slides alternate. |
| R8 | **Clean slides.** No per-slide source footers: the References slide lists every source and the slides that use it. No decoration on content slides. |
| R9 | **User content preserved.** Uploaded wording is never rewritten. Locked slides are never changed (exists). |
| R10 | **Verified every time.** The matrix checks fit and also visual quality (pictures, data, variety, title quality). Failed checks are repaired automatically where safe (exists for fit). |

## 5. Non-goals

- Rewriting text freely in new words. That needs a language model; keyless text stays quoted from sources, with credit.
- AI image generation by default. The free Pollinations generator stays available as an opt-in.
- New npm dependencies.
- Removing layouts or themes from the studio. They remain options for users; the generator only chooses better.
- Ads (AdSense) are a business feature, not a generation API, and are out of scope.

## 6. Acceptance criteria

Run on three sample decks (Cloud computing; Photosynthesis for class 8; a deck from an uploaded document), all
rendered in PowerPoint and inspected:

1. `.env` has no API key; no provider code remains (`rg "GEMINI|GROQ|OPENROUTER|AI_COMPAT" src` finds nothing).
2. Matrix: every slide passes. New deck checks pass:
   - pictures on at least 30% of content slides (when online);
   - at least 1 data slide when the sources hold 2 or more figures;
   - at least 5 distinct layouts in 10 slides;
   - at most 2 card-grid slides;
   - 0 topic-label titles on content slides.
3. 0 sentence fragments and 0 "you/your" vendor sentences (unit-tested filter).
4. 0 visible "Source:" lines on content slides; the References slide lists every source with its slides.
5. Every number on a slide is found in a source sentence or cell (automated check in the quality loop).
6. Offline run with an upload: a full deck, no errors, pictures skipped with a stated reason.
7. Performance: at most 30 s per 10-slide deck including pictures, at most 1 GB peak memory.
8. `npx tsc --noEmit`, `npm run test:unit` and `npm run diagnostics` all pass.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Extractive text has a quality ceiling without a model | Strict sentence filter; takeaway titles from the strongest claim; prefer Wikipedia (CC BY-SA) over vendor pages |
| Openverse rate limits or outages | Already spaced and bounded; stops at the first failure; deck ships without pictures and says why |
| Licence obligations (CC BY, CC BY-SA) | Credit stored with each picture (exists); References slide keeps Wikipedia attribution |
| Wikipedia table layouts vary | Phase C2 only charts tables with one label column and numeric columns; otherwise skip |
| Removing AI code loses wording quality for users who had a key | Decision for the owner (see IMPLEMENTATION_PLAN step A3); the code is restorable from backup |
