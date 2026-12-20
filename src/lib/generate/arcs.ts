/**
 * Storytelling engine: audience-specific narrative arcs with a clear beginning, middle and end.
 *
 *  - explainer (students, general learners): why it matters → what it is → key ideas → how it works → real examples →
 *    milestones → challenges → key takeaways → check your understanding.
 *  - teacher: the explainer content, without an agenda. Slides about the class itself (objectives, a timed lesson plan,
 *    an activity template) said the same thing in every deck and taught nothing, so they were removed (2026-12-13).
 *  - pitch (investors): problem → solution → why now → how it works → market → business model → traction →
 *    competition → go-to-market → team → the ask.
 *
 * Content comes from the knowledge base (uploaded documents and optional Wikipedia research), always with its locator.
 * When there is no source material, slides are framed as guiding questions and clearly labelled placeholders —
 * never invented facts, figures, customers or quotes.
 */
import type { LayoutId, Reference, SlideContent, SlideDraft } from "@/lib/types";
import type { Evidence } from "@/lib/generate/evidence";
import { headingTitle, sectionOf, type KnowledgeBase, type KnowledgeItem } from "@/lib/generate/summarize";
import { agree, type AudienceStyle, type TopicUnderstanding } from "@/lib/generate/understand";
import type { Labels } from "@/lib/i18n/languages";
import { shortenAtBreak, similarity, truncate, unique, wordCount } from "@/lib/text";
import { exampleHeadline } from "@/lib/generate/headline";

export type ArcContext = {
  u: TopicUnderstanding;
  k: KnowledgeBase;
  evidence: Evidence;
  audience: string;
  purpose: string;
  target: number;
  labels: Labels;
  includeExamples: boolean;
  dateLocale: string;
};

/**
 * A milestone cut to fit keeps its date and its verb, else the whole line (at most 20 words, from the knowledge base):
 * "PyS60 was a Python 2 interpreter for Series 60 mobile phones." lost "released by Nokia in 2005", and "The most recent
 * amendment to the Montreal Protocol, the 2016 Kigali Amendment." the verb after it (2026-12-18).
 */
export function milestoneLine(item: { text: string; year: number }, max: number): string {
  const short = shortenAtBreak(item.text, max);
  if (!short) return item.text;
  const lostVerb = /,\s+(?:the|an?)\s[^,]*\.$/i.test(short) && /^,\s*\p{Ll}/u.test(item.text.slice(short.length - 1));
  return short.includes(String(item.year)) && !lostVerb ? short : item.text;
}

type Stage = "beginning" | "middle" | "end";

type ArcBeat = {
  key: string;
  stage: Stage;
  /** Lower = more important when the slide budget is tight. */
  priority: number;
  title: (ctx: ArcContext) => string;
  layout: LayoutId;
  purpose: string;
  available?: (ctx: ArcContext) => boolean;
  build: (ctx: ArcContext) => SlideContent;
  grounded?: (ctx: ArcContext) => boolean;
};

const STAGE_LABEL: Record<"explainer" | "teacher" | "pitch", Record<Stage, string>> = {
  explainer: { beginning: "Foundations", middle: "Deep dive", end: "Wrap-up" },
  teacher: { beginning: "Set up", middle: "Teach", end: "Check & close" },
  pitch: { beginning: "The problem", middle: "The business", end: "The ask" },
};

const cap = (value: string) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : value);
const shortTitle = (value: string, max = 64) => truncate(value, max).replace(/…$/, "");
const points = (items: KnowledgeItem[], max = 4) => unique(items.map((item) => item.text), (text) => text.toLowerCase()).slice(0, max);
/** The `n` best points, short ones (≤ 140 characters) first, kept in rank order; never cut ("natural language processing…"). */
const shortFirst = (texts: string[], n: number) => {
  const short = texts.filter((text) => text.length <= 140);
  const keep = new Set((short.length >= n ? short : [...short, ...texts.filter((text) => text.length > 140)]).slice(0, n));
  return texts.filter((text) => keep.has(text));
};
const sourceNote = (items: (KnowledgeItem | null | undefined)[]) => {
  const labels = unique(items.filter(Boolean).map((item) => item!.source), (value) => value);
  return labels.length ? `Source: ${labels.slice(0, 2).join("; ")}${labels.some((label) => /^(Simple English )?Wikipedia/.test(label)) ? " (CC BY-SA)" : ""}` : undefined;
};
const has = (items: unknown[] | null | undefined, min = 1) => (items?.length ?? 0) >= min;

/* Titles follow what the subject is (an event is told in the past tense, in time) and the angle asked for
   ("causes of", "types of", "how … works"); the eyebrow names the idea so the layout director can pick the
   diagram that says it (a fishbone for causes, a tree for types, a vertical timeline for a history). */
