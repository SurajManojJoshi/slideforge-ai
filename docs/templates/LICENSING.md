# Template licensing & sourcing

## Rule applied in this project

SlideForge bundles **no third-party template files, palettes, fonts or assets**. Ever. That is a product decision, not a
temporary state: template files collected from community galleries are usually licensed for *use by the downloader*, not
for *redistribution inside another application*, and an AI generator re-renders slides for arbitrary users — which is
redistribution.

Every one of the 33 template systems in this repository was authored from scratch in `src/lib/themes.ts` and
`src/lib/template-themes.ts`. Metadata records `license: "Original — SlideForge AI"` for each system, and test **T16**
asserts that record cannot drift.

## Sources studied, and what may be done with them

| Source | Evidence status | What we take | What we deliberately do not do |
| --- | --- | --- | --- |
| **Figma Community** | [D-DOC] Figma documents CC BY 4.0 for community slide-deck templates, with possible additional resource terms — **not independently re-verified here** | Interaction patterns: a browsable gallery, per-resource metadata, previews before use | No community file, component, illustration or font is imported. If a resource were ever used, attribution would require the creator name, source URL and licence, plus a statement of changes |
| **Canva** | [D-DOC] Free vs Pro content have different rights; Pro content is not licensed for redistribution as reusable assets | Onboarding clarity, brand-kit concept, template categories | No Canva template, element, photo or icon is copied or re-exported |
| **Gamma** | [D-DOC] public feature documentation | Generation workflow, outline approval, restyle-vs-preserve framing | No theme, layout file or generated deck is copied |
| **Beautiful.ai** | [D-DOC] public “Smart Slides” material | The idea that layouts adapt to content deterministically | No layout definitions or visual assets |
| **Pitch** | [D-DOC] public material | Presentation-quality benchmarks, deck structure conventions | No assets |
| **Slidesgo / SlidesCarnival** | [U] per-template licences vary; attribution terms differ | Nothing | Nothing is downloaded or bundled. Their terms are not uniform, so using them would require per-file legal review |
| **Presenton (Apache-2.0)** | [V-API] licence verified | Architecture ideas only (data-driven `layouts.json`, template packs, chunking, export tasks) | No templates from its `templates/` directory, no code copied |
| **openwebui-generate-slides (MIT)** | [V-API] licence verified | Patterns: layout aliases, contrast maths, golden fixtures | No code copied; SlideForge implementations are independent |
| **PPTist (AGPL-3.0)** | [V-API] licence verified | Editor UX study only | No code; AGPL would require reciprocal licensing |

## If user-owned templates are imported later

A user uploading **their own** PPTX/master is licensing SlideForge to render *their* deck for them. That is acceptable, but the
product must:

1. never redistribute that template to other accounts;
2. store it under the uploader's ownership with a retention policy;
3. report which source elements could not be reproduced (see `IMPORT_USER_TEMPLATES.md`);
4. refuse uploads that declare third-party restrictions when detectable, and tell the user that responsibility for rights
   rests with them.

## Fonts

Templates reference font **families by name** (Inter, Georgia, Palatino, Helvetica). No font binaries are bundled or
uploaded. PowerPoint and the browser substitute if a family is absent, and the PPTX validation warns when a requested
face is unavailable in the exported font table. Embedding fonts would require per-font licences, so it is out of scope.

## Attribution for third-party libraries

Runtime dependencies and their licences are listed in `docs/reverse-engineering/REFERENCES_AND_LICENSES.md`
(pptxgenjs MIT, unpdf MIT, mammoth BSD-2-Clause, xlsx Apache-2.0, jszip MIT/GPL dual, zod MIT). Their licence texts remain
with their packages; none of their assets are shipped as design content.
