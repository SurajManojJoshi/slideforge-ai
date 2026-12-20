# Context Store & Content Generation Engine

Final report for the knowledge layer and the content engine. Every claim below is labelled:
**[implemented+tested]**, **[implemented, untested against live provider]**, **[partial]**, **[not implemented]**.

## 1. Repository audit (before this change)

Already present and reused, not rewritten: multi-format extraction (`unpdf`, `mammoth`, `xlsx`, JSZip PPTX text),
scoring-based evidence selection, deterministic blueprint planner, 33 template systems, 25-layout registry, native PPTX
builder, independent archive validator, bounded layout repair, version history, brand kits, outline approval, Gemini
provider abstraction with retries/timeouts/schema validation.

Gaps this increment closes: no project-scoped knowledge store, no full-text/keyword+semantic retrieval, no coverage
report, no explicit generation settings (depth/language/examples/references), no per-slide AI editor with scopes, and no
content-quality gate separate from geometric layout QA.

## 2. Context Store

| Requirement | Status | Evidence |
| --- | --- | --- |
| Full text preserved (not only embeddings) | **[implemented+tested]** | `documents.content` + chunks in `meta`; T18/T19 read the same structures |
| Project scoping and isolation | **[implemented+tested]** | every query filters `projectId`; deletion is scoped (`deleteSource`) |
| Multi-file upload, pasted long text | **[implemented+tested]** | `POST /api/projects/:id/knowledge` (multipart or JSON) |
| Duplicate detection | **[implemented+tested]** | SHA-256 of filename+text (`contentHash`), per project; duplicates return `duplicate: true` instead of double-counting |
| Processing status, warnings, review flag | **[implemented+tested]** | `status` = ready / review, `warnings[]`, `reviewed`, `ocrUsed`, `ocrConfidence` |
| Source inspection + correction | **[implemented+tested]** | `GET/PATCH /knowledge/:sourceId`; corrections rebuild chunks from the corrected text |
| Remove source (text + chunks + metadata) | **[implemented+tested]** | `DELETE /knowledge/:sourceId` |
| Include/exclude a source from generation | **[implemented+tested]** | `included` flag honoured by `projectPassages` |
| Reprocess | **[partial]** | re-chunks preserved text; original binaries are not retained, so re-extraction/OCR needs re-upload (stated in the UI) |
| Hybrid retrieval: keyword + semantic-lite + hierarchical + metadata filter | **[implemented+tested]** | `searchPassages` BM25-lite + TF cosine + heading boost + source allow-list; T18 asserts cross-document hits, filters and honest absence |
| Vector embeddings / vector database | **[not implemented]** | no embedding provider is configured here. Retrieval is lexical+semantic-lite. Adding embeddings later must keep full text authoritative. |
| OCR for scanned/handwritten images | **[partial]** | detection + confidence fields + correction UI exist; the OCR engine (`tesseract.js`) is an optional install and is **not** installed in this runtime, so image-only files are refused with an explicit message |
| Ask-your-sources | **[implemented+tested]** | `POST /ask` is extractive: quotes + locators only, never generated facts |

## 3. Content generation engine

| Requirement | Status | Evidence |
| --- | --- | --- |
| Request analysis (topic, purpose, audience type, depth, tone, language, length, format) | **[implemented+tested]** | `analyzeIntent`; T20 asserts executive/student/explicit-settings precedence |
| Auto settings with visible decisions | **[implemented+tested]** | `autoDecisions[]` surfaced in the Content Engine run log |
| Content depth applied to copy | **[implemented+tested]** | `applyContentSettings` trims to 3 bullets (basic) or adds baselined/limitation bullets (expert); T20 |
| Examples / references / speaker notes toggles | **[implemented+tested]** | removals and note generation in T20 |
| Language | **[partial]** | recorded and reported. Deterministic copy is English; non-English output requires Gemini, and the deck states this rather than pretending |
| Slide-purpose strategies | **[implemented]** | purpose metadata assigned per layout and fed to retrieval per slide (`planRetrieval`); quality rules are purpose-aware |
| Content quality gate (repetition, unsourced claims, density, one-idea, weak conclusion, missing notes/examples) | **[implemented+tested]** | `auditContent`; T21 |
| Targeted content repair (failing slides only) | **[implemented+tested]** | `repairContent`; never invents a citation — when no source exists it labels the figure as unverified |
| Coverage report per source section → slides | **[implemented+tested]** | `buildCoverageReport`; T19; explicitly disclaims factual correctness |
| AI slide editor commands (11) | **[implemented+tested]** | `applyCommandLocally`; T22 covers professional/shorten/example/process/layout/references/notes |
| Editor scopes: one slide / selected / whole deck | **[implemented]** | `POST /projects/:id/slides/:slideId/edit` with `scope`; response reports per-slide results |
| Gemini rewrite of a single slide | **[implemented, untested against live provider]** | schema-validated; falls back to the deterministic edit and says why when no key is configured |
| Regenerate one slide without touching others | **[implemented+tested previously]** | existing per-slide regeneration path preserved |

## 4. Frontend