/** "agile vs waterfall" → ["agile", "waterfall"]; one subject → [subject]. */
const sidesOf = (phrase: string) => phrase.split(/\s+(?:vs\.?|versus|compared (?:to|with))\s+/i);
const whyTitle = (ctx: ArcContext) => {
  const [a, b] = sidesOf(ctx.u.phrase);
  if (ctx.u.focus === "compare" && b) return shortTitle(`Why ${a} and ${b} matter`);
  return shortTitle(`Why ${ctx.u.phrase} ${ctx.u.event ? "still " : ""}${agree(ctx.u.plural, "matters", "matter")}`);
};
/** "a hybrid work policy" when the sources define it with its article ("A hybrid work policy is…"), else the phrase. */
const withArticle = (ctx: ArcContext) => {
  const text = ctx.k.definition?.text.toLowerCase() ?? "";
  const article = ["a", "an"].find((word) => text.startsWith(`${word} ${ctx.u.phrase.toLowerCase()} `));
  return article ? `${article} ${ctx.u.phrase}` : ctx.u.phrase;
};
const whatTitle = (ctx: ArcContext) => {
  const [a, b] = sidesOf(ctx.u.phrase);
  if (ctx.u.focus === "compare" && b) return shortTitle(`What are ${a} and ${b}?`);
  return shortTitle(`What ${ctx.u.event ? agree(ctx.u.plural, "was", "were") : agree(ctx.u.plural, "is", "are")} ${withArticle(ctx)}?`);
};
const compareTitle = (ctx: ArcContext) => {
  const [a, b] = sidesOf(ctx.u.phrase);
  return shortTitle(b ? `How ${a} and ${b} differ` : `${cap(ctx.u.phrase)} side by side`);
};
const howTitle = (ctx: ArcContext) => {
  const [a, b] = sidesOf(ctx.u.phrase);
  if (ctx.u.focus === "compare" && b) return shortTitle(`How ${a} and ${b} work`);
  return shortTitle(ctx.u.event ? `How ${ctx.u.phrase} unfolded` : `How ${ctx.u.phrase} ${agree(ctx.u.plural, "works", "work")}`);
};
const ideasFrame = (ctx: ArcContext): { title: string; eyebrow: string } => {
  const p = ctx.u.phrase;
  // "Types" and "causes" are only claimed when the source has a section that lists them (see summarize.ts).
  if (ctx.u.focus === "types" && ctx.k.types.length) return { title: shortTitle(`The main types of ${p}`), eyebrow: "Types" };
  if (ctx.u.focus === "causes" && ctx.k.causes.length >= 3) return { title: shortTitle(ctx.u.event ? `What caused ${p}` : `What causes ${p}`), eyebrow: "Root causes" };
  if (ctx.u.focus === "effects") return { title: shortTitle(`The effects of ${p}`), eyebrow: "Effects" };
  if (ctx.u.event) return { title: shortTitle(`What shaped ${p}`), eyebrow: "Key forces" };
  if (ctx.u.focus === "compare") return { title: shortTitle(`Key ideas behind ${sidesOf(p).join(" and ")}`), eyebrow: "Core concepts" };
  return { title: shortTitle(`Key ideas behind ${p}`), eyebrow: "Core concepts" };
};
const timelineTitle = (ctx: ArcContext, first?: string, last?: string) => {
  // The span of the dates shown, never a claim about when the subject began or ended.
  const span = first && last && first !== last ? `, ${first}–${last}` : "";
  return shortTitle(`${ctx.u.event || ctx.u.focus === "history" ? "Key dates" : "Key milestones"}${span}`, 70);
};

/* ── Explainer beats (students, general learners, teachers) ─────────────── */

