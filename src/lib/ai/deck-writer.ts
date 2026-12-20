import { z } from "zod";
import { generateJson, AiError } from "@/lib/ai/gemini";
import { getGeminiConfig } from "@/lib/capabilities";
import type { DeckBlueprint } from "@/lib/generate/blueprint";
import type { Evidence } from "@/lib/generate/evidence";
import { evidenceDigest, seriesSummary, sharesKeyword, topicKeywords } from "@/lib/generate/evidence";
import type { SlideDraft } from "@/lib/types";
import { LAYOUT_MAP } from "@/lib/layouts";
import { normalizeForCompare, shortenAtBreak, similarity, truncate, wordCount } from "@/lib/text";

// Lengths and counts are cut, never refused: one 94-character title failed validation and threw away the copy of every
// slide in its request, so half a deck kept the built-in draft (2026-12-11). Titles are shortened in the merge.
const text = (max: number) => z.string().transform((value) => truncate(value, max));
const list = <T extends z.ZodType>(item: T, max: number) => z.array(item).transform((items) => items.slice(0, max));

const copySchema = z.object({
  deckTitle: z.string().optional(),
  slides: z
    .array(
      z.object({
        index: z.number().int().min(0),
        // Optional: the cover and agenda are asked for body or columns only, and a model that left their title out had
        // the whole deck's copy rejected (gemini-3.5-flash-lite, 2026-12-11). A slide without one keeps its title.
        title: z.string().optional(),
        eyebrow: text(40).optional(),
        purpose: text(160).optional(),
        body: text(420).optional(),
        bullets: list(text(180), 4).optional(),
        cards: list(z.object({ title: text(50), body: text(200), metric: text(40).optional() }), 4).optional(),
        columns: list(z.object({ title: text(50), body: text(200).optional(), points: list(text(140), 4).optional() }), 3).optional(),
        steps: list(z.object({ title: text(40), detail: text(160).optional() }), 6).optional(),
        timeline: list(z.object({ period: text(24), title: text(60), detail: text(160).optional() }), 6).optional(),
        table: z.object({ headers: list(text(40), 6), rows: list(list(text(90), 6), 8) }).optional(),
        metrics: list(z.object({ value: text(16), label: text(48) }), 4).optional(),
        footnote: text(160).optional(),
      }),
    )
    .min(1),
});

/** The source list is fixed by the engine: never sent to the AI. */
const FIXED_LAYOUTS = new Set(["references"]);
/**
 * These keep their plain title: the cover (the deck title is the subject, cased from research), the agenda (it gets
 * only names for its groups; its points are the slides' own titles) and the questions slide.
 */
const KEEP_TITLE = new Set(["title", "agenda", "qa"]);
/** Only a title: a slide the person added in the outline review. */
const isBlank = (slide: SlideDraft) => !slide.content.body?.trim() && ![slide.content.bullets, slide.content.cards, slide.content.steps, slide.content.timeline, slide.content.columns].some((list) => list?.length);
/**
 * Slides per request. Chunks run in parallel, so a deck takes about as long as its largest chunk (about 6 s against 10 s
 * for one request). Two requests per deck, not more: the free tier of the main model allows 20 requests a day per
 * Google project (seen 2026-12-06), so each extra chunk costs a deck a day.
 */
const CHUNK = 5;

export type AiDeckMeta = { model: string; latencyMs: number; rewrote: number; titleReplaced: boolean; failed?: string };