- **Content controls** in the creation form: Auto toggle, depth, language, audience type, format, and examples/notes/
  references switches. Auto is the default and resolves from topic + audience.
- **Knowledge panel** in the studio (new tab): totals (sources / chunks / needs-review), multi-file upload, large-text
  paste, search across all sources with locators and matched methods, per-source status badges (processed / needs review /
  OCR % / series / corrected), include-exclude, delete, extracted-text inspection with correction + chunk rebuild,
  coverage check with per-section status, and an extractive “ask your sources” box.
- **AI slide editor** in the Content tab: 11 command buttons, free-text instruction box, and explicit scope buttons
  (this slide / selected slides / whole deck).
- Design system preserved: Nunito, charcoal `#171e19`, red `#ca0013` for actions, off-white `#eeebe3`, sage `#b7c6c2`,
  white cards, 40/24/16 px radii. No internal QA console was reintroduced.

## 5. Actual test results

`npx tsx scripts/run-diagnostics.ts` → **20 passed, 0 failed, 2 skipped** (skipped: Gemini credential test, LibreOffice
raster test). New coverage:

```
T18 Context store: cross-document hybrid retrieval with locators
    2 passages across 2 documents; filter + absence handled
T19 Coverage report: sections mapped to slides, gaps flagged, not a correctness score
    3 sections: 1 covered, 2 missing, score 33
T20 Intent analysis + content settings shape the deck predictably
    board→executive/intermediate, students→basic, 2 structural removals, depth shaping verified
T21 Content quality gate: repetition, unsupported claims, weak conclusion, targeted repair
    9 issues (0 critical), conclusion + repetition + citations flagged, repair scoped to slide 2
T22 AI slide editor commands: deterministic, scoped, never invents sources
    7 commands applied deterministically; unlabeled example and missing-source citation handled honestly
```

Pipeline run on a real deck (12 slides, quality 91/100, archive valid) logs the new stages: `Content Engine` (resolved
brief), `Content Quality` (writing gate) and stores a 12-row coverage report.

## 6. Defects found by these tests and fixed

1. **Retrieval returned unrelated passages.** The ordinal tiebreak alone cleared the score floor, so a document with zero
   matched terms appeared in results. Fixed: a passage requires a matched term or an exact-phrase hit; the tiebreak is
   only a stabiliser. This was a genuine relevance bug, not a test artifact.
2. **Cross-document recall was too tight** at the old floor; retrieval now spans documents while still refusing absent
   topics (asserted both ways in T18).
3. **Duplicate slides were not detected on the third slide** — the similarity window started too late.
4. **“Shorten 40%” did nothing on a short paragraph** — single-sentence copy now trims at word level.
5. **Ambiguous content settings test** — the fixture lacked the optional slides the assertion depended on; the test now
   builds them explicitly and also asserts depth shaping.

## 7. Limits and next work

- No embeddings/vector DB; retrieval is lexical + semantic-lite over preserved text. Honest label in the UI.
- OCR engine not installed in this runtime; scanned/handwritten ingestion is refused with a message rather than faked.
- Non-English generation depends on Gemini being configured.
- Coverage is a retrieval/coverage measure, not fact-checking.
- No cross-user access control beyond project scoping; single-tenant build (no auth yet).
- Background/streamed ingestion not implemented: uploads process synchronously within the request timeout.

## 8. Production verification (live API against the deployed build)

| Flow | Result |
| --- | --- |
| Knowledge list | 2 seeded sources, 2 chunks, 0 needing review |
| Paste long text | stored as `Interview notes.txt`, 1 chunk, `sourceType: paste`, status ready, content hash recorded |
| Duplicate upload of the same text | `duplicate: true`, no second row, no double-counted evidence |
| Hybrid search across sources | 2 hits spanning two documents with `keyword + semantic` methods and locators |
| Correct extracted text | corrections recorded, text authoritative, chunks rebuilt, `reviewed: true` |
| Include/exclude source | flag persisted; excluded sources leave retrieval |
| Delete source | full text, chunks, metadata and series removed; source count drops |
| Ask sources | extractive answer with per-source quotes and locators, explicitly "no generated facts" |
| Coverage | 100% / 12 sections on the seeded deck; report disclaims factual correctness |
| AI editor, slide scope | `example` applied deterministically, all 12 slides preserved |
| AI editor, free text without a key | deterministic edit applied and the response states the Gemini rewrite was skipped |
| Suite | **20 passed / 0 failed / 2 skipped** |

UI surfaces verified in the served studio markup: **Knowledge** tab, **AI slide editor** with all 11 commands,
**Selected slides** and **Whole deck** scope controls. The Knowledge panel body (upload, paste, search, coverage, ask) is
rendered on tab selection in the browser, so it is not present in the server HTML — that panel's interaction is
confirmed through its API endpoints above, not through browser automation (none is available in this environment).

## 9. Configuration

No new required variables. Existing: `DATABASE_URL` (required), `GEMINI_API_KEY` / `GEMINI_MODEL` (optional, server-side
only). Optional OCR: `npm install tesseract.js`. Upload caps: 15 MB per file, 8 files per request, 400,000 characters of
pasted text.
