# Rendered-slide validation & measured text fitting

This closes the top-ranked gap: a deck could pass archive and geometric checks and still look poor. Validation now runs
against **real pixels produced from the exported layout**, not a parallel model.

## How it works

1. **Geometry recorder** (`recordSlideGeometry` in `src/lib/pptx/build.ts`) re-executes the *same* render functions the
   exporter uses, with stub pptx objects, and records every box: position, size, fill, text, requested size, **fitted size**,
   measured height, overflow flag, word count.
2. **Measured fitting** (`fitFontSize`) binary-searches the largest size whose estimated wrapped height fits the frame,
   down to an 8.5pt legibility floor, and reports overflow only when even the floor does not fit.
3. **Rasteriser** (`src/lib/render/analyze.ts` + `sharp`) builds an SVG mirror of that geometry — panels, rules, tables,
   charts and wrapped text at the fitted sizes — and renders a **1280px PNG**. No LibreOffice needed, so this runs in the
   deployed environment.
4. **Pixel metrics**: ink coverage, whitespace, mean luminance, empty top/bottom bands, measured edge margins.
5. **Geometry audit**: text overflow, below-floor type, safe-area violations (footer band exempt), text-vs-text and
   text-vs-card collisions, chart/table overlap, excess whitespace (sparse layouts exempt), overcrowding, missing heading,
   inconsistent left edges, row-level column imbalance, theme contrast.

## Verified results (executed)

```
npx tsx scripts/render-lab.ts
status=pass cases=73 passed=73 failed=0
mean score=100 mean ink=26.8% smallest font=8pt overflows=0 critical=0
issues by code: { 'unbalanced-columns': 5 }
```

73 cases = 6 themes × 8 content extremes (short title, 118-char title, dense copy, 6×4 table, 10-point chart, German +
Arabic + Japanese strings, sparse quote, long-subtitle cover) + all 25 golden layouts. Sample PNGs are written to
`samples/renders/`.

Test suite: **T23** proves fitting shrinks 18pt→9pt under pressure, respects the floor, and flags an impossible frame;
**T24** proves the raster is a real PNG at 1280px with plausible ink coverage, that overflow and **synthetic collisions**
are caught, and that the 73-case sweep has zero overflows and zero critical issues.

## Defects this found (and fixed)

| Defect | How it was found | Fix |
| --- | --- | --- |
| KPI footnote overlapped the bottom card row | Visual inspection of the rendered PNG | Card height/gap reduced and footnote moved clear of the cards |
| Text-vs-card and text-vs-text collisions were never checked | Adding the checker, then a synthetic overlap probe | New `content-overlap` rules (critical for text-on-text, major for text spilling out of its card) |
| Fitting floor was 11.9pt, so text overflowed when 8.5–11.9pt would have fitted | T23 assertion | Shrink floor lowered to the 8.5pt legibility floor |
| Validator cried wolf: labels, footer chrome and intentionally sparse layouts were flagged | First lab run (106 safe-area + 57 column warnings) | Role-aware floors, footer band exemption, sparse-layout exemption, row-level column comparison |
| `image-focus` reported a bogus orphan heading | Lab sweep | Heading rule exempts image-led and quote layouts |

## Real-deck results (not just fixtures)

Rendering the seeded 12-slide deck through `renderProjectSlides` initially reported **9 issues on 2 slides**, all genuine:

| Slide | Defect | Fix |
| --- | --- | --- |
| 6 · research-findings | Footnote rendered on top of the fourth finding row | Row height now budgeted from the space left above the footnote band |
| 8 · architecture | Footnote overlapped the bottom tier; the second instance of the same class of bug | Tier height computed from available height minus the footnote band |

After the fix: **12 slides · 12 clean · score 100 · 1 minor issue** (asymmetric column widths in the architecture
tier labels, which is intentional), ink coverage 3.0–45.2%, smallest font 8pt, **0 overflows**.

This is the difference the feature makes: the deck already had a valid PPTX archive and passed geometric checks, but two
slides were shipping with overlapping text. The rasteriser + collision rules found them.

## Limits (stated, not hidden)

- The raster is generated from the **export geometry**, not by opening the PPTX in PowerPoint/LibreOffice. It proves the
  model we write (positions, fitted sizes, wrapping) is sound; it is **not** a PowerPoint-compatibility test. Font
  substitution differences between DejaVu and a user's installed fonts can still change a real render.
- Clipart, images and chart interiors are represented as blocks, so pixel checks cover composition, not chart legibility.
- No human design review is claimed. Numbers describe bitmaps; taste is still a human judgement.
- LibreOffice remains optional and absent here, so PDF export and true rendering of the PPTX binary are still unavailable.

## API and UI

- `POST /api/projects/:id/render` → per-slide PNG (base64), score, issues, metrics, plus an audit summary.
- `POST /api/system/render-lab` → 73-case sweep with the six worst renders inlined.
- Studio → **Visual** tab: render all slides, inspect thumbnails and measured values, jump to the offending slide.
- `npx tsx scripts/render-lab.ts` → CLI sweep, writes `samples/renders/*.png`, exits non-zero on failure.
