# SlideForge design system — “Sophisticated Playful”

Applied to the public product surfaces: landing, creation flow, template gallery, studio editor and presenter mode.
The QA console was removed from the UI (its APIs remain: `/api/system/diagnostics`, `/api/system/template-lab`). **No feature, endpoint or button behaviour was removed or renamed** — the system changes presentation only.

## Tokens

| Token | Value | Usage |
| --- | --- | --- |
| Charcoal | `#171e19` | Primary text, dark surfaces (studio, floating nav, dark cards). Never pure black. |
| Vibrant Red | `#ca0013` | **Actions and critical alerts only**: primary CTAs, FAB, active selector value, live test counts, failures. |
| Gray-Green | `#b7c6c2` | Labels, borders, inactive icons, decorative blobs. |
| Off-White | `#eeebe3` | Page background, FAB cutout border. |
| White | `#ffffff` | Cards, inputs, icon holders. |
| Border | `1px solid rgba(183,198,194,0.28)` (0.2–0.55 by hierarchy) | All cards, nested cards, inputs. |
| Radius | `40px` main cards · `24px` nested items · `16px` bento/chips/inputs · `999px` buttons | Signature soft-but-modern geometry. |
| Shadow | `0 20px 50px -12px rgba(0,0,0,0.08)` | Cards. Red shadow `0 12px 28px -8px rgba(202,0,19,0.35)` reserved for the primary action. |
| Type | **Nunito** 400–900 | Headings 32 px / 900, subheadings 20 px / 900, labels 10 px / 700 uppercase 0.14em tracking. |

Implementation: CSS custom properties + Tailwind v4 `@theme` in `src/app/globals.css`; primitives in
`src/components/ui/kit.tsx`.

## Components

- **Header** — 56 px top padding; left: 12 px uppercase sage label + 30 px black name; right: 48 px circular avatar with a
  red notification badge (saved-deck count) and a secondary action.
- **Horizontal scroll selector** — snap-scrolling row. Inactive: 56×56 white square, 16 px radius, sage/30 border, emoji
  glyph. Active: 160 px charcoal pill with an internal 40 px red circle carrying the value and white status labels.
- **Hero feature card** — white 40 px card, sage/20 blob top-right, 64 px white icon holder, headline, and a nested
  two-column Bento grid (Portion / Texture = saved decks / QA score, plus templates / export), closing with a sage/20 info
  box that reports the real environment state (Gemini, renderer).
- **Bento metric card** — white/80 with 12 px padding, 16 px radius, 10 px uppercase sage title, 14 px bold value and a
  leading 32 px circular icon at 10 % red.
- **Secondary feed card** — 24 px radius, white, sage/30 border, 56 px icon container with a 10 % tint, 18 px extrabold
  heading, circular 40 px trailing button that turns red on hover; used for recent decks.
- **Floating navigation** — fixed 8 px from the bottom edges, 64 px charcoal pill, 48 px touch targets, white for the
  active item and sage for inactive; the centre 56 px red FAB is offset `-32px` with a **4 px off-white cutout border** and
  a red shadow. Desktop centres the bar at `min(560px)`.
- **Buttons** — primary: red fill + red shadow; secondary: white with sage border; dark: charcoal; ghost: transparent.
  All 999 px radius, 800 weight, 0.25 s transitions.
- **Inputs** — white, 16 px radius, sage border, charcoal focus ring; native range/checkbox accents use red.
- **Studio** — charcoal workspace with sage borders, red for save/export/generate actions, 40 px outer radii. On mobile the
  three-pane layout collapses to thumbnails + canvas, and an **Edit** button opens the full inspector as a bottom sheet, so
  no control is desktop-only.
- **Presenter mode** — charcoal stage, sage chrome, red progress bar and actions; unchanged keyboard controls.

## Motion

View transitions at `0.25s ease-in-out` (`@view-transition`), a 0.35 s rise for primary panels, a 1.1 s spinner for
in-flight work, and hover transitions limited to 0.2–0.25 s. No decorative animation competes with slide content.

## Semantic discipline

1. Red is never decorative. It marks actions, alerts, failures and the active selector value. Every other emphasis uses
   charcoal, white or sage.
2. Charcoal substitutes for pure black everywhere, including dark surfaces.
3. The 40 px container radius is preserved on every main card; nested surfaces step down to 24 px and bento chips to 16 px.
4. Icons always sit inside a circular or square holder with balanced padding.
5. Deck previews keep their own template tokens (Inter/Georgia etc.) — the product chrome never recolours a user’s slides.
6. Status language stays honest: skipped tests, missing renderers and absent model keys are shown in sage/charcoal with
   explicit wording, while real failures use red.

## Applied-surface audit (production HTML inspection)

The deployed pages were fetched and inspected for the required primitives:

| Check | Landing | Gallery | Studio | Lab |
| --- | --- | --- | --- | --- |
| Nunito loaded | PASS | PASS | PASS | PASS |
| Off-white page + charcoal type | PASS | PASS | PASS (charcoal canvas) | PASS |
| Red restricted to action/alert | PASS | PASS | PASS | PASS |
| Sage labels / borders | PASS | PASS | PASS | PASS |
| 40 px main containers | PASS | PASS | PASS (`lg:rounded-[40px]` shell) | n/a |
| 24 px nested cards | PASS | PASS | PASS | PASS |
| Floating nav + red FAB | PASS | PASS | n/a (studio toolbar) | PASS |
| 56 px square / 160 px pill selector | PASS | PASS | n/a | n/a |
| Bento metrics + sage info box | PASS | n/a | n/a | n/a |
| All toolbar buttons preserved | — | — | PASS (Generate, Preview, Present, Export PPTX, Undo/Redo, ±Slide, Duplicate, Delete, ↑↓, Edit) | — |

Modal overlays (preview, outline approval, mobile slide controls) are also re-skinned; the mobile studio exposes the full
inspector as a 40 px-radius bottom sheet so no control is desktop-only.

## Verified

- `npx tsc --noEmit` clean after the migration; production build clean.
- All routes render: `/`, `/templates`, `/studio/[id]`, `/present/[id]`, `/system`.
- Functional regression suite unchanged at **15 passed / 0 failed / 2 skipped** after the redesign.
- No browser screenshots were captured in this environment, so pixel-level review of the new UI is **not** claimed.
