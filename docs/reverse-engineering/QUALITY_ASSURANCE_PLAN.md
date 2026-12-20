# Quality assurance plan

## 1. Principle

Two different kinds of check, never blurred together:

1. **Deterministic checks** (cheap, exact, always run): geometry caps, text density, contrast maths, duplicate detection,
   provenance, table shape, chart numeric validity, ZIP/OOXML structure, slide and notes counts.
2. **AI-assisted visual assessment** (optional, expensive): only when LibreOffice can rasterise slides *and* a
   vision-capable model is configured. Never used to replace check #1.

## 2. Implemented pipeline [V-RUN]

```
slide specs → deterministic review → (bounded 3-pass targeted repair) → native PPTX
           → independent JSZip/OOXML validation → stored artifact → UI reports score + integrity
```

- `reviewDeck()` returns typed issues `{code, severity, message, fix, slideIndex}` with critical/major/minor weights
  (18/7/2) producing a 0-100 score.
- `repairSlide()` only touches the failing slide; runs are compared in **T10** to prove neighbours are byte-identical.
- `validatePptxArchive()` re-opens the produced buffer: content types, presentation part, slide part count vs. declared
  `<p:sldId>`, shape presence, extractable text runs, relationship targets for embeds, notes part coverage, size sanity.
  A failed archive is reported to the user instead of being offered as a download silently.
- `/api/projects/:id/validate` = inspect + repair + rebuild + re-validate in one action, surfaced as **Run inspection +
  repair** in the QA tab.

## 3. Executed suite (11 runnable, 2 skipped) [V-RUN]

| ID | Test | Type |
| --- | --- | --- |
| T01 | 5-slide topic generation, layout variety, registered layouts | deterministic |
| T02 | 10-slide academic deck; no references slide without sources; no data-free chart | deterministic |
| T03 | CSV → numeric series → chart values comparable to source values | deterministic |
| T04 | Markdown extraction, chunking, provenance names the real file | deterministic |
| T05 | Security: exe/zip/oversize/empty/malformed rejection, traversal sanitisation | deterministic |
| T06 | Over-long title + bullet overflow detected; targeted repair; neighbour untouched | deterministic |
| T07 | All 12 themes pass body contrast 4.5:1 and accent 3:1 | deterministic |
| T08 | Native PPTX: ZIP/OOXML parse, exact slide count, notes on every slide, 0 archive problems | deterministic |
| T09 | Three documents merged, unique titles, three references | deterministic |
| T10 | Injected defect isolated to slide 1; other slides unchanged | regression |
| T11 | Outline approval: retitle/reorder/remove applied, invalid outline rejected | deterministic |
| T12 | Gemini credential + model discovery | **integration — skipped** (no key) |
| T13 | LibreOffice pixel rendering | **environment — skipped** (not installed) |
| T14 | Template laboratory: 25 layouts × 12 themes → real PPTX, archive re-opened, fallback = failure | deterministic |
| T15 | Layout alias resolution (72 rules) + brand override contrast | deterministic |

Run: `npx tsx scripts/run-diagnostics.ts` or the **Run tests** button at `/system`. Results are shown with real
durations; nothing is cached or fabricated.

## 3b. Template test laboratory (implemented)

`src/lib/lab.ts` holds one golden fixture per registered layout (`LAYOUT_FIXTURES`) and `runTemplateLab()`:

1. builds a 25-slide deck from the fixtures for each theme,
2. exports a real PPTX through the production builder,
3. re-opens the archive with the independent validator,
4. runs deterministic review on the fixtures,
5. **fails if the builder ever fell back to the universal layout**, if the archive is invalid, if slide count mismatches, or
   if a registered layout has no fixture.

Result of the executed run: **12 themes × 25 layouts = 300 native slides, 0 fallbacks, all archives valid, ~0.4 s**.
Console: `/system` → Template test laboratory; API: `POST /api/system/template-lab`; test id **T14**.

This is the regression net the blueprint asked for ("prevent broken or low-quality templates from reaching users"). It is
inspired by the `examples/golden` + `check_baseline.py` pattern observed in the MIT-licensed
`ianustec/openwebui-generate-slides` repository; fixtures and assertions here are original code.

## 4. Not yet implemented (and therefore not claimed)

- **Raster inspection.** Requires `soffice --headless --convert-to pdf` then PDF→PNG, followed by boundary/overlap
  detection on real pixels and optional vision review. The renderer is probed (`detectRenderer`) and reported.
- **Text-overflow measurement against real font metrics.** Current fitting uses a deterministic estimate; shipping real
  measurement needs `fontkit`/opentype metrics for the two bundled families.
- **Rasterised golden baselines.** The laboratory proves structure, coverage, fallback-freedom and archive validity, but it
  does **not** compare pixels: that needs a renderer. Stored PNG baselines remain the next step once LibreOffice exists.
- **Editability assertion inside PowerPoint.** We can prove native objects exist (shape/text runs, no full-slide image),
  but "opens identically in PowerPoint/Keynote/Google Slides" needs those applications. Current evidence: OOXML structure
  and Notes completeness only.

## 5. Repair policy

- Max 3 passes, deterministic fixes only, no model calls.
- Fixes are lossy in a controlled way: truncate over-long copy, cap list lengths, normalise table shape, attach a
  provenance footnote to unsourced percentages.
- The original artifact is never overwritten in place: each export is a new `presentation_exports` row, and the
  validation snapshot travels with it, so a regression can be compared against the previous export.
