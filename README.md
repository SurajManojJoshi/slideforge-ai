# SlideForge AI — Intelligent Presentation Engineering Studio

> Built by **Suraj Joshi** · [LinkedIn](https://www.linkedin.com/in/suraj-joshi-0a914a281) · [GitHub](https://github.com/SurajManojJoshi)
> Powered by **Google Gemini** (optional, server-side) with a deterministic layout and validation core.

SlideForge turns a topic, uploaded documents or a spreadsheet into a logically sequenced deck, checks the layout
deterministically, repairs what fails, then exports a **genuine, editable PowerPoint file** that is re-opened and
structurally validated before download.

It is an original Next.js implementation, not a wrapper around any existing project. The engineering ideas were
borrowed (plan → evidence → outline → design → render → validate → repair → deliver); no third-party code or assets
were copied.

---

## 1. What is actually implemented (verified)

| Capability | Status | Evidence |
| --- | --- | --- |
| Topic → structured deck | Working | `T01`, `T02` in the live test suite |
| Source-grounded generation (PDF/DOCX/PPTX/XLSX/CSV/MD/TXT) | Working | `T03`, `T04`, `T09` |
| Numeric-series detection + charts from real values | Working | `T03` (chart values compared to source) |
| Deterministic layout validation (overflow, density, contrast, duplicates, provenance) | Working | `T06` |
| Bounded repair that only touches failing slides | Working | `T06`, `T10` |
| Native editable PPTX (text frames, shapes, tables, charts, notes) | Working | `T08` + regenerated archive check |
| PPTX integrity re-validation (ZIP/OOXML, slide count, notes parts, relationships) | Working | `T08`, every export |
| 25 layout archetypes × **48 original template systems** | Working | `T07`, `T14`, `T16` |
| Editor: autosave, undo/redo, add/duplicate/delete/reorder, layout + theme switch, per-slide regenerate | Working | `/studio/[id]` |
| **Build in the studio**: "Create" / "Edit presentation" open the studio at once (`/studio/new`); upload, read, research, plan, write, design, check and PowerPoint build run there step by step (planned slides, then each real slide), then the editor takes over. Light/Dark always follows the home page's choice (no switch in the editor or on the download page) | Working | `npm run test:e2e:create` |
| Source provenance slides with document locators | Working | `T04`, `T09` |
| **Outline approval before generation (no model spend)** | Working | `T11` + `POST /api/projects/plan` |
| **Presenter mode** (`/present/[id]`, keyboard, notes, thumbnails, timer) | Working | build + route smoke test |
| **Template test laboratory** (25 layouts × 48 themes → native PPTX, archive-verified) | Working | `T14`, `POST /api/system/template-lab` |
| **Version history** (full snapshots, reversible restore, bounded ring of 20) | Working | `project_versions` + API smoke test |
| **Brand kits** and **72 layout aliases** for imported outlines | Working | `T15`, API smoke test |
| **Generate / Transform / Research** entry points | Working | creation flow |
| **Template gallery** — search, 12 categories (incl. School & kids, Health, nature & social good), light/dark, formality, density, audience, favourites, recents, 4-slide preview, apply-in-place | Working | `/templates` · `T16` |
| **Smart template matching** (deterministic: topic, audience, purpose, tone, length) | Working | `T16` |
| **Template stress laboratory** (long titles, dense tables, 10-point charts, multilingual) | Working | `T17` |
| **Rendered-slide QA** — 1280px PNG from export geometry, 73-case sweep, collision/overflow detection | Working | `T23`, `T24`, `scripts/render-lab.ts`, studio Visual tab |
| **Diagram engine** — 12 types, Mermaid-subset parser, deterministic layout, native PPTX shapes + arrow connectors | Working | `T25`, studio Assets tab |
| **Image assets** — upload, Openverse search with licences, insert/replace/remove, embedded in export | Working | `T26`, studio Assets tab |
| File security (type/size/malformed/traversal rejection) | Working | `T05` |
| Gemini provider with retries, timeouts, JSON schema validation, error mapping | Implemented, unexercised without a key | `T11` reports *skipped* when `GEMINI_API_KEY` is absent |
| LibreOffice pixel rendering | Not available in this runtime | `T12` reports *skipped* and explains the fallback |
| OCR for image-only PDFs | Optional dependency, not installed | explicit rejection message rather than silent empty output |

Run the suite yourself: `npx tsx scripts/run-diagnostics.ts`, or `POST /api/system/diagnostics`. The QA console is no longer part of the public UI (API + CLI only), by product decision.

---

## 2. Architecture (and a documented deviation from the original brief)

The master specification proposed Python/FastAPI + React/Vite + SQLite. This sandbox is a managed **Next.js App Router +
Drizzle ORM** runtime (embedded PGlite by default, external PostgreSQL optional), so the architecture was adapted rather than forced:

```
src/
  app/                     routes + app shell
    page.tsx               studio landing / new-deck workflow
    studio/[id]/page.tsx   presentation editor
    (no /system page: diagnostics are API + CLI only, see section 1)
    api/
      projects/…           CRUD, generation, slide CRUD/reorder/autosave, export, validate
      documents/           multipart upload + extraction
      system/capabilities  provider / renderer / OCR / limits probe
      system/diagnostics   runs the real test suite
  components/
    SlideCanvas.tsx        one renderer for all 25 layouts (container-query scaled, 960×540 design space)
    studio/Studio.tsx      editor shell: toolbar, thumbnails, canvas, autosave, undo/redo, preview
    studio/Inspector.tsx   content/design/sources/QA panels
    studio/ContentEditor.tsx  per-layout structured editors
  db/                      Drizzle schema (`projects`, `slides`, `documents`, `presentation_exports`, `generation_runs`, `revisions`)
  lib/
    generate/blueprint.ts  deterministic narrative planner + copywriter (topic/documents → slide specs)
    generate/profiles.ts   six domain narrative profiles (tech, strategy, research, finance, product, education)
    generate/evidence.ts   fact extraction, scoring, numeric series, contradiction detection
    documents/extract.ts   validated multi-format extraction, chunking, locators, OCR detection
    ai/gemini.ts           provider abstraction: bounded retries, timeout, schema validation, error codes
    ai/deck-writer.ts      model rewrite over a fixed structure (language only — never data or geometry)
    pptx/build.ts          native OOXML builder (pptxgenjs)
    pptx/validate.ts       independent archive validation (JSZip)
    validation/review.ts   layout QA rules + targeted repair
    pipeline.ts            the ten-agent orchestrator with stage logging
    export.ts              manual export rebuild path
    diagnostics.ts         the executed local test suite
```

Python-only libraries were replaced by maintained Node equivalents: `unpdf` (PDF), `mammoth` (DOCX), `xlsx`
(XLSX/CSV), `jszip` (PPTX read + archive validation), `pptxgenjs` (native PPTX write), `zod` (schema validation).
LibreOffice is *detected*, never assumed.

### Presentation specification

A deck is a `project` + ordered `slides`. Each slide stores a `layout` id, a title, a purpose, speaker `notes`, a typed
`content` JSON object (bullets, cards, columns, timeline, steps, tiers, hierarchy, chart, table, metrics, quote, code,
formula, findings, comparison, image, references), and `sources` (document provenance). This is the single source of
truth for the canvas preview, the editor and the PPTX export.

### Deterministic-first orchestration

1. **Intent Analyst** — brief from explicit user inputs + source inventory.
2. **Research Analyst** — evidence extracted from uploads only; contradictions flagged.
3. **Storyline Architect** — narrative beats chosen by domain and slide budget; every slide gets one job.
4. **Content Writer** — Gemini rewrites copy *inside the fixed structure* when configured, otherwise the deterministic
   blueprint writes it; failure falls back visibly, never silently.
5. **Visual Designer** — theme tokens drive canvas + export.
6. **Diagram & Data Specialist** — charts only from numeric series found in files.
7. **Quality Reviewer** — geometry/density/contrast/duplicate/provenance rules.
8. **Visual Inspector** — renderer capability probe; geometric checks when pixels are unavailable.
9. **PowerPoint Engineer** — native OOXML build.
10. **Final Delivery Manager** — archive re-opened, slide/notes counts verified, artifact stored.

The repair loop is bounded to **3 passes**, applies deterministic fixes only to failing slides, and is followed by a
fresh export and a fresh archive validation.

---

## 3. Running locally

```bash
cp .env.example .env         # optional: GEMINI_API_KEY. No database setup needed
npm ci                       # the lockfile is in sync; `npm install` also works
npm run dev                  # http://localhost:3000 — creates ./.data/slideforge-db on first start
npx tsx scripts/seed.ts      # optional: generates a real sample deck + samples/*.pptx (stop `npm run dev` first)
```

**Where your data lives.** With `DATABASE_URL` empty, all decks, templates, sources and exports are stored as plain
files in `./.data/slideforge-db` (override with `SLIDEFORGE_DATA_DIR`). Back it up or delete it like any folder.
Only one process can use that folder at a time, so stop the dev server before running scripts that read it.
Set `DATABASE_URL` to use an external PostgreSQL server instead; the schema and queries are the same. `npm run build`
creates or updates its tables first (for `npm run dev` alone, run `node scripts/migrate.mjs` once).

Production check: `npm run build && npm run start`.
Live tests: `npx tsx scripts/run-diagnostics.ts` (exit code 1 if any test fails) or `POST /api/system/diagnostics` (closed in production unless `SLIDEFORGE_ENABLE_SYSTEM_API=1`).

### Google AdSense on the download page

After a successful export the editor opens `/download/<project>/<export>`, which starts the PPTX download (with progress,
size/ZIP-signature checks, retry and a direct-link fallback) and, **only when configured**, shows one responsive ad unit
in its own labelled section well below the download button.

1. Set `ADSENSE_CLIENT` (`ca-pub-…`) and `ADSENSE_SLOT_DOWNLOAD` (numeric ad-unit id) in `.env` and restart — no rebuild needed.
   With either missing or malformed, no ad markup is rendered and Google is never contacted.
2. `/ads.txt` is generated from `ADSENSE_CLIENT`; confirm it in AdSense → Sites.
3. Failure isolation: the ad script is loaded once per page, never touches the download code path, and if it is blocked,
   slow, unfilled or throws, the ad area simply disappears. Ads are never shown next to a download error or an unverified export.
4. `ADSENSE_TEST=on` serves Google test ads on staging (never in production). `ADSENSE_NON_PERSONALIZED=1` requests non-personalised ads.
5. EEA/UK/Swiss visitors need a Google-certified consent banner (e.g. Google Funding Choices, free in AdSense → Privacy & messaging)
   before personalised ads: use Google's GDPR message (see below). `ADSENSE_CONSENT=banner` adds a simple banner for other regions.

### AdSense across the site (Auto ads, manual units, consent)

| Setting | Effect |
| --- | --- |
| `ADSENSE_CLIENT` | Publisher id. Adds `<meta name="google-adsense-account">` to every public page (site verification) and serves `/ads.txt`. |
| `ADSENSE_ENABLED=0` | Master switch: no meta tag, script, ad units or banner anywhere (ids can stay in place). Unset = on. |
| `ADSENSE_AUTO_ADS=1` | Loads the AdSense script once in `<head>` on every public page so Auto ads (enabled in AdSense) can run. |
| `ADSENSE_SLOT_*` | Manual, responsive units (`AdSlot`) on home, templates, tool pages and the download page. |
| `ADSENSE_CONSENT=banner` | SlideForge's cookie banner: no ad request until the visitor chooses; "decline" = non-personalised ads. "Cookie settings" in the footer reopens it. |

- One script per page, always: Auto ads and every manual unit share a single loader (`prepareAds` in
  `src/components/ads/AdSense.tsx`), which sets the consent/personalisation flags **before** the script loads.
- Public pages only. The editor, presenter and template editor never render the script; if a visitor arrives there by
  in-app navigation from a page that loaded it, the page reloads once so the working area is ad-free. In AdSense, also add
  **Page exclusions** for `/studio/*`, `/present/*` and `/templates/*/edit` so Auto ads never target them.
- Consent: the built-in banner is not a Google-certified CMP. For visitors in the EEA, UK and Switzerland, turn on
  Google's free GDPR message (AdSense → Privacy & messaging) and leave `ADSENSE_CONSENT` empty.
- Pages Google reviews: `/about`, `/contact` (set `SLIDEFORGE_CONTACT_EMAIL` to list an email address), `/terms`,
  `/privacy` (cookies, storage and advertising) and `/ads.txt`, all linked from every footer. The terms are a plain-language
  starting point; have them checked for your jurisdiction.
- Tests: `scripts/unit/ads.test.mjs` and `node scripts/e2e-site.mjs` (pages, footer, meta tag, single script, consent
  gating, ad-free editor; uses a scratch database and blocks requests to Google).
Regression tests: unit checks in `T43` (`npx tsx scripts/run-diagnostics.ts`) and a Chromium end-to-end suite,
`scripts/e2e-download-ads.mjs` (blocked / hanging / unfilled / throwing ad script, mobile + desktop layout, single script load,
error + retry, truncated download, full Studio → download flow).

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | no | Leave empty to keep everything in local files (default). Set it to use an external PostgreSQL server |
| `SLIDEFORGE_SITE_URL` | for SEO | Public address (e.g. `https://slides.example.com`) used for canonical links, `/sitemap.xml` and `/robots.txt`. Default `http://localhost:3000` |
| `ADSENSE_SLOT_TOOLS` | no | Ad unit for the free tool pages; falls back to `ADSENSE_SLOT_SITE` |
| `SLIDEFORGE_DATA_DIR` | no | Folder for the local file storage. Default `./.data/slideforge-db` |
| `GEMINI_API_KEY` | no | Enables Gemini copywriting. Absent → deterministic engine, labelled in the UI |
| `GEMINI_MODEL` | no | Default `gemini-2.5-flash`; any model id available to your key |
| `GEMINI_MODEL_OPTIONS` | no | Comma-separated ids offered in diagnostics/capability output |
| OCR (`tesseract.js`) | no | Install to enable scanned-PDF fallback |
| `SLIDEFORGE_IMAGE_PROVIDER` | no | `auto` (default), `pollinations`, `sdwebui`, `comfyui` or `offline`. See [AI images](#ai-images) |
| `SLIDEFORGE_POLLINATIONS_TOKEN` | no | Free Pollinations.ai token: removes the small watermark from online pictures |
| `SLIDEFORGE_POLLINATIONS_MODEL` | no | Pollinations model, default `flux` |
| `SLIDEFORGE_SD_URL` | no | Your own Stable Diffusion WebUI (AUTOMATIC1111 / Forge / SD.Next, started with `--api`), e.g. `http://127.0.0.1:7860` |
| `SLIDEFORGE_COMFYUI_URL`, `SLIDEFORGE_COMFYUI_CHECKPOINT` | no | Your own ComfyUI, e.g. `http://127.0.0.1:8188`, plus the model file name it should load |
| `SLIDEFORGE_SD_MAX_SIDE`, `SLIDEFORGE_SD_STEPS`, `SLIDEFORGE_SD_SAMPLER`, `SLIDEFORGE_SD_TIMEOUT_MS` | no | Local generation tuning: longest side (default 768, upscaled afterwards), steps (24), WebUI sampler (`DPM++ 2M Karras`), timeout (180000 ms) |
| `SLIDEFORGE_DISABLE_WEB_IMAGES` | no | `1` = never send image descriptions online; only the offline abstract style works (unless a local server is set) |

Secrets are read only in server modules. No `NEXT_PUBLIC_*` credential exists, and the upload route never exposes raw
file bytes or API keys in responses or logs.

---

## Writing engine (offline, no API key)

`src/lib/generate/` — deterministic, inspectable, tested by `T44`–`T50` in the diagnostics suite.

| Capability | How it works |
| --- | --- |
| Context understanding (`understand.ts`) | Strips request phrasing, writes the subject naturally ("AI in modern healthcare", not "ai in…"), scores 8 domains (incl. healthcare and sustainability) instead of first-match, detects deck type (explain / pitch / technical / decision), audience style and plural subjects for verb agreement. Reasons are logged in the run history. |
| Storytelling engine (`arcs.ts`) | Beginning → middle → end arcs: **students** (why it matters → what it is → key ideas → how it works → real examples → milestones → challenges → takeaways → quiz), **teachers** (+ objectives, timed lesson plan, class activity, teaching notes), **investors** (problem → solution → why now → market → business model → traction → competition → go-to-market → team → the ask). Business and technical decks keep the original decision storyline. |
| Research-based content (`research.ts`, `research-store.ts`) | Optional Wikipedia research: only the topic is sent; the article is stored as a normal, removable source with link and CC BY-SA licence on the provenance slide; researched once per deck; any failure falls back to offline. Disable per deck (form) or per server (`SLIDEFORGE_DISABLE_WEB_RESEARCH=1`). |
| Automatic summarisation + real examples (`summarize.ts`) | Extractive: definition, ranked key points (article lead preferred), one concept per section, steps taken in source order from the process section, examples from explicit cues ("for example", "is used in"), challenges, benefits, dated milestones. Sentences are shortened only at clause boundaries — never cut mid-phrase, never paraphrased into new claims. |
| Script writer (`script.ts`) | Every slide's speaker notes = `SAY:` spoken talk track written from the slide (with a transition to the next slide) + `TIP:` delivery advice + `TIME:` estimate. **Script** button in the studio shows the full timed speech; download `.txt` / `.md` from `GET /api/projects/:id/script?format=txt|md`. Edit a slide's `SAY:` notes to change its part of the speech. |
| Consistency + professional language (`consistency.ts`, `quality.ts`) | Points repeated on later slides are removed (never emptying a slide; summaries may restate); the same metric with different values on two slides is flagged and footnoted; acronym casing, "a/an", filler words fixed in English only (meaning-carrying words like "just" are kept). |
| Smart slide count | "Auto" next to the slide slider: length from deck type, audience, depth and how much real material exists, with the reason logged. |

Without sources or research the engine never invents facts: learner decks become question-led frameworks and pitch decks
use labelled placeholders ("Add your figure").

## Free tools (SEO landing pages)

Nine free tools, each with its own page at `/tools/<slug>` (index at `/tools`, linked from the home page). Every page has a
keyword title and description, a canonical URL, Open Graph tags, JSON-LD (`SoftwareApplication`, `FAQPage`,
`BreadcrumbList`), a working tool, how-to steps, an FAQ and related tools. `/sitemap.xml` lists the public pages and
`/robots.txt` keeps the editor, presenter, downloads and API out of search. Set `SLIDEFORGE_SITE_URL` before going live.

| Tool | Page | How it works |
| --- | --- | --- |
| AI PPT Generator | `/tools/ai-ppt-generator` | The main deck form |
| PDF to PPT | `/tools/pdf-to-ppt` | Deck form in transform mode with a required PDF upload |
| AI PPT Redesign | `/tools/ai-ppt-redesign` | Transform mode with a `.pptx` upload and a style picker; the original file is not changed |

**Transform mode = rebuild.** The home form's "Edit presentation" button, PDF to PPT and PPT Redesign send
`settings.rebuild: true` (and no web research). The deck then follows the file itself (`src/lib/generate/rebuild.ts`): a
PowerPoint keeps one slide per source slide; a Word file splits at its heading styles; a PDF or text file splits at short
heading lines. Its own words stay in its order (no rewording or repeat removal; spoken notes are still written for the
Script panel); long sections continue on a second slide; at most 24 slides. The deck title is the file's own first heading
(`src/lib/documents/title.ts`, returned by `POST /api/documents` as `suggestedTitle`) unless a title is typed.
| AI Presentation Script Writer | `/tools/ai-presentation-script-writer` | `POST /api/tools/script`: upload a `.pptx`/PDF or paste slide text and get a timed speech (`script.ts`); `.txt`/`.md` download |
| AI Diagram Generator | `/tools/ai-diagram-generator` | Lines, `A -> B` arrows, indented mind maps, `Q1: …` timelines or Mermaid → live preview; `POST /api/tools/diagram` returns a one-slide `.pptx` with native, editable shapes; copy as Mermaid |
| AI Infographic Generator | `/tools/ai-infographic-generator` | Runs in the browser: statistics, steps, comparison or key-point graphics in any theme's colours; SVG/PNG download |
| AI Presentation Summarizer | `/tools/ai-presentation-summarizer` | `POST /api/tools/summarize`: `.pptx`/PDF/Word/Markdown/text → key points with slide/page references, steps, benefits, slide-by-slide lines; `.md`/`.txt` download |
| AI Pitch Deck Generator | `/tools/ai-pitch-deck-generator` | Deck form preset to the investor arc and a pitch theme |
| AI Lesson Presentation Generator | `/tools/ai-lesson-presentation-generator` | Deck form preset to the teacher arc (objectives, timed plan, activity, quiz) |

The script, summary and diagram endpoints are stateless: input is processed in memory and never stored. Tools that build
a deck save it like any other (it appears in the studio and in "Recent decks"). Everything is extractive and
deterministic: no tool invents facts or numbers. Catalogue: `src/lib/tools/catalog.ts`; tests: `scripts/unit/tools.test.mjs`
and `node scripts/e2e-tools.mjs http://localhost:3000`.

## 4. Workflows

### Topic → presentation
Brief the studio on `/` (topic, audience, purpose, tone, slide count, theme, optional files). With **Review the outline**
enabled, the request first returns a keyed, editable outline (no model call): retitle, reorder, remove or append slides,
then approve to run the pipeline. Uncheck it to generate immediately. Either path persists slides, builds the PPTX and
stores a validated export before opening the editor.

### Presenter mode
`/present/[id]` from the toolbar or preview overlay: ←/→/space/Home/End navigation, `N` notes, `O` thumbnails, `F`
fullscreen, elapsed timer, progress bar, per-slide source line.

### Document → presentation
Attach up to six files when creating a deck, or upload them later in the editor's **Sources** panel (then regenerate).
Extraction records locators (PDF page, source slide, sheet name), chunks the text, scores extracts against the topic,
detects numeric series, and flags contradictory values. A **Sources & provenance** slide is generated with real file
names and locators. No live web research is claimed and no citation is invented.

### Editing
Autosave (650 ms debounce), undo/redo, add/duplicate/delete/reorder, per-slide regeneration, layout switching, 12
themes plus live token overrides (colours, fonts, margin, radius, footer). Every control mutates the real model through
the API; there are no decorative controls. **Export PPTX** rebuilds and re-validates; **Run inspection + repair**
reviews, fixes and re-exports.

### PowerPoint output
16:9 `LAYOUT_WIDE`, native text frames, shapes, tables, charts (`addChart` with numeric arrays) and speaker notes.
Charts are never image-based, and slide images never replace native elements automatically. The one exception is an
**infographic**, which is a picture and is only made when you ask for it (the slide's text stays stored).

### AI images
Editor → **Media** → **✨ AI images**. Pick one picture style for the whole deck (cinematic photo, corporate photo, flat
illustration, 3D isometric, watercolour, technical line art, or **Abstract (offline)**), then **Generate 3 pictures** for
a slide, **More like this**, **Backgrounds**, **Infographic**, or **Illustrate the whole deck** (up to 5 slides per click).

- **Who draws the pictures.** With no settings, the free online service Pollinations.ai is used. Only the picture
  description is sent, never your slides or files. Without a token, pictures carry a small "pollinations.ai" mark in a
  corner, which the app flags. Set `SLIDEFORGE_SD_URL` or `SLIDEFORGE_COMFYUI_URL` to use your own Stable Diffusion
  instead. A configured local server is **never** silently replaced by the online service: if it is down, you get a
  clear error. The Abstract style is always drawn on this computer.
- **Prompts** come from the slide and the deck topic, turn abstract titles into drawable scenes (risks → a shield,
  growth → a rising path), use the deck's colours and always ask for no text, logos or watermarks.
- **Quality check** (pixels only): rejects undecodable, small, distorted, blank, too-dark/too-bright and blurry pictures
  and retries with a new seed. It cannot tell whether a picture shows the right subject or contains text.
- **Placement**: beside the text on light text slides, as the main picture on *Image focus*, as a soft background with
  an adjustable readability veil on cover/section/quote/card slides, and nothing on charts, tables and other data
  slides. Crops are centred on the picture's subject. Backgrounds and pictures are exported to PowerPoint exactly as
  shown.
- **Infographics** redraw a slide's own numbers, steps, columns or points as a themed picture. Nothing is invented.

Tests: `npm run test:unit` (`scripts/unit/images.test.mjs`) and, against a running app,
`node scripts/e2e-images.mjs http://localhost:3000` (add `--online` to include one real Pollinations picture).

---

## 5. Known limitations (stated, not hidden)

- **No pixel rendering here.** LibreOffice is absent, so visual inspection is deterministic geometry plus OOXML
  archive validation. The UI and the capabilities API report this instead of claiming screenshot review.
- **OCR is optional.** Without `tesseract.js`, image-only PDFs are rejected with a clear message; text PDFs work.
- **Web research is Wikipedia only, and optional.** When enabled, one Wikipedia article per deck is fetched and cited;
  there is no general web crawling and no fabricated citation. Extractive summaries are only as good as the source text.
- **PPTX import is text-extraction only.** Original masters/themes are not preserved; transformation produces a new
  deck in a SlideForge design system.
- **AI images are optional and imperfect.** Online pictures need internet and carry a watermark without a free token;
  the quality check measures pixels only (no vision model, no OCR), so a picture can still miss the subject or contain
  stray lettering. Without a picture, `image-focus`/`product-showcase` use clearly labelled composition placeholders.
- **Model role is bounded.** Gemini writes language, never chart numbers, geometry or citations. Unconfigured keys
  leave the deterministic engine in place, visibly labelled.
- **Single tenant.** No authentication, per-user isolation or retention policy; do not upload confidential material to
  a shared deployment.
- **Deterministic copy is framework-driven.** For high-specificity prose, attach sources and/or configure Gemini.

---

## 6. Deliverables in this repository

- Working fullstack app (landing, editor, QA console, 13 API endpoints).
- `samples/*.pptx` — a 12-slide sample deck generated by the real pipeline (also seeded in the database).
- `docs/FEATURE-MATRIX.md` — capability comparison and attribution/verification notes.
- `docs/TEST-RESULTS.md` — the actual executed test output.
- `docs/VISUALS_ENGINE.md` — image & diagram engine: shared diagram model, Mermaid-subset parser, native PPTX shapes,
  Openverse-backed assets, tests and limits.
- `docs/RENDERED_SLIDE_QA.md` — rasterised rendered-slide validation, measured text fitting, visual regression lab,
  defects found and remaining limits.
- `docs/CONTEXT_AND_CONTENT_ENGINE.md` — context store, hybrid retrieval, coverage report, content engine, AI slide editor,
  executed results and known limits.
- `docs/design/DESIGN_SYSTEM.md` — the applied “Sophisticated Playful” system: tokens, components, radius/shadow rules,
  semantic colour discipline and the mobile collapse behaviour.
- `docs/templates/` — `TEMPLATE_LIBRARY.md` (33 systems, architecture, executed results), `LICENSING.md`
  (sourcing rules and third-party evidence status), `IMPORT_USER_TEMPLATES.md` (designed import process and current limits).
- `docs/reverse-engineering/COMPETITIVE_MATRIX.md` — functional study of Gamma/Canva/Beautiful.ai/PowerPoint/Figma/Pitch
  mapped to shipped, partial and not-implemented SlideForge capabilities.
- `docs/reverse-engineering/` — the eight audit deliverables (updated with fetched source evidence): product matrix, repository audits, architecture findings,
  design engine plan, editor plan, QA plan, roadmap, references & licences (each finding labelled verified vs proposed).
- `.env.example`, this README, `scripts/seed.ts`, `scripts/run-diagnostics.ts`.


## Custom templates

Open **Templates → My templates** to create a template (blank, copy of a built-in, from a brand kit, or by describing a look), edit it
at `/templates/:id/edit`, and apply it to a deck with a before/after preview. A deck keeps its **own copy** of the template it was
given, so editing or deleting a template never changes an existing deck; use *Check for updates* in the studio to adopt a newer version.

* There is no sign-in yet: templates are shared across the workspace and per-user privacy is **not** enforced.
* Layout variants change colours, type size, margins and chrome per layout; they cannot move or add elements.
* Migrations: `drizzle/0000_baseline.sql` → `0001_assets_source_text.sql` → `0002_custom_templates.sql`. Existing databases created with
  `drizzle-kit push` are recognised: `node scripts/migrate.mjs` (part of `npm run build`) runs only what is missing.
* Design: `docs/template-builder-audit.md`. Visuals: `docs/VISUALS_ENGINE.md`, `docs/visuals-openverse-notes.md`.


---

## Deployment (local-first, no external services)

**Requirements:** Node.js 22+, a host with a **persistent disk** and a **single long-running Node process**.
The embedded database (PGlite) keeps files in `SLIDEFORGE_DATA_DIR` (default `./.data/slideforge-db`) and only one
process may open that folder. Serverless/ephemeral hosts (for example Vercel functions) are therefore not suitable
unless you set `DATABASE_URL` to an external PostgreSQL server.

**Netlify:** set `DATABASE_URL` in the site's environment variables and deploy. `netlify.toml` runs `npm run build`, which
creates the tables and stops with a clear message if `DATABASE_URL` is missing. Netlify limits uploads to about 4.5 MB and a
request to 60 seconds.

**Vercel:** connect a Neon database to the project (it adds `DATABASE_URL` for you), set `SLIDEFORGE_SITE_URL` to the site's
address and deploy. The same 4.5 MB upload limit applies; a request may take up to 5 minutes.

```bash
npm ci                           # reproducible install from package-lock.json (needs access to cdn.sheetjs.com for xlsx)
npm run build
SLIDEFORGE_ACCESS_PASSWORD='choose-a-long-password' npm run start   # run from the project root (migrations are read from ./drizzle)
```

- Single user on your own machine: leave `SLIDEFORGE_ACCESS_PASSWORD` empty; nothing changes.
- Anyone else can reach the server: set `SLIDEFORGE_ACCESS_PASSWORD`. All pages and APIs then require HTTP Basic
  credentials (any user name, that password). This is one shared password, **not** per-user accounts; all users who know it
  see the same decks. Use a reverse proxy with HTTPS in front, because Basic credentials are only protected by TLS.
- Health check: `GET /api/health` (always public).
- Heavy laboratory endpoints (`/api/system/diagnostics`, `template-lab`, `render-lab`) are closed in production unless
  `SLIDEFORGE_ENABLE_SYSTEM_API=1`.
- Backups (stop the app first): `npm run backup -- --out ./backups`, restore with `npm run restore -- ./backups/slideforge-<timestamp>`.
  Restore verifies file count/size and keeps the replaced folder as `<data dir>.pre-restore-<timestamp>`.
- Unit tests that need no dependencies: `npm run test:unit`. Full live suite: `npm run diagnostics`.
- Real create/edit run in a browser (after `npm run build`): `npm run test:e2e:create`. It starts its own server on port
  3012 with an empty scratch database, presses "Create presentation" with a topic and "Edit presentation" with a
  PowerPoint, a PDF and a Word file it makes itself, checks each deck's slides against the input, and samples the studio's
  build view while each one is made (studio opens at once, every step runs, planned slides first, then the real slides one
  by one, the creation animation plays, then the editor opens).


---

## Languages (offline)

No model or network is used for any of this (`src/lib/i18n/languages.ts`, `src/lib/text.ts`).

- **Source text in any script is understood**: sentence splitting, word segmentation (Chinese/Japanese/Thai via the runtime's built-in ICU
  `Intl.Segmenter`), retrieval, duplicate detection and keyword extraction work for Latin (including accents), Cyrillic, Greek,
  Devanagari and other Indic scripts, Arabic, Hebrew and CJK. Uploaded file names keep their script.
- **Language selection**: an explicit non-English choice in the form wins. If the form is left on its English default and "auto" is on,
  confidently non-English sources select the language. Detection covers 25 languages (script analysis plus stop-word voting).
- **What is localized**: the fixed slide titles (agenda, sources, Q&A), their eyebrows, the title-slide date, and everything quoted from
  your sources. Label packs exist for English, Spanish, French, German, Portuguese, Italian, Dutch, Turkish, Indonesian, Russian, Hindi,
  Marathi, Arabic, Chinese, Japanese and Korean; other detected languages fall back to English labels. The labels have not had a
  native-speaker review.
- **What is NOT localized**: the Blueprint engine's own narrative sentences (profiles, speaker notes, bullet prose) are still English.
  A Hindi deck without Hindi sources is therefore a mix. A Gemini key rewrites copy in the target language if you choose to configure one.
- When the topic and a source are in different languages, topic-word relevance filtering is skipped for that source and a warning says so.
- Known gaps: Devanagari/Arabic-Indic digits are not recognised as numbers by the statistic detector; RTL layout direction in the canvas and
  PPTX is not implemented; `<html lang>` is fixed to `en`.