const SYSTEM = `You are the Content Writer inside SlideForge AI. You receive a fixed slide structure (layouts, working titles,
current copy) and research evidence. Rewrite the wording so every slide reads like a strong, specific talk by an expert.

HARD RULES:
- Never change the slide count, slide order or layout IDs.
- Never invent statistics, percentages, money figures, dates, quotations, URLs, studies, names or citations. Numbers, dates,
  names and quotations come only from the evidence. Well-known textbook knowledge may be stated in words, without numbers.
- Do not fabricate case studies or claim real clients.
- Slides carry subject content only. Never mention the audience, purpose, tone, slide counts, "this slide", "this
  presentation", the presenter, or instructions to anyone.
- Titles state the slide's point in 4 to 10 words, sentence case, no full stop: "Cloud turns big upfront costs into monthly
  bills", not "Benefits of cloud computing". Use plain everyday words and the concrete things in the evidence ("Plants turn
  sunlight, water and CO2 into sugar"), not abstract nouns (mechanisms, dynamics, principles, framework, synthesis) and no
  grand claims. Never put the audience or other request details in a title. Read in order, the titles alone tell the
  deck's argument.
- Fill the fields each slide's current copy uses: its form (one statement, a paragraph, points, cards, columns) was
  chosen for its content and layout. Fewer, stronger items beat padding: never add a weak point to fill space.
- Where a slide's current copy is specific, keep its meaning and sharpen the words. Where it is thin or generic, replace
  it with the most useful specific idea the evidence (or well-known knowledge, without numbers) supports.
- The working title names the slide's subject, chosen by the person: when the current copy is about something else, the
  title wins and the copy is rewritten for it ("Types of AI" lists types of AI). A new title keeps the working title's
  key words and adds the point ("Types of AI: narrow tools today, general AI still a goal").
- Bullets: at most 4 per slide, at most 14 words each, parallel in form, one concrete fact or idea each. Two-column pros
  and cons: the same number of points on each side.
- Each slide keeps to its own point: sharpen its current copy with the evidence, and never bring in a fact that another
  slide in the outline covers. No fact appears on two slides. Takeaways restate the main points in new words.
- Real-world examples are named, concrete cases a listener would recognise (places, products, organisms, events), not
  mechanisms or processes.
- Match the audience's level: use the main, widely known facts first; skip niche details (rare species, enzyme names,
  lab methods) unless the audience is technical, and explain any technical term in plain words.
- Questions slide: 3 open questions about the subject that start a discussion, under 12 words each.
- Keep the subject's key terms from the current copy and evidence (names, technical terms such as "chlorophyll" or
  "sunlight"): write around them, never swap them for vaguer words.
- Cards: a title of 1 to 4 words and a body of one sentence. Body text: at most two short sentences.
- Steps, timeline entries and table rows: keep the same number of items, rows and columns. Steps are the real stages of
  the subject, in order. Timeline periods are dates or years from the evidence, and each entry is an event in the
  subject's own story, titled by what happened (not by a person's or office's name).
- The current copy can be a generic template draft (owners, workstreams, phase gates, evidence sprints, levers, baselines,
  generic risks such as greenwashing or data quality). Replace every part of it that is not about the subject itself.
- Story: when the topic names its parts ("growth, challenges and the road to 2030"), the titles cover every part, in
  that order. The first slide after the agenda gives the big picture (what it is, where it stands, why it matters), not
  one project or example; examples come after the context they illustrate.
- Every figure (a number with its unit, such as "280 GW" or "45%") appears on one slide only; only the closing summary
  may restate one. Within a slide no two items say the same thing. Never mix measures in one comparison (solar capacity
  and total renewable capacity are different numbers).
- eyebrow: a 1 to 3 word label for the slide's part of the story (Big picture, Growth, Challenges, Outlook).
- metrics: on at most two slides whose point is scale or change, 2 to 4 headline figures from the evidence, each a value
  with its unit ("90 GW") and a short label ("installed solar, 2024"). Leave metrics out everywhere else.
- Table headers may be renamed to fit the subject. Never invent owners, teams or job titles.
- Always return a slide's timeline or steps, rewritten: a timeline entry's title says what happened ("Auctions cut
  tariffs to record lows"), never only a person, agency or scheme name; its period is the date from the evidence.
- Cover (layout title): return only body, one line under 14 words that states the deck's core message with a key fact;
  it is the cover's subtitle. Agenda (layout agenda): return only columns, each with a 1 to 3 word title naming the
  group of slides it lists; its points stay as given.
- Lower-case common nouns mid-sentence ("photovoltaic panels") and hyphenate compound adjectives ("cost-effective").
- Write plainly. No filler or hype: leverage, unlock, seamless, robust, cutting-edge, game-changing, holistic, synergy,
  paradigm, "in today's world", "it is important to note".
- Before answering, reread every slide against these rules (a title that states a point, no fact repeated, no filler,
  no invented figure, nothing padded) and rewrite any slide that fails.
- Return JSON only, matching the requested shape.`;