const EXPLAINER_BEATS: ArcBeat[] = [
  {
    key: "why-it-matters",
    stage: "beginning",
    priority: 2,
    title: whyTitle,
    layout: "bullets",
    purpose: "Hook the audience with why the subject is worth their attention",
    build: (ctx) => {
      // Why an event matters is what it changed, not who played "a central role" in it (French Revolution, 2026-12-19).
      const reasons = ctx.u.event && has(ctx.k.significance, 2) ? ctx.k.significance : has(ctx.k.benefits, 2) ? ctx.k.benefits : ctx.k.keyPoints;
      const items = points(reasons, 4);
      return {
        title: whyTitle(ctx),
        eyebrow: "Why it matters",
        body: items.length ? undefined : `Before the details, think about where ${ctx.u.phrase} shows up in everyday life, study or work.`,
        bullets: items.length
          ? items
          : [`Where do we see ${ctx.u.phrase} around us?`, `What would change without it?`, `Who is affected by it, and how?`],
        footnote: items.length ? sourceNote(reasons.slice(0, 4)) : undefined,
      };
    },
    grounded: (ctx) => has(ctx.k.benefits, 2) || has(ctx.k.keyPoints, 2),
  },
  {
    key: "definition",
    stage: "beginning",
    priority: 1,
    title: whatTitle,
    layout: "bullets",
    purpose: "Define the subject clearly before going deeper",
    // Only with something to say: never instructions to the presenter in place of a definition.
    available: (ctx) => Boolean(ctx.k.definition) || has(ctx.k.keyPoints, 2),
    build: (ctx) => {
      const definition = ctx.k.definition;
      const support = points(ctx.k.keyPoints.filter((item) => item.text !== definition?.text), 3);
      return {
        title: whatTitle(ctx),
        eyebrow: ctx.u.event ? "Overview" : "Definition",
        body: definition?.text,
        bullets: support.length >= 2 ? support : undefined,
        footnote: definition ? sourceNote([definition, ...ctx.k.keyPoints.slice(0, 3)]) : undefined,
      };
    },
    grounded: (ctx) => Boolean(ctx.k.definition),
  },
  {
    key: "key-ideas",
    stage: "middle",
    priority: 1,
    title: (ctx) => ideasFrame(ctx).title,
    layout: "cards",
    purpose: "Break the subject into a few memorable ideas",
    available: (ctx) => has(ctx.k.concepts, 3) || has(ctx.k.keyPoints, 3),
    build: (ctx) => {
      // Types branch from the subject (a tree); causes lead into it (a fishbone, the subject as the effect).
      const parts = ctx.u.focus === "types" && ctx.k.types.length ? ctx.k.types : ctx.u.focus === "causes" && ctx.k.causes.length >= 3 ? ctx.k.causes : null;
      if (parts) {
        const causes = ctx.u.focus === "causes";
        // A fishbone names its causes (the explanations do not fit its bones); a tree gives each type one short line.
        const shown = parts.slice(0, causes ? 6 : 4);
        return {
          ...ideasFrame(ctx),
          layoutHint: causes ? "fishbone" : "tree",
          kicker: cap(ctx.u.phrase),
          body: causes ? cap(ctx.u.phrase) : undefined,
          columns: shown.map((part) => ({ title: part.title, points: !causes && part.text ? [part.text] : [] })),
          footnote: sourceNote(shown.map((part) => ({ text: part.title, locator: part.locator, source: part.source }))),
        } as SlideContent;
      }
      const cards = has(ctx.k.concepts, 3)
        ? ctx.k.concepts.slice(0, 3).map((concept, index) => ({ icon: String(index + 1).padStart(2, "0"), title: cap(concept.title), body: truncate(concept.text, 210) }))
        : ctx.k.keyPoints.slice(0, 3).map((item, index) => ({ icon: String(index + 1).padStart(2, "0"), title: `Idea ${index + 1}`, body: truncate(item.text, 210) }));
      return {
        ...ideasFrame(ctx),
        cards,
        footnote: sourceNote(has(ctx.k.concepts, 3) ? ctx.k.concepts.slice(0, 3) : ctx.k.keyPoints.slice(0, 3)),
      };
    },
    grounded: () => true,
  },
  {
    key: "compare",
    stage: "middle",
    priority: 1,
    title: compareTitle,
    layout: "two-column",
    purpose: "Set the two sides next to each other, each summarised from its own source",
    available: (ctx) => ctx.u.focus === "compare" && ctx.k.sides?.length === 2 && ctx.k.sides.every((side) => side.points.length >= 2),
    build: (ctx) => ({
      title: compareTitle(ctx),
      eyebrow: "Comparison",
      columns: ctx.k.sides!.map((side) => ({ title: side.name, points: side.points.map((point) => truncate(point, 150)) })),
      footnote: sourceNote(ctx.k.sides!.map((side) => ({ text: side.name, locator: side.locator, source: side.source }))),
    }),
    grounded: () => true,
  },
  {
    key: "how-it-works",
    stage: "middle",
    priority: 2,
    title: howTitle,
    layout: "process",
    purpose: "Explain the mechanism or sequence step by step",
    // An event is told by its dated timeline, not by "steps".
    available: (ctx) => !ctx.u.event && has(ctx.k.steps, 3),
    build: (ctx) => ({
      title: howTitle(ctx),
      eyebrow: ctx.u.event ? "Stage by stage" : "Step by step",
      steps: ctx.k.steps.slice(0, 4).map((step, index) => ({ title: exampleHeadline(step.text, `Step ${index + 1}`), detail: truncate(step.text, 190) })),
      footnote: sourceNote(ctx.k.steps.slice(0, 4)),
    }),
    grounded: () => true,
  },
  {
    key: "examples",
    stage: "middle",
    priority: 1,
    title: () => "Real-world examples",
    layout: "cards",
    purpose: "Make the subject concrete with real examples from the sources",
    // An event has turning points, not "real-world examples".
    available: (ctx) => ctx.includeExamples && !ctx.u.event && has(ctx.k.examples, 2),
    build: (ctx) => {
      // Each card names a different thing, and not the subject itself: two cards titled "Python" in a Python lesson
      // said nothing (review 2026-12-13). An example without its own headline gives way to the next one.
      // The source's own heading names an example's context better than a phrase lifted from its sentence: "Negative
      // fractions" over "Then −1/2 represents", "Health and food" over "Women's" (review 2026-12-13). An example
      // without a usable heading, or sharing one with another card, keeps the headline from its sentence.
      const subject = ctx.u.phrase.toLowerCase();
      const headings = ctx.k.examples.map((example) => {
        const section = sectionOf(example.locator);
        const title = section ? headingTitle(section) : "";
        return title && !/^(overview|introduction|summary|examples?|history|other|general|background|prerequisites?|notation|vocabulary|faqs?|frequently asked .*|key .*|.*\b(?:below|above))$/i.test(title) && !title.endsWith("…") ? title : "";
      });
      const titled = ctx.k.examples.map((example, index) => ({
        example,
        title: headings[index] && headings.indexOf(headings[index]) === index ? headings[index] : exampleHeadline(example.text, ""),
      }));
      const distinct = unique(titled.filter((entry) => entry.title && !subject.includes(entry.title.toLowerCase())), (entry) => entry.title.toLowerCase());
      const shown = (distinct.length >= 2 ? distinct : titled).slice(0, 3);
      return {
        title: "Real-world examples",
        eyebrow: "In practice",
        cards: shown.map((entry, index) => ({ icon: String(index + 1).padStart(2, "0"), title: entry.title || `Example ${index + 1}`, body: truncate(entry.example.text, 210) })),
        footnote: sourceNote(shown.map((entry) => entry.example)),
      };
    },
    grounded: () => true,
  },
  {
    key: "milestones",
    stage: "middle",
    priority: 3,
    title: (ctx) => timelineTitle(ctx, ctx.k.milestones[0]?.period, ctx.k.milestones[ctx.k.milestones.length - 1]?.period),
    layout: "timeline",
    purpose: "Show how the subject developed over time",
    available: (ctx) => has(ctx.k.milestones, 3),
    build: (ctx) => {
      const story = ctx.u.event || ctx.u.focus === "history";
      const max = story ? 24 : 17;
      // Events whose line fits with its date first: two whole long lines crowded Python's timeline, and the repair then
      // dropped its 2019 and 2026 entries (2026-12-18). Long lines only when too few fit.
      const fitting = ctx.k.milestones.filter((item) => wordCount(milestoneLine(item, max)) <= max);
      const pool = fitting.length >= Math.min(5, ctx.k.milestones.length) ? fitting : ctx.k.milestones;
      const picked = pool.length > 5 ? [0, 1, 2, 3, 4].map((i) => pool[Math.round((i * (pool.length - 1)) / 4)]) : pool;
      return {
        title: timelineTitle(ctx, picked[0]?.period, picked[picked.length - 1]?.period),
        eyebrow: story ? "History" : "Timeline",
        // A history reads top to bottom, with room for each event's sentence.
        ...(story ? { layoutHint: "timeline-vertical" as LayoutId } : {}),
        // Cut at a sentence or clause, never mid-phrase: "…started being used to…" read as broken (2026-12-11).
        timeline: unique(picked, (item) => item.period).map((item) => ({ period: item.period, title: milestoneLine(item, max) })),
        footnote: sourceNote(picked),
      };
    },
    grounded: () => true,
  },
  // One closer look per further section of the sources (the first three are the key ideas), lowest priority first, so a
  // long deck goes deeper with real material instead of stopping short: 20 slides asked gave 8–12 (review 2026-12-13).
  ...Array.from({ length: 13 }, (_, i): ArcBeat => {
    const index = 3 + i;
    return {
      key: `deeper-${i + 1}`,
      stage: "middle",
      priority: 4 + i,
      title: (ctx) => shortTitle(cap(ctx.k.concepts[index]?.title ?? "A closer look")),
      layout: "bullets",
      purpose: i === 0 ? "Go one level deeper on an important part of the subject" : "Cover a further aspect when there is time",
      // A slide needs more than one sentence of its own: the section's further points, or key points from that section.
      available: (ctx) => {
        const concept = ctx.k.concepts[index];
        return Boolean(concept) && ((concept.points?.length ?? 0) >= 1 || ctx.k.keyPoints.filter((item) => item.locator === concept.locator).length >= 1);
      },
      build: (ctx) => {
        const concept = ctx.k.concepts[index];
        const related = ctx.k.keyPoints.filter((item) => item.locator === concept.locator && similarity(item.text, concept.text) < 0.6);
        const own = concept.points?.length ? concept.points : related.map((item) => item.text);
        const list = own.slice(0, 3).map((text) => truncate(text, 170));
        return { title: shortTitle(cap(concept.title)), eyebrow: "Closer look", body: concept.text, bullets: list.length ? list : undefined, footnote: sourceNote([concept, ...related]) };
      },
      grounded: () => true,
    };
  }),
  {
    key: "challenges",
    stage: "end",
    priority: 2,
    title: (ctx) => (ctx.u.event ? "Conflicts and setbacks" : "Challenges and limitations"),
    layout: "bullets",
    purpose: "Give a balanced view: what is difficult, debated or limited",
    available: (ctx) => has(ctx.k.challenges, 2),
    build: (ctx) => ({
      title: ctx.u.event ? "Conflicts and setbacks" : "Challenges and limitations",
      eyebrow: "A balanced view",
      bullets: points(ctx.k.challenges, 5),
      footnote: sourceNote(ctx.k.challenges.slice(0, 5)),
    }),
    grounded: () => true,
  },
  {
    key: "benefits-vs-challenges",
    stage: "end",
    priority: 3,
    title: () => "Benefits and drawbacks",
    layout: "two-column",
    purpose: "Weigh the advantages against the disadvantages",
    available: (ctx) => !ctx.u.event && has(ctx.k.benefits, 2) && has(ctx.k.challenges, 3),
    build: (ctx) => ({
      title: "Benefits and drawbacks",
      eyebrow: "Weighing it up",
      columns: [
        { title: "Benefits", points: shortFirst(points(ctx.k.benefits, 5), 3) },
        { title: "Drawbacks", points: shortFirst(points(ctx.k.challenges.slice(1), 5), 3) },
      ],
      footnote: sourceNote([...ctx.k.benefits.slice(0, 3), ...ctx.k.challenges.slice(1, 4)]),
    }),
    grounded: () => true,
  },
  {
    key: "data",
    stage: "middle",
    priority: 2,
    title: (ctx) => shortTitle(`${ctx.evidence.series[0]?.name ?? "The data"}`, 70),
    layout: "chart",
    purpose: "Show real values from the uploaded data",
    available: (ctx) => ctx.evidence.series.length > 0,
    build: (ctx) => {
      const series = ctx.evidence.series[0];
      // A line only joins points in time; categories are bars, and shares that make up a whole are a donut.
      const total = series.values.reduce((sum, value) => sum + value, 0);
      const type = series.labels.every((label) => /^(1[0-9]{3}|20[0-9]{2})\b|^(Q[1-4]|H[12]|FY\s?\d{2})\b|^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(label)) && series.values.length > 3
        ? "line"
        : series.unit === "%" && total > 97 && total < 103 && series.values.length <= 6
          ? "donut"
          : "bar";
      return {
        title: shortTitle(series.name, 70),
        eyebrow: "What the data shows",
        chart: { type, unit: series.unit ?? "", origin: "source", data: series.labels.map((label, index) => ({ label, value: series.values[index] })), caption: `Source: ${series.locator}` },
      };
    },
    grounded: () => true,
  },
];

