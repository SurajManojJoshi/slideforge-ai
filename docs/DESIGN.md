# Slide design rules (generated decks)

Status: proposal, awaiting approval. These rules govern what the generator produces. The studio keeps every layout
and theme as a user option. This file is about slides, not the website's styling (see docs/design/DESIGN_SYSTEM.md).

## 1. Principles

1. **One idea per slide.** The title says it; the visual proves it; at most 3 supporting lines.
2. **The title is the takeaway.** A sentence of at most 12 words that states the point: "Cloud services cut costs
   and carbon", not "Why cloud computing matters". Structural slides (cover, agenda, references, Q&A) are exempt.
3. **The visual carries the slide.** Each content slide gets exactly one primary visual: a picture, a chart, big
   figures, a diagram, a timeline or a comparison. A text-only slide is allowed at most once per 4 slides, and it
   must be a strong statement.
4. **Nothing invented, nothing decorative.** Every figure is sourced. No shapes that carry no meaning.
5. **Whitespace is part of the design.** Fill the slide with scale (larger type, larger visual), never with more words.

## 2. Choosing the layout from the content

| Content shape | Layout |
|---|---|
| Dated events (2 or more) | timeline |
| Ordered steps (3–6) | process / step flow |
| Two sides (A vs B, before/after) | comparison / before-after |
| Kinds or types (3–6) | hierarchy / tree, or icon grid |
| Parts of a whole around a centre | hub |
| 2–4 sourced figures | big-number / kpi |
| A numeric series (uploaded, or a Wikipedia table) | native chart |
| A definition | statement, with a picture beside it (split) |
| A concrete subject (place, object, organism, product) | split or full-bleed picture |
| Examples (named) | picture cards, at most 3 |
| A list of challenges or risks | step list or two-column, never cards |
| Closing | summary of new takeaways (never repeats earlier bullets) |

Rhythm rules for the deck:
- never the same layout twice in a row (exists);
- at most 2 card-grid slides (cards, icon grid, summary cards);
- pictures on about every second or third content slide;
- a dense slide is followed by a visual one.

## 3. Words

| Element | Limit |
|---|---|
| Title | at most 12 words, sentence case, no full stop |
| Lead line | 1 sentence, at most 20 words |
| Points | at most 3 per slide, at most 16 words each, complete sentences |
| Card body | at most 18 words |
| Whole content slide | at most 60 words (40 when a picture or chart shares the slide) |

Banned in generated text:
- fragments with no verb;
- "you/your" copied from vendor pages;
- openers that need the previous sentence ("For instance", "In practice", "This", "The company's");
- "…" cuts in the middle of a phrase.

## 4. Typography and spacing (16:9, 960 × 540 design units)

| Role | Size | Weight |
|---|---|---|
| Title | 28–34 pt | theme heading face, bold |
| Big figure | 40–60 pt | heading face, bold |
| Lead line | 18–20 pt | body |
| Body / points | 13–16 pt | body |
| Card body | 11–13 pt | body |
| Caption, credit | 9–10 pt (never below 9) | body, muted |

- Margins: 48 units on each side.
- Title block at the top; content area from y = 150 to y = 470; footer below 500 (deck name, page number).
- At most 2 font families per deck (theme heading + body); the matrix enforces at most 3.
- Contrast: text at least 4.5:1 against its background (existing theme gate).

## 5. Pictures

- **Relevance:** the photo's title or tags must name the slide's subject (existing rule in `images/service.ts`).
- **Placement:** split (picture on one half, text on the other) or full-bleed with a veil for contrast. Never a small
  picture inside a card.
- **Credit:** a small line in the picture's corner (creator, licence). Alt text is required (the matrix checks it).
- **Sources:** Openverse licensed photos (CC0, public domain, CC BY, CC BY-SA). The free AI generator only when the
  user switches it on.

## 6. Data

- Charts are native PowerPoint charts (editable), drawn only from real series. The axis unit and period are labelled.
- Big figures show the number, a short label, and the context (year or scope) from the source sentence.
- Sources appear on the References slide, which says which slides use each one. There is no source line on content
  slides.

## 7. Removed from generated slides

| Removed | Why |
|---|---|
| "Source: site — title" lines on content slides | Noise; the References slide carries attribution |
| Decorative orb/arc/bars/grid on content slides | Adds no meaning; kept on cover and section slides only |
| Agenda listing every slide title, in decks under 12 slides | Repeats the deck; Gamma-style decks open with the point |
| Summary bullets that repeat earlier bullets | Repetition; the summary states the 3 takeaways in new order |