export async function writeDeckCopy(input: {
  blueprint: DeckBlueprint;
  evidence: Evidence;
  audience: string;
  purpose: string;
  tone: string;
}): Promise<{ slides: SlideDraft[]; title: string; meta: AiDeckMeta } | null> {
  const config = getGeminiConfig();
  if (!config.configured) return null;

  const structure = input.blueprint.slides.map((slide, index) => {
    // A slide added in the outline review has only its title: its layout's fields go as empty lists for the writer to fill.
    const empty = (field: string) => (isBlank(slide) && LAYOUT_MAP[slide.layout]?.fields.includes(field as never) ? [] : undefined);
    return {
    index,
    layout: slide.layout,
    layoutPurpose: LAYOUT_MAP[slide.layout]?.purpose ?? "",
    workingTitle: slide.title,
    currentCopy: {
      body: slide.content.body,
      bullets: slide.content.bullets ?? empty("bullets"),
      cards: slide.content.cards?.map((card) => ({ title: card.title, body: card.body })) ?? empty("cards"),
      // Agenda groups go blank so the writer names them (given "Context", it kept the engine's label).
      columns: slide.content.columns?.map((column) => ({ title: slide.layout === "agenda" ? "" : column.title, points: column.points })),
      steps: slide.content.steps ?? empty("steps"),
      timeline: slide.content.timeline ?? empty("timeline"),
      table: slide.content.table ? { headers: slide.content.table.headers, rows: slide.content.table.rows } : undefined,
    },
    };
  });

  const writable = structure.filter((slide) => !FIXED_LAYOUTS.has(slide.layout));
  if (!writable.length) return null;
  // Never more than two requests per deck (see CHUNK), now that the cover and agenda are written too.
  const chunkCount = Math.min(2, Math.ceil(writable.length / CHUNK));
  const size = Math.ceil(writable.length / chunkCount);
  const chunks = Array.from({ length: chunkCount }, (_, index) => writable.slice(index * size, (index + 1) * size));
  const outline = structure.map((slide) => `${slide.index}. [${slide.layout}] ${slide.workingTitle}`).join("\n");
  const digest = evidenceDigest(input.evidence, 14);
  // Each slide the person named gets the facts about its own subject: the deck's top facts were all general, so "AI in
  // healthcare" was written about operational workflows (2026-12-11). Words of the deck's subject do not select.
  const subject = new Set(topicKeywords(input.blueprint.title));
  const factsFor = (chunk: typeof structure) => {
    const taken = new Set(input.evidence.facts.slice(0, 14));
    return chunk.flatMap((slide) => {
      const words = input.blueprint.slides[slide.index]?.named ? topicKeywords(slide.workingTitle).filter((word) => !subject.has(word)) : [];
      // A six-letter stem: "healthcare" finds the facts that say "health" (none said "healthcare").
      const stems = words.map((word) => word.slice(0, 6));
      const found = stems.length ? input.evidence.facts.filter((fact) => !taken.has(fact) && stems.some((stem) => normalizeForCompare(fact.text).includes(stem))).slice(0, 3) : [];
      found.forEach((fact) => taken.add(fact));
      return found.map((fact) => `[for slide ${slide.index}] (${fact.locator}) ${fact.text}`);
    });
  };
  const extra = chunks.map(factsFor);
  // A headline figure is kept only when its number is in the evidence the writer was given: never an invented statistic.
  const given = [digest, ...extra.flat()].join("\n");
  const sourced = (value: string) => (value.match(/\d[\d,.]*/g) ?? []).every((number) => given.includes(number.replace(/[.,]$/, "")));

  const promptFor = (chunk: typeof structure) => [
    `Topic: ${input.blueprint.title}`,
    `Audience: ${input.audience}`,
    `Purpose: ${input.purpose}`,
    `Tone: ${input.tone}`,
    `Domain framing: ${input.blueprint.domain}`,
    "",
    "EVIDENCE (the only source for numbers, dates, names and quotations; use what fits each slide, skip the rest):",
    digest,
    ...factsFor(chunk),
    input.evidence.series.length ? `\nMEASURED SERIES (already charted, do not restate all values):\n${seriesSummary(input.evidence.series)}` : "",
    "",
    "WHOLE DECK OUTLINE (context only, so slides do not repeat each other):",
    outline,
    "",
    "SLIDES TO WRITE NOW (do not add, remove or reorder):",
    JSON.stringify(chunk, null, 1),
    "",
    'Return JSON: {"deckTitle": string, "slides": [{"index": number, "title": string, "eyebrow"?: string, "metrics"?: [{"value": string, "label": string}], "body"?: string, "bullets"?: string[], "cards"?: [{"title": string, "body": string, "metric"?: string}], "columns"?: [{"title": string, "body"?: string, "points"?: string[]}], "steps"?: [{"title": string, "detail"?: string}], "timeline"?: [{"period": string, "title": string, "detail"?: string}], "table"?: {"headers": string[], "rows": string[][]}}]}.',
    "Provide copy for every index listed under SLIDES TO WRITE NOW, and only those. Every slide object has a title (the cover and agenda repeat their working title).",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const write = (chunk: typeof structure) =>
      generateJson({ system: SYSTEM, prompt: promptFor(chunk), temperature: 0.55, maxOutputTokens: 4096, timeoutMs: 20_000, attempts: 1 }, copySchema);
    const settled: PromiseSettledResult<Awaited<ReturnType<typeof write>>>[] = await Promise.allSettled(chunks.map(write));
    // Every model busy for a moment (HTTP 503 "high demand") left half a deck blank (2026-12-11): that half is asked once
    // more. Only a busy server: a timeout is not waited out twice.
    for (const [at, outcome] of settled.entries()) {
      if (outcome.status === "rejected" && outcome.reason instanceof AiError && outcome.reason.code === "server") {
        settled[at] = await write(chunks[at]).then((value) => ({ status: "fulfilled", value }) as const, (reason: unknown) => ({ status: "rejected", reason }) as const);
      }
    }
    const done = settled.flatMap((outcome) => (outcome.status === "fulfilled" ? [outcome.value] : []));
    // Every chunk failed: report the first reason. Some failed: those slides keep the built-in copy.
    if (!done.length) throw (settled.find((outcome) => outcome.status === "rejected") as PromiseRejectedResult).reason;
    const allowed = new Set(writable.map((slide) => slide.index));
    const rewrites = done.flatMap((result) => result.data.slides).filter((candidate) => allowed.has(candidate.index));

    // Parallel chunks cannot see each other, so a fact can land on two slides. Only the later slide is written again,
    // told which facts are taken; this extra round runs only when a repeat is found.
    const repeated = repeatedSlides(rewrites, (index) => input.blueprint.slides[index]?.layout);
    if (repeated.length) {
      const taken = rewrites.filter((candidate) => !repeated.includes(candidate.index)).flatMap(itemsOf);
      const again = await generateJson(
        {
          system: SYSTEM,
          prompt: `${promptFor(structure.filter((slide) => repeated.includes(slide.index)))}\nFACTS ALREADY ON OTHER SLIDES (use none of them, find different ones):\n${taken.map((item) => `- ${item}`).join("\n")}`,
          temperature: 0.55,
          maxOutputTokens: 4096,
          timeoutMs: 15_000,
          attempts: 1,
        },
        copySchema,
      ).catch(() => null);
      for (const candidate of again?.data.slides ?? []) {
        const at = rewrites.findIndex((existing) => existing.index === candidate.index);
        if (at >= 0 && repeated.includes(candidate.index)) rewrites[at] = candidate;
      }
    }
    const result = {
      model: [...new Set(done.map((entry) => entry.model))].join(", "),
      latencyMs: Math.max(...done.map((entry) => entry.latencyMs)),
    };
    const slides = input.blueprint.slides.map((slide, index) => {
      const rewrite = rewrites.find((candidate) => candidate.index === index);
      if (!rewrite) return slide;
      // Cover: only a one-line subtitle (the core message). Agenda: only names for its groups.
      if (slide.layout === "title") {
        return rewrite.body?.trim() ? { ...slide, content: { ...slide.content, subtitle: truncate(rewrite.body, 110) } } : slide;
      }
      if (slide.layout === "agenda") {
        const groups = slide.content.columns ?? [];
        if (rewrite.columns?.length !== groups.length) return slide;
        return { ...slide, content: { ...slide.content, columns: groups.map((column, at) => ({ ...column, title: rewrite.columns![at].title?.trim() ? truncate(rewrite.columns![at].title, 32) : column.title })) } };
      }
      const written = rewrite.title?.trim() && !KEEP_TITLE.has(slide.layout) ? rewrite.title.trim() : null;
      // A title the person wrote keeps its words, with the writer's point after it: the lite model turned "Machine
      // learning" into "Statistical methods dominating modern systems" (2026-12-11).
      // Twelve words at most, cut at a natural break, never with "…" ("…transforms workplace…" on two slides).
      // The point must also add words the title and topic do not have: "What is AI?" came back as "What is AI?" and was
      // shown as "What is AI?: What is AI?" (2026-12-11). Too long for 84 characters → the shorter title, never a cut one.
      const fits = (title: string | null) => (title && title.length <= 84 ? title : null);
      // …and must not restate the title: "What is artificial intelligence today" passed the keyword test because the
      // title's words are the topic's words (2026-12-11).
      const addsWords = (text: string) => sharesKeyword(text, text, `${slide.title} ${input.blueprint.title}`) && similarity(text, slide.title) < 0.5;
      const point = written && slide.named && !sharesKeyword(slide.title, written, input.blueprint.title) && addsWords(written) ? shortenAtBreak(written, 12 - wordCount(slide.title)) : null;
      const newTitle = !written ? null : slide.named ? (fits(point ? `${slide.title}: ${point}` : null) ?? slide.title) : (fits(shortenAtBreak(written, 12) ?? written) ?? fits(shortenAtBreak(written, 8)) ?? slide.title);
      const eyebrow = rewrite.eyebrow?.trim() ? truncate(rewrite.eyebrow, 28) : null;
      const metrics = (rewrite.metrics ?? []).filter((metric) => /\d/.test(metric.value) && sourced(metric.value));
      const next: SlideDraft = {
        ...slide,
        title: newTitle ?? slide.title,
        eyebrow: eyebrow ?? slide.eyebrow,
        content: {
          ...slide.content,
          title: newTitle ?? slide.content.title,
          eyebrow: eyebrow ?? slide.content.eyebrow,
          body: rewrite.body?.trim() ? truncate(rewrite.body, 420) : slide.content.body,
          // A statement written without side points stays one statement: the drafted points were raw source sentences
          // (one cut mid-phrase, two restating the same 280 GW target) that only the writer would have cleaned up.
          bullets: rewrite.bullets?.length
            ? rewrite.bullets.slice(0, 4).map((bullet) => truncate(bullet, 180))
            : slide.layout === "statement" && rewrite.body?.trim()
              ? undefined
              : slide.content.bullets,
          // Two or more sourced headline figures let the layout director choose a big-number or dashboard layout.
          ...(metrics.length >= 2 ? { metrics: metrics.map((metric) => ({ value: metric.value, label: metric.label, origin: "source" as const })) } : {}),
        },
      };
      // Copy fields must stay compatible with the deterministic layout container.
      // A card grid lays out 2 to 4 written cards (one card is not a grid); other layouts with cards (hub, summary) keep their count.
      const oldCards = slide.content.cards ?? [];
      const grid = slide.layout === "cards" || slide.layout === "conclusion" || slide.layout === "product-showcase";
      const cardCount = grid ? Math.max(oldCards.length, 2) : oldCards.length;
      if (cardCount && (rewrite.cards?.length ?? 0) >= (grid ? Math.min(2, oldCards.length || 2) : cardCount)) {
        next.content.cards = rewrite.cards!.slice(0, cardCount).map((card, cardIndex) => ({
          icon: oldCards[cardIndex]?.icon ?? String(cardIndex + 1),
          title: truncate(card.title, 50),
          body: truncate(card.body, 200),
          metric: card.metric ? truncate(card.metric, 40) : oldCards[cardIndex]?.metric,
        }));
      }
      // Steps, timeline and table are drawn shapes sized to their item count: only a rewrite of the same shape replaces them.
      // Any real sequence of 2 or more (the layout director fits the layout to the count afterwards): requiring the
      // drafted count threw away a rewrite with one event more or fewer and kept raw drafts ("Narendra Modi").
      // A slide added in review has none yet: an empty "How AI works" process slide was exported (2026-12-11).
      const fields: readonly string[] = LAYOUT_MAP[slide.layout]?.fields ?? [];
      if ((slide.content.steps?.length || fields.includes("steps")) && (rewrite.steps?.length ?? 0) >= 2) next.content.steps = rewrite.steps;
      // A rewrite never cuts history short: one ended "The evolution of AI" in 2000 where research reached 2024 (2026-12-11).
      const latest = (items?: { period: string }[]) => Math.max(0, ...(items ?? []).flatMap((item) => (item.period.match(/\d{4}/g) ?? []).map(Number)));
      if ((slide.content.timeline?.length || fields.includes("timeline")) && (rewrite.timeline?.length ?? 0) >= 2 && latest(rewrite.timeline) >= latest(slide.content.timeline)) next.content.timeline = rewrite.timeline;
      const table = slide.content.table;
      if (table && rewrite.table && rewrite.table.headers.length === table.headers.length && rewrite.table.rows.length === table.rows.length && rewrite.table.rows.every((row) => row.length === table.headers.length)) {
        next.content.table = { ...table, headers: rewrite.table.headers, rows: rewrite.table.rows };
      }
      if (slide.layout === "two-column" || slide.layout === "problem-solution") {
        if (rewrite.columns?.length && slide.content.columns?.length) {
          next.content.columns = slide.content.columns.map((column, columnIndex) => {
            const candidate = rewrite.columns?.[columnIndex];
            if (!candidate) return column;
            return {
              title: truncate(candidate.title, 50),
              body: candidate.body ? truncate(candidate.body, 200) : column.body,
              points: candidate.points?.length ? candidate.points.slice(0, 4).map((point) => truncate(point, 140)) : column.points,
            };
          });
        }
      }
      return next;
    });
    // The agenda lists the slides' own titles, so it follows their rewritten wording, not the engine's working titles.
    const renamed = new Map(input.blueprint.slides.map((slide, index) => [slide.title, slides[index].title]));
    const final = slides.map((slide) =>
      slide.layout === "agenda" && slide.content.columns
        ? { ...slide, content: { ...slide.content, columns: slide.content.columns.map((column) => ({ ...column, points: column.points?.map((point) => renamed.get(point) ?? point) })) } }
        : slide,
    );

    return {
      slides: final,
      // The engine's title stays: it is the subject alone, spelled and cased from research, never the details typed around it.
      title: input.blueprint.title,
      meta: {
        model: result.model,
        latencyMs: result.latencyMs,
        rewrote: new Set(rewrites.map((candidate) => candidate.index)).size,
        titleReplaced: false,
        // Half a deck kept its built-in copy with no reason given (2026-12-11): a failed request is now named.
        ...(settled.some((outcome) => outcome.status === "rejected") ? { failed: String((settled.find((outcome) => outcome.status === "rejected") as PromiseRejectedResult).reason?.message ?? "request failed").slice(0, 200) } : {}),
      },
    };
  } catch (error) {
    if (error instanceof AiError) {
      throw error;
    }
    throw new AiError("invalid_response", "The AI copy rewrite failed; the built-in copy was kept.", true);
  }
}

