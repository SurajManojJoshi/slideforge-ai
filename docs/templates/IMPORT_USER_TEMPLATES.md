# Importing user-owned templates — designed process and current behaviour

## Current behaviour (verified)

A PPTX upload is handled by `src/app/api/documents/route.ts` → `extractDocument()`:

- reads `ppt/slides/slideN.xml`, joins `<a:t>` runs per paragraph, records **per-slide locators**;
- counts notes parts and reports them in metadata;
- stores **extracted text only** — no theme, master, layout, image or font binary is imported;
- refuses macros/executables, caps size, sanitises filenames.

So today: *your deck becomes evidence*, and the new deck is rendered in a SlideForge template. The studio states this
("source masters are not preserved") rather than implying fidelity it cannot deliver.

## Designed import process (not implemented)

1. **Upload & inspect** — unzip the PPTX in memory; enumerate masters, layouts, theme XML, images, fonts.
2. **Map to tokens** — read `ppt/theme/theme1.xml` `clrScheme`/`fontScheme` and convert to `ThemeTokens` + overrides;
   detect major/minor fonts and map to available families (or flag as unavailable).
3. **Choose a mode** — *Restyle* (current behaviour) or *Preserve design* (use extracted tokens as the theme).
4. **Reconstruct content** — map shape trees to `SlideContent` per layout heuristic; positions normalised from EMU into
   the 960×540 design space. Images require an asset store with ownership metadata.
5. **Report fidelity** — an explicit list of what could not be reproduced: SmartArt, animations, transitions, charts with
   external data, embedded video, 3-D, custom fonts, slide masters with placeholders that do not map, notes formatting.
6. **Never overwrite** the upload; a new deck and a new export row are created.

## Why it is staged this way

Reconstructing arbitrary PowerPoint XML faithfully is a multi-week problem, and misrepresenting fidelity is worse than
not shipping it. The prerequisite — a stable token contract and a native renderer with verified archives — is already in
place, which is what makes step 2–4 tractable later.

## Rights

An imported file is the uploader's responsibility. The product will not redistribute an imported template to other
accounts, will keep it under the uploader's ownership with retention rules, and will state that responsibility for
third-party rights rests with the uploader.