/**
 * Without any source material nothing true can be said about the subject, so the deck stays short: the questions the
 * audience will explore, asked to them. No placeholders, analogies or examples for the presenter to fill in.
 */
const EXPLAINER_FALLBACK: ArcBeat[] = [
  {
    key: "guiding-questions",
    stage: "middle",
    priority: 1,
    title: (ctx) => shortTitle(`Questions about ${ctx.u.phrase}`),
    layout: "step-list",
    purpose: "Structure the explanation around the questions learners ask",
    build: (ctx) => ({
      title: shortTitle(`Questions about ${ctx.u.phrase}`),
      eyebrow: "Guiding questions",
      bullets: [
        whatTitle(ctx),
        ctx.u.event ? `How did ${ctx.u.phrase} unfold?` : `How ${agree(ctx.u.plural, "does", "do")} ${ctx.u.phrase} work?`,
        `Where do we see ${ctx.u.phrase} today?`,
      ],
    }),
  },
];

const EXPLAINER_END = (style: AudienceStyle): ArcBeat[] => [
  {
    key: "takeaways",
    stage: "end",
    priority: 0,
    title: () => "Key takeaways",
    layout: "conclusion",
    purpose: "Summarise what the audience should remember",
    // Takeaways need something to take away; without material there is nothing to summarise.
    available: (ctx) => unique([ctx.k.definition, ...ctx.k.keyPoints, ...ctx.k.examples].filter((item) => item && item.text.split(/\s+/).length <= 26).map((item) => item!.text.toLowerCase()), (text) => text).length >= 2,
    build: (ctx) => {
      // Bullet-length points only (≤ 26 words), so nothing has to be cut mid-sentence.
      const items = unique(
        [ctx.k.definition, ...ctx.k.keyPoints, ...ctx.k.examples].filter((item) => item && item.text.split(/\s+/).length <= 26).map((item) => item!.text),
        (text) => text.toLowerCase(),
      ).slice(0, 3);
      return {
        title: "Key takeaways",
        eyebrow: "Remember this",
        bullets: items.length >= 2 ? items : [`What ${ctx.u.phrase} is, in one sentence`, "How it works, in three steps", "One example you can explain to someone else"],
        footnote: items.length >= 2 ? sourceNote([ctx.k.definition, ...ctx.k.keyPoints].slice(0, 3)) : undefined,
      };
    },
  },
];