const singleSchema = z.object({
  title: z.string().min(2).max(90),
  eyebrow: z.string().max(40).optional(),
  body: z.string().max(420).optional(),
  bullets: z.array(z.string().max(180)).max(4).optional(),
  cards: z.array(z.object({ title: z.string().max(50), body: z.string().max(200), metric: z.string().max(40).optional() })).max(4).optional(),
  footnote: z.string().max(160).optional(),
});

export async function writeSingleSlide(input: {
  deckTitle: string;
  audience: string;
  slide: SlideDraft;
  evidence: Evidence;
}): Promise<SlideDraft | null> {
  const config = getGeminiConfig();
  if (!config.configured) return null;
  try {
    const result = await generateJson(
      {
        system: SYSTEM,
        prompt: [
          `Deck: ${input.deckTitle}`,
          `Audience: ${input.audience}`,
          `Layout: ${input.slide.layout} (${LAYOUT_MAP[input.slide.layout]?.purpose ?? ""})`,
          `Current slide: ${JSON.stringify({ title: input.slide.title, content: input.slide.content })}`,
          `Evidence available:\n${evidenceDigest(input.evidence, 8)}`,
          "Rewrite only this slide. Return JSON with title, body, bullets and cards where relevant.",
        ].join("\n"),
        temperature: 0.6,
        timeoutMs: 20_000,
        attempts: 1,
      },
      singleSchema,
    );
    return {
      ...input.slide,
      title: truncate(result.data.title, 84),
      content: {
        ...input.slide.content,
        title: truncate(result.data.title, 84),
        body: result.data.body ? truncate(result.data.body, 420) : input.slide.content.body,
        bullets: result.data.bullets?.length ? result.data.bullets.slice(0, 4) : input.slide.content.bullets,
        cards:
          result.data.cards?.length && input.slide.content.cards?.length
            ? result.data.cards.slice(0, input.slide.content.cards.length).map((card, index) => ({
                icon: input.slide.content.cards?.[index]?.icon,
                title: truncate(card.title, 50),
                body: truncate(card.body, 200),
                metric: card.metric,
              }))
            : input.slide.content.cards,
      },
    };
  } catch {
    return null;
  }
}

