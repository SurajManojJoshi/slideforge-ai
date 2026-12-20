# SlideForge template library — implementation report

**Verified scope:** 33 original systems across 10 categories (25 light, 8 dark), each rendering **all 25 layout
archetypes**. Evidence: test **T16** (registry integrity, matching, filtering) and **T14**/**T17** (rendering + stress),
executed with the results below.

## Architecture

| Layer | File | Responsibility |
| --- | --- | --- |
| Design tokens + signature | `src/lib/themes.ts`, `src/lib/template-themes.ts` | 33 systems: palette, type scale, spacing, chrome, visual signature |
| Metadata registry | `src/lib/templates.ts` | category, tags, industries, audiences, formality, density, best-for, avoid-when, licence |
| Layout registry | `src/lib/layouts.ts` | 25 archetypes + 72 aliases for imported/model outlines |
| Browser renderer | `src/components/SlideCanvas.tsx` | token + signature driven canvas (cover variants, accent usage, tables) |
| PPTX renderer | `src/lib/pptx/build.ts` | native text frames, shapes, tables, charts, notes; mirrors the signature |
| Gallery | `src/app/templates`, `src/components/TemplateGallery.tsx` | search, filters, favourites, recents, previews, apply |
| Matching | `src/lib/templates.ts` → `matchTemplates` | deterministic recommendation from topic/audience/purpose/tone/length |
| Testing | `src/lib/lab.ts` | golden + stress laboratories (`/system`) |

## Categories and systems

| Category | Systems |
| --- | --- |
| Corporate & executive | Executive Business, Boardroom Slate, Heritage Serif, Corporate Blue |
| Business & strategy | Strategy Consulting, Operating Model, Minimal Light |
| Startup & investor pitch | Startup Pitch, Venture Bold, Seed Deck |
| Academic & education | Academic Research, University Project, Lecture Notes, Seminar Warm |
| AI, ML & software engineering | Technical Engineering, Developer Dark, ML Notebook |
| Research & scientific | Journal Peer Review, Lab Report |
| Finance & analytics | Financial Reporting, Data Visualization, Audit Ledger, Market Ticker |
| Marketing & branding | Brand Editorial, Campaign Bright, Social Launch |
| Portfolio & case studies | Creative Portfolio, Studio Case Study, Gallery Grid |
| Editorial & creative | Modern Editorial, Brutalist Slab, Editorial Warm, Minimal Dark |

## What makes them distinct (not just recolours)

Each system carries a `signature` consumed by both renderers:

- `coverStyle`: `stacked | split | band | editorial | panel` — five genuinely different cover compositions.
- `accentUsage`: `rule | sidebar | block | none` — how the accent enters every content slide.
- `chartStyle`, `tableStyle`: series colouring and table rhythm (zebra / ruled / accent-block).
- Typography pairing (Inter/Georgia/Palatino/Helvetica), type scale, margins (40–62 px), radius (0–18), decoration motif.
- Density and formality metadata used by matching and by the gallery filters.

Because both the browser canvas and the PPTX builder read the same tokens and signature, **what the gallery previews is
what the exported file contains** — verified by archive inspection, not by visual inspection (no renderer available here).

## Required components per system

Every system inherits the full archetype set: cover, agenda, section divider, statement + points, two-column comparison,
card grid, timeline, process flow, architecture, org chart, data chart, comparison table, KPI dashboard,
problem→solution, case study, key insight, image focus, code, math, research findings, before/after, product showcase,
conclusion, references and Q&A. SlideForge does **not** maintain 33 separate layout codebases — that would be
unmaintainable and untestable. Distinctness lives in tokens + signatures; coverage is guaranteed by the laboratory, which
builds every layout in every system and fails on any renderer fallback.

## Executed test results

```
T14  33 themes × 25 layouts = 825 native slides, 0 fallbacks, all archives valid (~0.7 s)
T16  33 systems across 10 categories (25 light / 8 dark); matching + filters verified
T17  12 systems × 10 stress slides → valid archives, 0 fallbacks, 60 issues correctly detected
T07  33 themes pass WCAG AA body contrast and 3:1 accent contrast
```

Stress fixtures: a 118-character title, a 4×30-word bullet slide, a 6×4 table with long cells, a ten-point chart with
repeated labels, Japanese + Arabic + French copy, and near-empty cover/closing slides.

## Gallery capabilities

Search (name, description, tags, industries, audiences) · 10 category filters · light/dark · formality ·
density · audience · favourites (★, persisted locally) · recently used · 4-slide preview (cover, content, chart,
closing) · apply to a deck in place (`/templates?projectId=…`, theme swap only — content untouched) · create a new deck
from a template · smart-match bar.

## Adding a new system

1. Add tokens + signature in `src/lib/template-themes.ts` (or `themes.ts` for a base system).
2. Add metadata in `src/lib/templates.ts` (category, tags, formality, density, best-for, avoid-when).
3. Run `npx tsx scripts/run-diagnostics.ts` — T16 fails if metadata or category coverage is incomplete, T07 fails on
   contrast, T14 fails if any layout breaks in the new system.
4. Only then does it appear in the gallery as production-ready.

## Honest gaps

- **No pixel rendering** (LibreOffice absent): quality is proven structurally (archive + geometry + contrast), not by
  looking at images. No screenshot or rendered slide was inspected.
- **16:9 only.** Aspect filters exist as metadata but no other aspect ratio is rendered, and the UI says so.
- **No user template import yet** — see `IMPORT_USER_TEMPLATES.md` for the designed process and current behaviour.
- **No image assets.** Image-led layouts use labelled placeholders; no stock or generated imagery is bundled.
- Templates change design only. Applying a template never rewrites slide content or sources.