function quizQuestions(ctx: ArcContext): string[] {
  const p = ctx.u.plural;
  const questions = [`In one sentence, what ${ctx.u.event ? agree(p, "was", "were") : agree(p, "is", "are")} ${withArticle(ctx)}?`];
  const concept = ctx.k.concepts.find((entry) => !META_CONCEPT.test(entry.title.trim()) && entry.title.split(/\s+/).length <= 5);
  if (has(ctx.k.concepts, 2) && concept) questions.push(`Explain “${concept.title}” in your own words.`);
  if (has(ctx.k.steps, 3)) questions.push(ctx.u.event ? `What were the main stages of ${ctx.u.phrase}?` : `What are the main steps in how ${ctx.u.phrase} ${agree(p, "works", "work")}?`);
  // An event has consequences, not examples: "Give one real-world example of the French Revolution" (2026-12-19).
  if (ctx.u.event) questions.push(`Name one way ${ctx.u.phrase} still matters today.`);
  else if (has(ctx.k.examples, 1)) questions.push(`Give one real-world example of ${ctx.u.phrase}.`);
  if (!ctx.u.event && has(ctx.k.challenges, 1)) questions.push(`Name one challenge or limitation, and suggest a response.`);
  if (questions.length < 3) questions.push(`Why ${agree(p, "does", "do")} ${ctx.u.phrase} matter?`, "What would you like to learn more about?");
  return questions.slice(0, 4);
}

/**
 * A team or a general audience discusses; it is not tested. "In one sentence, what is hybrid work policy?" and "Explain
 * “Training and education” in your own words" closed two business decks (review 2026-12-13).
 */
function discussionQuestions(ctx: ArcContext): string[] {
  const concept = ctx.k.concepts.find((entry) => !META_CONCEPT.test(entry.title.trim()) && entry.title.split(/\s+/).length <= 5);
  const questions = [
    concept ? `What does “${concept.title}” mean for us?` : `Where ${agree(ctx.u.plural, "does", "do")} ${ctx.u.phrase} matter most for us?`,
    has(ctx.k.challenges, 1) ? "Which of these challenges affects us most, and how would we respond?" : `What would we need to know before acting on ${ctx.u.phrase}?`,
    has(ctx.k.examples, 1) ? "Which example is closest to our situation?" : "What should we do next?",
  ];
  return questions;
}

/*
 * No teacher-only slides. "Learning objectives", a timed "Lesson plan" and a "Class activity" were the same template in
 * every lesson ("Define fractions accurately", "Hook 0–5 min"), slides about the class instead of the subject. A lesson
 * is taught from the subject's own content and closes with the questions that check it (review 2026-12-13).
 */

/** Section-like concept names that make a poor question ("Explain “Prerequisites” in your own words"). */
// Also headings that name a kind of section rather than an idea: "Explain 'Statistics'" (hybrid work) and "Explain
// 'Processes'" (water cycle) were quiz questions (2026-12-13).
const META_CONCEPT = /^(origins?|names?|type|signs and symptoms|prerequisites?|vocabulary|terminology|etymology|overview|history|background|definitions?|notation|nomenclature|introduction|summary|see also|statistics|processes|process|types|kinds|forms|uses|applications|research|description|characteristics|properties|features|methods|causes|effects|impacts?|examples?|data|trends|regulation|legislation|criticism|controversy|reception|legacy|society and culture|in popular culture|by country|worldwide|global|regional|.*\b(?:country|region|states|kingdom)\b.*|design philosophy.*|.*proposals?|.*!$)$/i;

/**
 * "Key takeaways" as a recap: one short line from each content slide, in deck order, so it sums up the whole talk
 * instead of repeating the definition slide's own bullets.
 */
// The lead statement of each slide, not its shortest line: the shortest was often trivia ("The practice of working at
// home has been documented for centuries."), an example ("For example, weight is a force…") or a line that needs its
// slide ("In a separate question, 7% said…") (review 2026-12-13). Examples and dates illustrate; they are not recapped.
const RECAP_SKIP = /^(examples|milestones|history|timeline|references|qa|quiz|agenda|title|code|data(-\d)?|quote-source)$/;
export const NOT_A_TAKEAWAY =
  /^(for (example|instance)|e\.g\.|such as|this|these|that|those|it|its|they|their|he|she|also|however|but|and|so|then|in a separate|as of|among (all|the)|in (1[0-9]{3}|20[0-9]{2})|on \d)\b|\b(below|above) (table|figure|list)\b|\bthe following\W*$/i;
export function recapLines(slides: SlideDraft[], max = 4): string[] {
  const lines: string[] = [];
  for (const slide of slides) {
    if (RECAP_SKIP.test(slide.key ?? "")) continue;
    const c = slide.content;
    const candidates = [c.body, ...(c.bullets ?? []), ...(c.cards ?? []).map((card) => card.body), ...(c.steps ?? []).map((step) => step.detail), ...(c.columns ?? []).flatMap((column) => column.points ?? [])]
      // A statement, not a question: "Where do we see research methods today?" is not something to remember.
      .filter((text): text is string => Boolean(text) && /[.!]$/.test(text!.trim()) && text!.split(/\s+/).length >= 6 && text!.split(/\s+/).length <= 22 && !text!.includes("…") && !NOT_A_TAKEAWAY.test(text!.trim()));
    const pick = candidates.find((text) => !lines.includes(text));
    if (pick) lines.push(pick);
    if (lines.length >= max) break;
  }
  return lines;
}