type Rewrite = z.infer<typeof copySchema>["slides"][number];

/** A slide's facts as sentences, from every field the writer fills; a card's title and body count as one fact. */
function itemsOf(candidate: Rewrite): string[] {
  return [
    candidate.body ?? "",
    ...(candidate.bullets ?? []),
    ...(candidate.cards ?? []).map((card) => `${card.title}. ${card.body}`),
    ...(candidate.columns ?? []).flatMap((column) => column.points ?? []),
    ...(candidate.steps ?? []).map((step) => `${step.title}. ${step.detail ?? ""}`),
    ...(candidate.timeline ?? []).map((item) => `${item.period}: ${item.title}. ${item.detail ?? ""}`),
    ...(candidate.table?.rows ?? []).map((row) => row.join(" · ")),
    ...(candidate.metrics ?? []).map((metric) => `${metric.value} ${metric.label}`),
  ].filter((item) => item.trim());
}

/** The figures a sentence states: "280 GW", "45%", "2.2 GW" → 280gw, 45%, 2.2gw. Bare years are not figures. */
export function figuresIn(text: string): string[] {
  return [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(%|per ?cent|[kmgt]wh?\b|crore\b|lakh\b|billion\b|million\b)?/gi)]
    .map(([, number, unit = ""]) => number.replace(/,/g, "") + (/^per ?cent$/i.test(unit) ? "%" : unit.toLowerCase()))
    .filter((figure) => /\D/.test(figure) || (figure.length >= 2 && !/^(1[89]|20)\d\d$/.test(figure)));
}

