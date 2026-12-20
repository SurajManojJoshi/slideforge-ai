# Design engine plan

## 1. What exists [V-CODE]

- **Tokens** (`src/lib/themes.ts`): 12 systems × `{colors, fonts, type scale, spacing, chrome}`. `getTheme(themeId,
  overrides)` merges user overrides, and `contrastRatio`/`withAlpha` give deterministic colour maths.
- **Layout registry** (`src/lib/layouts.ts`): 25 archetypes, each with category, purpose, fields, density and an optional
  chart flag. Adding a layout is a data edit + one render branch — no orchestration changes.
- **Renderer** (`src/components/SlideCanvas.tsx`): a 960×540 design space scaled with CSS container units
  (`1cqw = 1/960` of slide width), so the same numbers describe the browser canvas and the PPTX (1 px = 1/72 in).
- **PPTX mapping** (`src/lib/pptx/build.ts`): every canvas element has a native equivalent — text frame, rounded rect,
  line, chevron, arc, table, or native chart. No slide is a flattened image.

## 2. Content → layout selection (implemented, deterministic)

| Content shape | Layout chosen | Rule |
| --- | --- | --- |
| Deck opener | `title` | Always slide 1 |
| Narrative map | `agenda` | Always slide 2; generated from beat groups |
| Three parallel responses | `cards` | ≥3 levers in the domain profile, ≤4 cards fit |
| Measured series from uploads | `chart` | Only when `evidence.series.length > 0`; `bar` ≤6 points else `line` |
| Extracted evidence with locators | `research-findings` | Only when ≥3 scored extracts exist |
| Problem vs counter-move | `problem-solution` | When no measured series is available (avoids chart-free analytics slides) |
| Steps with hand-offs | `process` | Domain process profile, capped at 5 |
| System layers | `architecture` | Domain tier profile, capped at 4 tiers |
| Risks/controls/owners | `table` | Always; rows ≤6, cols ≤4 enforced by QA |
| Framework metrics (no data) | `kpi` | Marked **illustrative**, never `source` |
| Sequence over time | `timeline` | Domain phases, ≤4 phases |
| Ownership | `org-chart` | Domain hierarchy, 3 levels |
| Contradictions in sources | `table` | Only when conflict detector fires |
| Closing | `conclusion` → `references` (if grounded) → `qa` | Fixed epilogue |

The **outline approval** stage lets a human override the order or retitle slides, but the layout/content pairing is kept
so a chart cannot lose its data. [V-RUN] T11

## 3. Geometry and fitting rules

- Margins, gutters, radius and footer chrome come from tokens; a user override is applied identically to canvas and PPTX.
- Every text frame sets `fit: "shrink"` in the exporter and `lineSpacingMultiple: 1.08`; the browser uses the same
  type scale, so preview and file agree.
- Deterministic caps: bullets ≤4, cards ≤4, findings ≤4, timeline ≤5, steps ≤5, tiers ≤4, table 6×4, chart ≤10 points,
  references ≤7. Exceeding a cap is a QA **major** and is auto-repaired by truncation, never by shrinking type below
  legibility.
- Charts draw labels from the data array only; `origin: "source"` is set only when values came from a file, and the UI
  prints "SOURCE DATA" vs "ILLUSTRATIVE" accordingly.

## 4. Template verification (shipped) — see QUALITY_ASSURANCE_PLAN §6

## 4b. Next: responsive text fitting (proposal)

Current fitting is conservative truncation plus PPTX shrink-to-fit. Next step is a measured fitter:

1. `estimateTextHeight()` already estimates wrapped lines from width/font-size (used by the reviewer).
2. Extend it to a **binary search over font size and text length** per container, choosing the largest size that fits
   with ≤10% slack, and feed the chosen size into both renderers.
3. Add per-layout *safe areas* in the registry so QA can assert every object's bounds against them.
4. Golden fixtures: one synthetic slide per layout at minimum/typical/maximum content, asserted in CI (see
   `QUALITY_ASSURANCE_PLAN.md`).

## 5. Brand kits (shipped this increment)

`brand_profiles` stores `{id, name, description, theme_id, overrides jsonb, logo_text, created_at}`. "Save kit" captures
the deck's current theme + overrides; "Apply" writes exactly the same override object the inspector writes, so no renderer
change was needed — the payoff of building tokens first. APIs: `GET/POST /api/brands`, `POST /api/brands/:id` (apply with
`projectId`), `DELETE /api/brands/:id`. Test **T15** verifies that extreme brand overrides still keep WCAG contrast.

## 6. Next: images (proposal)

`image-focus` and `product-showcase` currently use labelled compositional placeholders. Adding real imagery needs a
licence-aware source (company asset library first, generated imagery second), crop/focal-point metadata in `SlideContent`,
and a `addImage({sizing: {type: "cover"}})` branch in the exporter. Until then, the UI states that no imagery is generated.