/* ── Investor pitch beats ───────────────────────────────────────────────── */

export const PLACEHOLDER = "Add your figure";
/** Footnote on a pitch slide that still shows template guidance; the deck matrix flags it until the founder replaces it. */
export const TO_FILL = "Template guidance: replace with your own facts before presenting.";
const withGuidance = (note?: string) => (note ? `${note} · ${TO_FILL}` : TO_FILL);

const PITCH_BEATS: ArcBeat[] = [
  {
    key: "problem",
    stage: "beginning",
    priority: 0,
    title: () => "The problem",
    layout: "bullets",
    purpose: "Show a painful, specific problem worth solving",
    build: (ctx) => {
      // The company's own "Known limitations" are its weaknesses, not the customer's problem.
      const problems = ctx.k.challenges.filter((item) => !/§.*\b(limitations?|known issues?|caveats?)\b/i.test(item.locator));
      const grounded = points(problems, 3);
      return {
        title: "The problem",
        eyebrow: "Why this matters",
        body: "The customer's pain today, in one sentence.",
        bullets: grounded.length >= 2 ? grounded : ["Who has the problem, and how often", "What it costs them today (time, money, risk)", "Why current options fall short"],
        footnote: withGuidance(grounded.length >= 2 ? sourceNote(problems.slice(0, 3)) : undefined),
      };
    },
  },
  {
    key: "solution",
    stage: "beginning",
    priority: 0,
    title: () => "Our solution",
    layout: "cards",
    purpose: "Explain the product and the change it makes",
    build: (ctx) => ({
      title: "Our solution",
      eyebrow: "What we do",
      cards: [
        { icon: "01", title: "What it is", body: ctx.k.definition ? truncate(ctx.k.definition.text, 180) : `What ${ctx.u.phrase} is, in one sentence.` },
        { icon: "02", title: "How it helps", body: has(ctx.k.benefits, 1) ? truncate(ctx.k.benefits[0].text, 180) : "The main outcome for the customer, in one sentence." },
        { icon: "03", title: "Why it's different", body: "The one thing we do that alternatives cannot easily copy." },
      ],
      footnote: withGuidance(ctx.k.definition || has(ctx.k.benefits, 1) ? sourceNote([ctx.k.definition, ctx.k.benefits[0]]) : undefined),
    }),
  },
  {
    key: "why-now",
    stage: "beginning",
    priority: 2,
    title: () => "Why now",
    layout: "bullets",
    purpose: "Explain the change that makes this the right moment",
    build: (ctx) => {
      const grounded = points(ctx.k.milestones.slice(-3).map((item) => ({ text: item.text, locator: item.locator, source: item.source })), 3);
      return {
        title: "Why now",
        eyebrow: "Timing",
        bullets: grounded.length >= 2 ? grounded : ["A technology shift that makes the solution possible", "A change in customer behaviour or regulation", "A gap competitors have not filled"],
        footnote: grounded.length >= 2 ? sourceNote(ctx.k.milestones.slice(-3)) : TO_FILL,
      };
    },
  },
  {
    key: "how-it-works",
    stage: "middle",
    priority: 2,
    title: () => "How it works",
    layout: "process",
    purpose: "Show the product flow from the customer's point of view",
    build: (ctx) => ({
      title: "How it works",
      eyebrow: "Product",
      steps: has(ctx.k.steps, 3)
        ? ctx.k.steps.slice(0, 4).map((step, index) => ({ title: exampleHeadline(step.text, `Step ${index + 1}`), detail: truncate(step.text, 190) }))
        : [
            { title: "Sign up", detail: "The customer starts in minutes" },
            { title: "Connect", detail: "Their existing data or tools are linked" },
            { title: "Get value", detail: "The first useful result appears" },
            { title: "Expand", detail: "Usage grows across the team" },
          ],
      footnote: has(ctx.k.steps, 3) ? sourceNote(ctx.k.steps.slice(0, 4)) : TO_FILL,
    }),
  },
  {
    key: "market",
    stage: "middle",
    priority: 1,
    title: () => "Market opportunity",
    layout: "kpi",
    purpose: "Size the opportunity without inventing numbers",
    build: () => ({
      title: "Market opportunity",
      eyebrow: "Market",
      metrics: [
        { label: "Total addressable market", value: PLACEHOLDER, note: "Everyone who could use it", origin: "illustrative" as const },
        { label: "Serviceable market", value: PLACEHOLDER, note: "Who you can reach", origin: "illustrative" as const },
        { label: "Obtainable market", value: PLACEHOLDER, note: "Realistic 3-year share", origin: "illustrative" as const },
      ],
    }),
  },
  {
    key: "business-model",
    stage: "middle",
    priority: 1,
    title: () => "Business model",
    layout: "cards",
    purpose: "Explain how the company makes money",
    build: () => ({
      title: "Business model",
      eyebrow: "How we make money",
      cards: [
        { icon: "01", title: "Who pays", body: "The buyer and the budget it comes from." },
        { icon: "02", title: "Pricing", body: "Subscription, usage or licence — and the price point." },
        { icon: "03", title: "Unit economics", body: "Customer acquisition cost against lifetime value." },
      ],
      footnote: TO_FILL,
    }),
  },
  {
    key: "traction",
    stage: "middle",
    priority: 1,
    title: (ctx) => (ctx.evidence.series.length ? shortTitle(`Traction: ${ctx.evidence.series[0].name}`, 70) : "Traction"),
    layout: "kpi",
    purpose: "Show evidence that customers want this",
    build: (ctx) => {
      const series = ctx.evidence.series[0];
      if (series) {
        return {
          title: shortTitle(`Traction: ${series.name}`, 70),
          eyebrow: "Traction",
          layoutHint: "chart",
          chart: { type: series.values.length > 6 ? "line" : "bar", unit: "", origin: "source", data: series.labels.map((label, index) => ({ label, value: series.values[index] })), caption: `Source: ${series.locator}` },
        } as SlideContent;
      }
      return {
        title: "Traction",
        eyebrow: "Proof",
        metrics: [
          { label: "Customers or users", value: PLACEHOLDER, note: "Paying or active", origin: "illustrative" as const },
          { label: "Revenue or growth", value: PLACEHOLDER, note: "Monthly or annual", origin: "illustrative" as const },
          { label: "Retention", value: PLACEHOLDER, note: "Share still active", origin: "illustrative" as const },
        ],
      };
    },
  },
  {
    key: "competition",
    stage: "middle",
    priority: 2,
    title: () => "Competitive landscape",
    layout: "table",
    purpose: "Show how the solution compares with alternatives",
    build: () => ({
      title: "Competitive landscape",
      eyebrow: "Competition",
      table: {
        headers: ["Option", "Strength", "Weakness"],
        rows: [
          ["Doing nothing", "No cost to switch", "The problem stays"],
          ["Existing tools", "Familiar to buyers", "Not built for this need"],
          ["Us", "Built for this need", "Newer brand"],
        ],
      },
      footnote: TO_FILL,
    }),
  },
  {
    key: "go-to-market",
    stage: "middle",
    priority: 3,
    title: () => "Go-to-market plan",
    layout: "timeline",
    purpose: "Show how the company will reach customers",
    build: () => ({
      title: "Go-to-market plan",
      eyebrow: "Growth",
      timeline: [
        { period: "Phase 1", title: "Early adopters", detail: "Direct outreach to the first customer segment" },
        { period: "Phase 2", title: "Repeatable sales", detail: "A proven channel and sales playbook" },
        { period: "Phase 3", title: "Scale", detail: "Partnerships and new segments" },
      ],
      footnote: TO_FILL,
    }),
  },
  {
    key: "team",
    stage: "end",
    priority: 2,
    title: () => "The team",
    layout: "org-chart",
    purpose: "Show why this team can win",
    build: () => ({
      title: "The team",
      eyebrow: "Team",
      hierarchy: [
        { level: "Founders", nodes: ["Founder — CEO", "Co-founder — CTO"] },
        { level: "Key hires", nodes: ["Product", "Sales", "Operations"] },
        { level: "Advisors", nodes: ["Industry advisor", "Technical advisor"] },
      ],
      footnote: TO_FILL,
    }),
  },
];