/**
 * Slides that repeat a fact: from an earlier slide (the same card title, a sentence sharing half its words, or the same
 * figure) or within the slide itself (two items saying the same thing, or one figure twice).
 */
export function repeatedSlides(rewrites: Rewrite[], layoutOf: (index: number) => string | undefined): number[] {
  const restates = new Set(["conclusion", "qa", "title", "agenda"]);
  const ordered = rewrites.filter((candidate) => !restates.has(layoutOf(candidate.index) ?? "")).sort((a, b) => a.index - b.index);
  const repeated: number[] = [];
  ordered.forEach((candidate, position) => {
    const earlier = ordered.slice(0, position);
    const titles = new Set(earlier.flatMap((other) => (other.cards ?? []).map((card) => normalizeForCompare(card.title))));
    const sentences = earlier.flatMap(itemsOf);
    const figures = new Set(sentences.flatMap(figuresIn));
    const own = itemsOf(candidate);
    const sameTitle = (candidate.cards ?? []).some((card) => titles.has(normalizeForCompare(card.title)));
    const sameFact = own.some((item) => sentences.some((other) => similarity(item, other) >= 0.5));
    const sameFigure = own.some((item) => figuresIn(item).some((figure) => figures.has(figure)));
    const ownFigures = own.flatMap((item) => [...new Set(figuresIn(item))]);
    const twiceHere = new Set(ownFigures).size < ownFigures.length || own.some((item, at) => own.slice(at + 1).some((other) => similarity(item, other) >= 0.5));
    if (sameTitle || sameFact || sameFigure || twiceHere) repeated.push(candidate.index);
  });
  return repeated;
}

export function describeAiError(error: unknown): string {
  if (error instanceof AiError) {
    const labels: Record<string, string> = {
      missing_key: "No AI key configured",
      auth: "AI key rejected",
      quota: "AI quota reached",
      rate_limit: "AI rate limited",
      timeout: "AI writer timed out",
      network: "AI network error",
      blocked: "AI safety block",
      invalid_response: "AI response rejected",
      server: "AI provider unavailable",
    };
    return `${labels[error.code] ?? "AI error"}: ${error.message}`;
  }
  return error instanceof Error ? error.message : "Unknown AI provider error";
}

export function countWords(value: string | undefined): number {
  return wordCount(value);
}
