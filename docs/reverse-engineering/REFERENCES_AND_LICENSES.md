# References & licenses

> **Correction (2026-11-01):** the entries for `tomoro-ai/ppt-master-tomoro` and `veasion/AiPPT` below are *not* the repositories requested (`hugohe3/ppt-master`, MIT, and `LRriver/AIPPT`, Apache-2.0), and reveal.js was never audited. See [AUDIT_ADDENDUM_2026-11-01.md](AUDIT_ADDENDUM_2026-11-01.md).

## Evidence sources used in this audit

| Source | What was read | Label |
| --- | --- | --- |
| GitHub REST API `/repos/{owner}/{repo}` | license, stars, language, `pushed_at`, topics, description | [V-API] |
| GitHub REST API `/repos/{owner}/{repo}/contents` | default-branch top-level tree (and `servers/` for Presenton) | [V-API] |
| `raw.githubusercontent.com` README (Presenton, PPTAgent) | section headings | [V-API] |
| This repository | source files, `package.json`, installed `pptxgenjs` typings | [V-CODE] |
| Executed test suite | 11 passed, 2 skipped | [V-RUN] |

**Not accessed:** commercial product internals (Gamma, Figma Slides, Canva, Beautiful.ai, Pitch) — no cloning, scraping,
authenticated access, paywall circumvention or proprietary extraction. Their capability rows are vendor documentation
only ([D-DOC]) and are not evidence about internal implementation. No repository was built or executed here.

## Audited repositories

| Repository | License | Audited | Notes |
| --- | --- | --- | --- |
| `presenton/presenton` | Apache-2.0 | metadata, tree, README headings | FastAPI + Next.js split verified from tree; `layouts.json`/`templates/` confirm data-driven layouts |
| `tomoro-ai/ppt-master-tomoro` | MIT | metadata only | 0 stars, no language, recent push; objectives adopted, implementation **not** inspected |
| `icip-cas/PPTAgent` | MIT | metadata, tree, README headings | Python agent framework + `skills/`; reflective/text-mode review concept adopted |
| `slidevjs/slidev` | MIT | metadata | Presenter-mode ideas adopted; content-first authoring not adopted |
| `gitbrent/PptxGenJS` | MIT | metadata + **used in this project** | Output layer; typings inspected for tables/charts/notes |
| `pipipi-pikachu/PPTist` | **AGPL-3.0** | metadata (stars, license, description) | Study-only reference for object editor/layers. **No code reuse** |
| `veasion/AiPPT` | GPL-3.0 | metadata | Study-only. Confirms multi-source input pattern |
| `YOOTeam/OpenPPT` | GPL-3.0 | metadata | Study-only. Confirms outline-editor workflow |
| `ianustec/openwebui-generate-slides` | MIT | metadata | JSON-spec → native PPTX precedent, same pattern SlideForge implements |

## Runtime dependencies (all installed, versions from `package-lock.json`)

| Package | Purpose | License |
| --- | --- | --- |
| `pptxgenjs` | native PPTX generation (shapes, tables, charts, notes) | MIT |
| `unpdf` | PDF text extraction (PDF.js based) | MIT |
| `mammoth` | DOCX → text | BSD-2-Clause |
| `xlsx` | XLSX/CSV parsing | Apache-2.0 |
| `jszip` | PPTX reading + independent archive validation | MIT / GPL-3.0 dual |
| `zod` | runtime schema validation (API + model output) | MIT |
| `next`, `react`, `drizzle-orm`, `pg`, `tailwindcss` | application runtime, ORM, DB, styles | MIT / Apache-2.0 / PostgreSQL |

Optional, not installed: `tesseract.js` (Apache-2.0) for OCR. LibreOffice (MPL-2.0) is used only if present.

## Attribution obligations

- No third-party presentation templates, themes, prompts or generated assets are bundled.
- If Presenton's `templates/` were ever adapted, Apache-2.0 requires retaining `NOTICE` and stating changes — this
  project does **not** do that, and instead uses original token systems.
- AGPL/GPL projects must not be linked or copied into SlideForge.
- Fonts referenced by name (Inter, Georgia, JetBrains Mono) are **not** bundled; the exporter requests font faces and
  PowerPoint substitutes if absent. Font binaries would need their own licences.

## How to re-run this audit

```bash
curl -s https://api.github.com/repos/presenton/presenton | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['license']['spdx_id'], d['stargazers_count'], d['pushed_at'])"
curl -s https://api.github.com/repos/presenton/presenton/contents | python3 -c "import sys,json;print([i['name'] for i in json.load(sys.stdin)])"
npx tsx scripts/run-diagnostics.ts
```

Anything not produced by one of those commands is a recommendation, and is labelled as such in these documents.