const PITCH_END: ArcBeat[] = [
  {
    key: "the-ask",
    stage: "end",
    priority: 0,
    title: () => "The ask",
    layout: "conclusion",
    purpose: "State the investment requested and what it will achieve",
    build: (ctx) => ({
      title: "The ask",
      eyebrow: "Investment",
      cards: [
        { icon: "1", title: "Raising", body: "The amount you are raising and the instrument." },
        { icon: "2", title: "Use of funds", body: "Where the money goes: product, sales, team." },
        { icon: "3", title: "Milestones", body: "What will be true when the money is spent." },
      ],
      bullets: [
        `Decision requested: back ${ctx.u.phrase} at this stage`,
        "Next step: a follow-up meeting with the full data room",
      ],
      footnote: TO_FILL,
    }),
  },
];

/* ── Assembly ───────────────────────────────────────────────────────────── */

export type ArcResult = { slides: SlideDraft[]; arc: "explainer" | "teacher" | "pitch"; groups: string[] };

export function buildArc(ctx: ArcContext): ArcResult {
  const arc: "explainer" | "teacher" | "pitch" = ctx.u.kind === "pitch" ? "pitch" : ctx.u.style === "teacher" ? "teacher" : "explainer";
  const knowledgeLight = ctx.k.richness < 6;
  const hasResearch = ctx.evidence.hasResearch;

  let pool: ArcBeat[];
  let endings: ArcBeat[];
  if (arc === "pitch") {
    pool = PITCH_BEATS;
    endings = PITCH_END;
  } else {
    pool = [...EXPLAINER_BEATS, ...(knowledgeLight ? EXPLAINER_FALLBACK : [])];
    endings = EXPLAINER_END(ctx.u.style).filter((beat) => !beat.available || beat.available(ctx));
  }
  // A class presentation goes straight into the subject: an agenda of the slides that follow tells the class what it
  // will do instead of teaching it. A pitch keeps its map of the argument.
  const withAgenda = arc === "pitch";

  // Fixed frame: title (+ agenda) + endings + closing (quiz / Q&A) (+ references when grounded).
  // In decks shorter than 7 slides the agenda is dropped (see below), which frees one slot for content.
  const fixed = (withAgenda && ctx.target >= 7 ? 2 : 1) + endings.length + 1 + (hasResearch ? 1 : 0);
  const budget = Math.max(0, ctx.target - fixed);
  const usable = pool.filter((beat) => !beat.available || beat.available(ctx));
  // The beat that answers the angle asked for ("how … works", "causes of …", a history) is never cut for budget.
  const lead = ({ how: "how-it-works", types: "key-ideas", causes: "key-ideas", effects: "key-ideas", history: "milestones", compare: "compare" } as Record<string, string>)[ctx.u.focus ?? ""] ?? (ctx.u.event ? "milestones" : "");
  const rank = (beat: ArcBeat) => (beat.key === lead ? -1 : beat.priority);
  const chosen = [...usable].sort((a, b) => rank(a) - rank(b)).slice(0, budget);
  const ordered = usable.filter((beat) => chosen.includes(beat));
  const stageOrder: Stage[] = ["beginning", "middle", "end"];
  ordered.sort((a, b) => stageOrder.indexOf(a.stage) - stageOrder.indexOf(b.stage));

  const references: Reference[] = ctx.evidence.references;
  // The subject names the centre of a hub, cycle or mind map when the director draws one; without it every hub showed
  // the same target icon in its centre (all ten review decks, 2026-12-18). Only short enough to read inside the circle.
  const centre = ctx.u.phrase.split(/\s+/).length <= 4 && ctx.u.phrase.length <= 34 ? cap(ctx.u.phrase) : undefined;
  const draft = (beat: ArcBeat): SlideDraft => {
    const content = beat.build(ctx);
    if (centre && !content.kicker && beat.stage === "middle") content.kicker = centre;
    const layout = (content as { layoutHint?: LayoutId }).layoutHint ?? beat.layout;
    delete (content as { layoutHint?: LayoutId }).layoutHint;
    return {
      key: beat.key,
      layout,
      title: content.title || beat.title(ctx),
      eyebrow: content.eyebrow,
      purpose: beat.purpose,
      content: { ...content, title: content.title || beat.title(ctx) },
      sources: beat.grounded?.(ctx) || /^Source:/.test(content.footnote ?? "") ? references : [],
    };
  };

  const middle = ordered.map(draft);
  // Takeaways recap the slides before them; with too little to recap, the slide is left out rather than repeated.
  const ends = endings
    .map(draft)
    .map((slide) => {
      if (slide.key !== "takeaways") return slide;
      const recap = recapLines(middle);
      return recap.length >= 2 ? { ...slide, content: { ...slide.content, bullets: recap } } : null;
    })
    .filter((slide): slide is SlideDraft => Boolean(slide));
  const stageNames = STAGE_LABEL[arc];
  const groups = stageOrder
    .map((stage) => ({ label: stageNames[stage], titles: [...ordered, ...endings].filter((beat) => beat.stage === stage).map((beat) => beat.title(ctx)) }))
    .filter((group) => group.titles.length);

  // Cover label: the subject domain when one was recognised, otherwise what kind of session this is.
  const coverLabel =
    arc === "pitch"
      ? "Investor presentation"
      : ctx.u.domain !== "generic"
        ? ctx.u.domainLabel
        : arc === "teacher"
          ? "Lesson"
          : ctx.u.style === "student"
            ? "Learning module"
            : "Overview";
  // The cover carries content only: a promise line for the audience, never the form's own fields (audience, purpose)
  // or notes about how the deck was made.
  const coverPromise =
    arc === "pitch"
      ? "The problem, our solution and the opportunity"
      : arc === "teacher"
        ? "Learn it, practise it, check it"
        : ctx.u.event
          ? "What happened, why, and what it changed"
          : "What it is, how it works and why it matters";
  const slides: SlideDraft[] = [];
  slides.push({
    key: "title",
    layout: "title",
    title: ctx.u.title,
    eyebrow: coverLabel,
    purpose: "Introduce the subject and who the presentation is for",
    content: {
      title: ctx.u.title,
      eyebrow: coverLabel,
      subtitle: coverPromise,
      footnote: new Date().toLocaleDateString(ctx.dateLocale, { day: "numeric", month: "long", year: "numeric" }),
    },
    sources: references,
  });

  if (withAgenda) {
    slides.push({
      key: "agenda",
      layout: "agenda",
      title: ctx.labels.agendaTitle,
      eyebrow: ctx.labels.agendaEyebrow,
      purpose: "Show the beginning, middle and end of the story",
      content: {
        title: ctx.labels.agendaTitle,
        eyebrow: ctx.labels.agendaEyebrow,
        columns: groups.map((group) => ({ title: group.label, points: group.titles.slice(0, 3) })),
      },
    });
  }

  slides.push(...middle, ...ends);

  if (hasResearch) {
    const web = ctx.evidence.references.filter((reference) => reference.kind === "web");
    slides.push({
      key: "references",
      layout: "references",
      title: ctx.labels.sourcesTitle,
      eyebrow: ctx.labels.sourcesEyebrow,
      purpose: "Credit every source used in the presentation",
      content: {
        title: ctx.labels.sourcesTitle,
        eyebrow: ctx.labels.sourcesEyebrow,
        references: ctx.evidence.references,
        footnote: !web.length
          ? undefined
          : web.some((reference) => reference.detail?.startsWith("Web page"))
            ? "Wikipedia text is CC BY-SA 4.0; other web pages are quoted for reference and stay their publishers' copyright."
            : "Wikipedia text is available under CC BY-SA 4.0; links point to the exact articles used.",
      },
      sources: references,
    });
  }

  if (arc === "pitch" || (ctx.u.style !== "student" && ctx.u.style !== "teacher")) {
    // A quiz is for a class; everyone else closes with questions and discussion.
    const general = arc !== "pitch";
    slides.push({
      key: "qa",
      layout: "qa",
      title: ctx.labels.qaTitle,
      eyebrow: ctx.labels.qaEyebrow,
      purpose: "Invite questions and agree next steps",
      content: {
        title: ctx.labels.qaTitle,
        subtitle: "Thank you",
        body: general ? undefined : "We would love your questions, and to agree the next step.",
        // Open questions about the subject itself, for the discussion.
        bullets: general ? discussionQuestions(ctx) : ["What would you need to see to invest?", "Which risk concerns you most?", "Who else should we speak to?"],
        footnote: ctx.u.title,
      },
    });
  } else {
    slides.push({
      key: "quiz",
      layout: "qa",
      title: "Check your understanding",
      eyebrow: ctx.labels.qaEyebrow,
      purpose: "Check learning with short questions, then open the floor",
      content: {
        title: "Check your understanding",
        subtitle: "Questions & discussion",
        body: "Try to answer these without looking back at the slides.",
        bullets: quizQuestions(ctx),
        footnote: ctx.u.title,
      },
    });
  }

  // Very short decks: the agenda is the first thing to go; provenance and the closing are never dropped.
  if (slides.length > ctx.target) {
    const agendaIndex = slides.findIndex((slide) => slide.key === "agenda");
    if (agendaIndex >= 0) slides.splice(agendaIndex, 1);
  }

  return { slides, arc, groups: groups.map((group) => group.label) };
}
