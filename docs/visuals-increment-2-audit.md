# Visuals Increment 2 — Phase 0 audit

Environment: Node 22.22.2, npm 10.9.7, Linux, LibreOffice 24.2.7.2 present, **no PostgreSQL**, no browser,
no outbound access to `api.openverse.org` (not on the egress allow-list). Anything needing those is marked *not run*.

## Baseline (recorded before any change)

| Command | Result |
|---|---|
| `npm install` | OK. 351 top-level packages. `npm audit` reports 10 vulnerabilities (1 critical, 5 high, 4 moderate); **not touched**, pre-existing. No lockfile was in the zip. |
| `npm run typecheck` | 0 errors |
| `npm run lint` | **4 errors, 0 warnings, all pre-existing** (`react-hooks/set-state-in-effect` in `AssetsPanel.tsx:71`, `Inspector.tsx:90`, `KnowledgePanel.tsx:65`, `Studio.tsx:72`) |
| `npm run build` | OK (needs only a dummy `DATABASE_URL`; no DB connection at build) |
| `npx tsx scripts/run-diagnostics.ts` | 25 passed, 0 failed, 1 skipped (T12 Gemini, no key) |
| `npx tsx scripts/render-lab.ts` | status=pass, 74/74 cases, mean score 100, 0 overflows, 0 critical |

## `sharp` check (Phase 0 item 2)

`sharp` is imported by `src/app/api/projects/[id]/assets/route.ts:3` and `src/lib/render/analyze.ts:1` but is
**not** in `package.json`. It resolves incidentally: `node_modules/sharp` is version 0.34.5 (Apache-2.0), pulled in
as an optional dependency of `next`. Confirmed in a clean `npm install`. It is declared explicitly in this increment.

## Discrepancies with the brief (verified in source)

1. **Diagram area is not 960×540.** `DiagramView` lays out in an **800×300** box (`SlideCanvas.tsx:310`), while the PPTX
   exporter lays out in **(960 − 2·margin) × 292** at y=196 (`build.ts:1027-1030`). The two renderers already use *different*
   boxes, so even v1 diagrams are not geometrically identical between canvas and PPTX (the canvas scales via SVG viewBox).
   Manual coordinates therefore need one declared design space. Decision: manual `x/y/w/h` are stored in the
   **800×300 diagram design space** and mapped to each renderer's box with a uniform scale + centring.
2. **`layoutDiagram()` emits no collision warnings today.** It emits only "tight in its box" and ">9 nodes" warnings
   (`diagram.ts` warnings array). Collision detection must be *added*, not "kept".
3. **No `drizzle/` migrations directory exists.** The project uses `drizzle-kit push` (README:123). A migration
   generated now will be the first committed one; it is a baseline-plus-delta, see the final report.
4. `package.json` name is `nextjs-postgresql-template` (template leftover). README mentions a `/system` page; `src/app`
   has only `api`, `present`, `studio`, `templates` (no `system` route). Not fixed (unrelated).
5. `T14` says "33 themes × 26 layouts"; `LAYOUT_IDS` in `types.ts` has **26** ids (Prompt 2 says 25). Counted from source: 26.
6. SVG uploads are accepted **raw** (`assets/route.ts:12`, `ALLOWED` includes `image/svg+xml`; `sharp` metadata failure is
   tolerated for SVG at line ~96) and embedded as-is by the exporter. Unsanitised SVG is stored today.
7. URL import (`assets/route.ts` JSON branch) has an https check only: **no private-IP/redirect/SSRF guard**,
   content-length is checked only if the header is present, and metadata is not stripped.

## Matrix: asked for → status → evidence

| Asked for | Status | Evidence |
|---|---|---|
| Diagram zod model v1, 12 types, ≤14 nodes / ≤24 edges | exists | `diagram.ts` `diagramSchema` |
| Diagram model v2 (x/y/w/h, anchors, waypoints, layout flag) | missing | `version: z.literal(1)` |
| `migrateDiagram` | missing | — |
| All read paths via one normaliser | missing | readers: `SlideCanvas.tsx:310,527`, `build.ts:1024`, diagram route, `restoreVersion` (`repo.ts:335`, copies raw jsonb) |
| Collision warnings | missing | see discrepancy 2 |
| Manual layout / clamping | missing | `layoutDiagram` is grid-only |
| Mermaid-subset parser | exists | `parseDiagramSource` (flowchart/graph, sequence, timeline, mindmap) |
| `diagramToMermaid` | exists | `diagram.ts` |
| Native diagram in PPTX | exists | `build.ts:1022 renderDiagram`, T25 |
| Diagram route forces layout `diagram` | exists | `diagram/route.ts:50` |
| `update-spec` action | missing | route has `from-content`, `source`, and raw `spec` fallthrough |
| React Flow editor / adapter | missing | no `@xyflow/react` in `package.json` |
| Real Mermaid (client) / image diagrams / SVG sanitiser | missing | no `mermaid` dependency; no `diagram-svg` kind |
| `content.diagram.render` flag | missing | not in `DiagramSpec` |
| Image assets table (base64 in Postgres) | exists | `schema.ts` `assets`, `kind` text default `image` |
| Image `fit` cover/contain | exists | `types.ts` `image.fit`; `build.ts:1128` |
| Image `crop` / `focal` | missing | not in `types.ts` |
| Alt text required before attach | partial | alt is stored (`altText`), not enforced |
| Openverse proxy with licence/creator | exists | `api/assets/search/route.ts` |
| SSRF-hardened import | missing | discrepancy 7 |
| `VisualIntent` per slide | missing | grep for `visualIntent`/`needsVisual`/`imagePrompt` across `src/` returns nothing. `src/lib/render/visual.ts` is the DB-backed deck → PNG QA renderer, not intent logic; `generate/blueprint.ts` and `ai/deck-writer.ts` contain no per-slide visual decision. (`image.prompt` exists only as a placeholder caption field in `types.ts`.) |
| `ImageProvider` interface | missing | — |
| Diagram inside other layouts | missing | `SlideContent.diagram` is rendered only by `case "diagram"` (`SlideCanvas.tsx:526`, `build.ts:1212`) |

The matrix does not contradict section 1 of the brief apart from the five items above, which change how phases are built.
