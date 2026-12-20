import type { LayoutId, SlideContent, SlideDraft } from "@/lib/types";
import type { SourceDocument } from "@/lib/generate/evidence";
import { extractEvidence, findQuotes, topicKeywords } from "@/lib/generate/evidence";
import { detectDomain, PROFILES, type DomainProfile } from "@/lib/generate/profiles";
import { shortenAtBreak, truncate, unique } from "@/lib/text";
import { exampleHeadline, namedActor } from "@/lib/generate/headline";
import { ENGLISH_LABELS, resolveDeckLanguage, type Labels } from "@/lib/i18n/languages";
import { agree, isEventSubject, isPluralPhrase, naturalPhrase, naturalTitle, recaseFromTitle, recommendSlideCount, respellFromTitle, stripRequest, subjectFocus, understandTopic, type AudienceStyle, type TopicUnderstanding } from "@/lib/generate/understand";
import { BENEFIT_SECTION, buildKnowledge, CHALLENGE_SECTION, compressClean, focusWords, hasVerb, isFurniture, sectionOf, topicPoints, type KnowledgeBase, type SlideTopic } from "@/lib/generate/summarize";
import { buildArc, recapLines } from "@/lib/generate/arcs";
import { dedupeDeck, mapSlideText, polishText } from "@/lib/generate/consistency";
import { planStory } from "@/lib/generate/story-plan";
import { rebuildFromSources } from "@/lib/generate/rebuild";
import { paperDeck } from "@/lib/generate/paper";

export type DeckBlueprint = {
  title: string;
  domain: string;
  narrative: string[];
  slides: SlideDraft[];
  constraints: string[];
  warnings: string[];
  /** How the request was read (subject, domain, deck type, audience style) with reasons. */
  understanding?: TopicUnderstanding;
  /** Which storyline was used. */
  arc?: "decision" | "technical" | "explainer" | "teacher" | "pitch" | "rebuild" | "paper";
  /** Final slide count and, when chosen automatically, why. */
  slideCount?: number;
  slideCountReason?: string | null;
  knowledge?: { richness: number; sources: string[]; examples: number; definitions: number; milestones: number };
  /** Points removed because an earlier slide already made them. */
  repeatsRemoved?: number;
};

type Context = {
  topic: string;
  topicPhrase: string;
  deckTitle: string;
  audience: string;
  purpose: string;
  tone: string;
  profile: DomainProfile;
  keywords: string[];
  evidence: ReturnType<typeof extractEvidence>;
  documents: SourceDocument[];
  slideTarget: number;
  narrativeGroups: { label: string; titles: string[] }[];
  labels: Labels;
  languageCode: string;
  knowledge: KnowledgeBase;
  includeExamples: boolean;
  /** Subject is plural ("data centres") — verbs agree ("are", "work"). */
  plural: boolean;
};

const capFirst = (value: string) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : value);

/**
 * What the research is about, read from its own definition ("Mobile banking is a service…" → "mobile banking"), so the
 * research slides name the real subject. Falls back to the deck's subject phrase.
 */
function researchSubject(ctx: Context): { phrase: string; plural: boolean } {
  // "Electric motorcycles and scooters" for a deck on launching an electric scooter: the half the person asked about.
  const asked = (phrase: string) => {
    const pair = phrase.match(/^((?:[\p{L}-]+ )?)([\p{L}-]+) and ([\p{L}-]+)$/iu);
    const has = (word: string) => ctx.keywords.some((keyword) => word.toLowerCase().startsWith(keyword.replace(/e?s$/, "")));
    return pair && has(pair[2]) !== has(pair[3]) ? `${pair[1]}${has(pair[2]) ? pair[2] : pair[3]}` : phrase;
  };
  // "In software engineering, a microservice architecture is…" → the field is a lead-in, not the subject.
  const definitionText = ctx.knowledge.definition?.text.replace(/^(in|within|for)\s+[^,]{2,40},\s*/i, "");
  const lead = definitionText?.match(/^(.{3,90}?)\s+(is|are|refers to|means)\b/i);
  // "Mobile banking, also known as app-based banking" → "Mobile banking".
  const head = lead ? lead[1].split(/,|\s+\(|\s+also known as\s+|\s+or\s+/i)[0].replace(/^(the|an?)\s+/i, "").trim() : "";
  const phrase = head ? naturalPhrase(head) : "";
  if (phrase && phrase.split(/\s+/).length <= 5 && !/^(it|this|that|they|there)\b/i.test(phrase)) return { phrase: asked(phrase), plural: lead![2].toLowerCase() === "are" };
  // No defining sentence: name the slides after the article the facts came from ("Cloud computing" for a deck on
  // "Cloud migration for retail banks"), never after a subject the article does not cover.
  const source = [...ctx.knowledge.milestones, ...ctx.knowledge.concepts, ...ctx.knowledge.keyPoints].find((item) => /^wikipedia\s+\u2014\s+/i.test(item.source))?.source;
  const article = source ? naturalPhrase(source.replace(/^wikipedia\s+\u2014\s+/i, "").replace(/\s+\([^)]*\)$/, "")) : "";
  if (article && article.toLowerCase() !== ctx.topicPhrase.toLowerCase() && article.split(/\s+/).length <= 5) return { phrase: asked(article), plural: isPluralPhrase(article) };
  return { phrase: ctx.topicPhrase, plural: ctx.plural };
}

/** A source sentence as a short slide point. */
// A cut at a natural break needs no "…": "…second-largest solar growth market…" read as a broken sentence (2026-12-11).
const shortPoint = (text: string, words = 16) => compressClean(text, words) ?? shortenAtBreak(text, words + 4) ?? truncate(text, 110);

/**
 * Sentences that read well on a slide: they shorten cleanly and are not list items glued together by text extraction
 * ("…linked accounts Paying third parties…").
 */
const slideWorthy = (item: { text: string }, words = 16) => Boolean(compressClean(item.text, words)) && !/\b[a-z]{3,} [A-Z][a-z]+ing\b/.test(item.text) && !/…$/.test(item.text);

/** Real advantages and real problems, not any sentence that says "provides" or "however". */
const STRONG_BENEFIT = /\b(benefits?|advantages?|improv\w+|reduc\w+ (the )?(cost|time|risk|need)|sav(es?|ing) (time|money|cost)|convenien\w*|faster|cheaper|easier|safer|more (efficient|accessible|secure|reliable)|increas\w+ (access|efficiency|productivity|inclusion|reach)|allows? (users|customers|people|patients|students) to|makes? it (possible|easier))\b/i;
const STRONG_CHALLENGE = /\b(challenges?|risks?|limitations?|concerns?|drawbacks?|disadvantages?|threats?|barriers?|problems?|fraud|attacks?|vulnerab\w*|costly|expensive|difficult\w*|lack of|shortage)\b/i;

/** The sections of the sources a slide drew on, for its credit line. */
export function creditFor(items: { locator: string; source: string }[]): string {
  const sources = unique(items.map((item) => item.source), (value) => value);
  return `Source: ${sources.slice(0, 2).join("; ")}${sources.some((source) => source.startsWith("Wikipedia")) ? " (CC BY-SA)" : ""}`;
}

const sentenceList = (items: { text: string }[]) => items.map((item) => item.text).join(" ");

/**
 * Facts fit to quote: whole sentences (not a quotation's tail glued to the next sentence, not starting mid-sentence),
 * and not the definition, which already has its own slide.
 */
function findingFacts(ctx: Context) {
  const definition = ctx.knowledge.definition?.text.toLowerCase().slice(0, 60);
  const web = new Set(ctx.documents.filter((document) => document.meta?.sourceType === "web").map((document) => document.filename));
  return ctx.evidence.facts.flatMap((fact) => {
    const text = fact.text.replace(/\s+/g, " ").trim();
    if (/^[a-z"“”'‘’]/.test(text) || /[.!?]["”]\s+\p{Lu}/u.test(text) || ((text.match(/["“”]/g)?.length ?? 0) % 2 === 1)) return [];
    // "This pattern…" points back at a sentence the slide does not show.
    if (/^(this|these|those|it|they|such)\b/i.test(text)) return [];
    // Menus and link lists are not facts, and a fact that only fits cut mid-word is left out rather than shown broken:
    // a scooter deck's "Additional evidence" slide was three run-together article titles ending in "…" (2026-12-18).
    const clean = isFurniture(text) ? null : compressClean(text, 26);
    if (!clean || (web.has(fact.document) && !hasVerb(clean)) || (definition && text.toLowerCase().includes(definition.slice(0, 40)))) return [];
    return [{ ...fact, text: clean }];
  });
}

/** A findings slide from the usable facts starting at `from` (a second findings slide shows the next ones, not the same). */
function findingsContent(ctx: Context, from: number) {
  const facts = findingFacts(ctx).slice(from, from + 4);
  return {
    title: "What the evidence shows",
    eyebrow: "Evidence",
    // The facts, credited once below like every other slide: a "HIGH" chip and a web page's whole title and section per
    // row overflowed their column and were notes about the deck, not content (2026-12-19).
    findings: facts.map((fact) => ({ finding: fact.text })),
    footnote: creditFor(facts.map((fact) => ({ locator: fact.locator, source: fact.document }))),
  };
}

/** Source sections worth a card: a real name (not "Concept" or "Other") and a sentence that reads well. */
function goodConcepts(ctx: Context) {
  // Section names that describe the article, not the subject ("Definition", "Usage", "History") make empty card titles.
  // "Benefits" belongs on the benefits-and-challenges slide, not as an area.
  return ctx.knowledge.concepts.filter(
    (concept) =>
      !/^(concepts?|other|others|general|miscellaneous|details?|background|description|terminology|definitions?|overview|introduction|usage|uses|history|etymology|summary)$/i.test(concept.title.trim()) &&
      !BENEFIT_SECTION.test(concept.title.trim()) &&
      slideWorthy(concept, 20),
  );
}

/**
 * Examples that are real cases: sentences naming an organisation, person or place ("Laxmi Bank Limited launched…"),
 * each actor once. Dated events already shown on the history slide are left to it. Falls back to the extracted
 * example sentences when the sources name nobody.
 */
function realExamples(ctx: Context) {
  // Sentences other research slides already show are not repeated here.
  const shown = new Set([...(ctx.knowledge.milestones.length >= 3 ? ctx.knowledge.milestones.slice(0, 5) : []), ...goodConcepts(ctx).slice(0, 4), ...ctx.knowledge.keyPoints.slice(0, 3)].map((item) => item.text));
  const seen = new Set<string>();
  const named = [...ctx.knowledge.examples, ...ctx.knowledge.keyPoints.slice(3), ...ctx.knowledge.milestones, ...ctx.knowledge.benefits]
    .filter((item) => !shown.has(item.text) && slideWorthy(item, 26) && !/\b(survey\w*|study|studies|according to|report(ed)?)\b/i.test(item.text))
    .filter((item) => {
      const actor = namedActor(item.text);
      // A lone acronym ("ATM", "SMS") is a technology, not a case.
      if (!actor || seen.has(actor.toLowerCase()) || /^(the|a|an)$/i.test(actor) || /^[A-Z0-9-]{2,5}$/.test(actor)) return false;
      seen.add(actor.toLowerCase());
      return true;
    });
  if (named.length >= 2) return named;
  // Unnamed example sentences from a web article read as fragments ("To be able…"), so only an uploaded document's own
  // examples are used without a named actor; otherwise the slide is left out rather than filled with weak cards.
  return ctx.knowledge.examples.filter((item) => slideWorthy(item, 26) && !item.source.startsWith("Wikipedia"));
}

function prosAndCons(ctx: Context) {
  // Challenges and benefits may come from either list (a "however" sentence can still name a benefit).
  // A sentence from the source's own "Benefits" or "Criticism" section counts even without a cue word.
  const pool = [...ctx.knowledge.benefits, ...ctx.knowledge.challenges, ...ctx.knowledge.keyPoints].filter((item) => slideWorthy(item));
  const isBenefit = (item: { text: string; locator: string }) => BENEFIT_SECTION.test(sectionOf(item.locator)) || (STRONG_BENEFIT.test(item.text) && !STRONG_CHALLENGE.test(item.text));
  const isChallenge = (item: { text: string; locator: string }) => CHALLENGE_SECTION.test(sectionOf(item.locator)) || STRONG_CHALLENGE.test(item.text);
  const benefits = unique(pool.filter(isBenefit), (item) => item.text).slice(0, 4);
  const challenges = unique(pool.filter((item) => isChallenge(item) && !benefits.includes(item)), (item) => item.text).slice(0, 4);
  return { benefits, challenges };
}

/** What a decision rests on. Each is a slide of its own when the sources answer it with three facts or more. */
const QUESTIONS: { key: string; title: string; topic: SlideTopic }[] = [
  { key: "demand", title: "Market and demand", topic: { words: /\b(?:sales|sold|market|demand|units|growth|grow(?:n|ing)?|share|customers)\b/i, section: /\b(?:market|sales|demand|adoption)\b/i, question: "How big is the market and how fast does it grow?" } },
  { key: "cost", title: "Costs and savings", topic: { words: /\b(?:prices?|priced|costs?|cheaper|expensive|lakh|crore|rs|subsid\w+|affordab\w+|savings?)\b|[₹$€£]/i, section: /\b(?:cost|price|pricing|economics|finance)\b/i, question: "What does it cost to buy, run or build?" } },
  { key: "rules", title: "Rules and incentives", topic: { words: /\b(?:regulat\w+|laws?|licen[cs]\w+|legal\w*|subsid\w+|incentives?|complian\w+|tax(?:es)?)\b/i, section: /\b(?:regulat\w+|legal|legislation|law)\b/i, question: "Which rules, incentives or licences apply?" } },
];

/** The facts that answer a question, the ones about what is special to this topic ("India") first. */
function answers(ctx: Context, topic: SlideTopic) {
  const focus = focusWords(ctx.documents, ctx.keywords);
  const special = (text: string) => focus.filter((stem) => text.toLowerCase().includes(stem)).length;
  return topicPoints(ctx.documents, topic, ctx.keywords, 8, [], 24, 0.7).filter((item) => topic.words.test(item.text)).sort((a, b) => special(b.text) - special(a.text)).slice(0, 4);
}

type Beat = {
  key: string;
  group: string;
  title: (ctx: Context) => string;
  purpose: string;
  layout: LayoutId;
  available?: (ctx: Context) => boolean;
  build: (ctx: Context) => SlideContent;
};

/** Agenda footnote: what the deck is built to achieve, per tone. */
const TONE_GOAL: Record<string, string> = {
  professional: "built to align the room",
  executive: "built to reach a decision",
  academic: "built to defend the argument",
  technical: "built to agree the design",
  persuasive: "built to win commitment",
  educational: "built to build understanding",
};

const TONE_VERB: Record<string, string> = {
  professional: "align",
  executive: "decide",
  academic: "defend",
  technical: "engineer",
  persuasive: "commit",
  educational: "understand",
};

function normalizeTopic(raw: string): string {
  let topic = raw.trim().replace(/\s+/g, " ");
  topic = topic.replace(/^(please\s+)?(create|build|make|generate|prepare|draft)\s+(me\s+)?(a|an)?\s*/i, "");
  topic = topic.replace(/^\d+\s*[-–]?\s*(slides?|pages?)?\s*(briefing|presentation|deck|overview|talk)?\s*(on|about|for|of|covering)\s+/i, "");
  topic = topic.replace(/^\d+\s*[-–]?\s*(slides?|pages?)\s+/i, "");
  topic = topic.replace(/^\d+\s*[- ]?\s*slide\s+(presentation|deck)\s+(on|about|for)\s*/i, "");
  topic = topic.replace(/\b(presentation|deck|slide deck)\b\s*(on|about|for|covering)?\s*/gi, "");
  topic = topic.replace(/^\s*on\s+/i, "").trim();
  // Shared request clean-up (also removes "Pitch for an …"), so the cover title and the subject phrase always agree.
  const cleaned = stripRequest(topic.length > 2 ? topic : raw.trim());
  return cleaned.length > 2 ? cleaned : raw.trim();
}

function conciseSubject(topic: string): string {
  let value = normalizeTopic(topic);
  // Framing words describe the talk, not the subject: "Introduction to photosynthesis" is about photosynthesis.
  const framed = value
    .replace(/^(an?\s+)?(introduction|intro|basics|fundamentals|overview|primer|guide|crash course)\s+(to|of|on)\s+/i, "")
    .replace(/^(understanding|explaining|exploring|learning about)\s+/i, "")
    .replace(/^(the\s+)?(history|story|science|basics)\s+of\s+/i, "")
    .replace(/\s+(overview|basics|introduction|explained|101|primer|fundamentals)$/i, "")
    .trim();
  if (framed.split(/\s+/).length >= 1 && framed.length > 2) value = framed;
  // The angle is not the subject either: "How vaccines work" and "Types of vaccines" are about vaccines.
  value = subjectFocus(value).core;
  const tailPatterns = [
    /\s+(for|across|to)\s+(the\s+)?(next|coming|last|past)\s+\d+\s+(months?|years?|quarters?|weeks?).*$/i,
    /\s+(for|to|with)\s+the\s+(board|board of directors|leadership|executive team|audience|team)\b.*$/i,
    // Audience tails: "… for high school", "… for class 8 students", "… for beginners".
    /\s+(for|to)\s+(the\s+)?(high school|middle school|primary school|secondary school|college|university|beginners|students|kids|children|teachers|learners|(class|grade|std\.?|standard)\s*\d+)\b.*$/i,
    // Professional audiences: "… for hospital administrators", "… for non-technical managers".
    /\s+(for|to)\s+(the\s+)?([\p{L}-]+\s+){0,2}(administrators|managers|leaders|executives|clinicians|nurses|doctors|engineers|developers|parents|professionals|practitioners|employees|staff|newcomers|new hires|stakeholders|decision[- ]makers)\b.*$/iu,
    /\s+in\s+(19|20)\d{2}\b.*$/i,
    /\s+(covering|including|based on)\b.*$/i,
  ];
  for (const pattern of tailPatterns) value = value.replace(pattern, "");
  // "Product launch plan for a new mobile banking app" is about the app; "Engineering design review of a microservice
  // platform" is about the platform. Every slide title then reads "…for the mobile banking app", not the whole request.
  const deliverable = value.match(
    /^((?:[\p{L}-]+\s+){0,3}(?:plan|review|proposal|roadmap|audit|assessment|pitch|update|evaluation|business case|post-?mortem|retrospective|walkthrough|deep dive))\s+(?:of|for|on)\s+(an?\s+|the\s+)?(.+)$/iu,
  );
  if (deliverable) {
    const object = deliverable[3].replace(/^new\s+/i, "").trim();
    const people = /\b(team|teams|staff|students|board|investors|customers|users|employees|leadership|audience|class)$/i;
    // For a group of people ("… review for the regional sales team") the deliverable itself is the subject.
    if (people.test(object)) value = deliverable[1];
    else if (object.split(/\s+/).length <= 6 && object.length > 2) value = `${deliverable[2] ? "the " : ""}${object}`;
  }
  // "Climate adaptation strategy for coastal cities" → "climate adaptation" (the cover keeps the full request).
  const strategy = value.match(/^((?:[\p{L}-]+\s+){1,3}[\p{L}-]+)\s+(?:strategy|programme|program|initiative)\s+(?:for|in|at|across)\s+.+$/iu);
  if (strategy) value = strategy[1];
  // Cadence and format words are not the subject: "Annual cybersecurity awareness training" → "cybersecurity awareness".
  const unframed = value.replace(/^(annual|quarterly|monthly|weekly|yearly)\s+(?!(business\s+)?(review|report|update|results))/i, "").replace(/\s+(training|workshop|session|seminar|webinar|course|module)$/i, "").trim();
  if (unframed.split(/\s+/).length >= 2) value = unframed;
  // "Solar energy in India: growth, challenges and the road to 2030" is about solar energy in India; the part after the
  // colon is the angle. Cutting the whole line by length gave "solar energy in India: growth, challenges".
  const lead = value.match(/^([^:]{3,}):\s+\S/);
  if (lead && lead[1].trim().split(/\s+/).length >= 2) value = lead[1].trim();
  const words = value.trim().split(/\s+/);
  if (words.length > 7) {
    // Cut before a joining word rather than mid-phrase ("… for a new mobile" loses what the subject is).
    const join = words.slice(3, 8).findIndex((word) => /^(for|of|in|with|to|across|and)$/i.test(word));
    value = words.slice(0, join >= 0 ? 3 + join : 7).join(" ");
  }
  const genericTail = /\s+(strategy|plan|presentation|deck|overview|initiative|programme|program)$/i;
  const trimmed = value.replace(genericTail, "").trim();
  return trimmed.split(/\s+/).length >= 3 ? trimmed : value.trim();
}

function topicLabel(topic: string): string {
  const normalized = normalizeTopic(topic).replace(/[.?!]+$/, "");
  // Title Case that keeps acronyms ("AI in Modern Healthcare", not "Ai in Modern Healthcare").
  return naturalTitle(normalized);
}

function sourcesTouched(ctx: Context): string {
  const locators = unique(
    ctx.evidence.facts.map((fact) => fact.locator).filter(Boolean),
    (locator) => locator,
  );
  return locators.slice(0, 2).join("; ");
}

/** Deterministic narrative beats. Each slide has one job and one layout. */
const BEATS: Beat[] = [
  ...QUESTIONS.map(({ key, title, topic }): Beat => ({
    key,
    group: "Market",
    title: () => title,
    purpose: `Answer from the sources: ${topic.question}`,
    layout: "bullets",
    available: (ctx) => answers(ctx, topic).length >= 3,
    build: (ctx) => {
      const facts = answers(ctx, topic);
      return { title, eyebrow: title, bullets: facts.map((fact) => fact.text), footnote: creditFor(facts) };
    },
  })),
  {
    key: "agenda",
    group: "Opening",
    title: (ctx) => ctx.labels.agendaTitle,
    purpose: "Give the audience a map of the argument before the detail",
    layout: "agenda",
    build: (ctx) => ({
      title: ctx.labels.agendaTitle,
      eyebrow: ctx.labels.agendaEyebrow,
      columns: ctx.narrativeGroups.map((group) => ({
        title: group.label,
        points: group.titles.slice(0, 3),
      })),
    }),
  },
  {
    key: "context",
    group: "Context",
    title: (ctx) => `Why ${ctx.topicPhrase} ${agree(ctx.plural, "is", "are")} on the agenda now`,
    purpose: "Establish urgency and the cost of standing still",
    layout: "bullets",
    build: (ctx) => ({
      title: `Why ${ctx.topicPhrase} ${agree(ctx.plural, "is", "are")} on the agenda now`,
      eyebrow: "Context",
      // No "Now is the time to … on {topic}" line: a template sentence with the topic pasted in reads as machine output.
      bullets: ctx.profile.contextPoints.map((point) => point.replace("{topic}", ctx.topicPhrase)),
      // No provenance on the slide (and web research is not an "uploaded" source); the Sources slide credits it.
    }),
  },
  // ── Research slides: built from the researched article's (or uploaded file's) own material — its definition, dated
  // history, sections, described steps, benefits and risks. Each is available only when the sources hold that
  // material, and each comes before the built-in template slides, which remain the fallback.
  {
    key: "definition",
    group: "Context",
    title: (ctx) => {
      const subject = researchSubject(ctx);
      return `What ${subject.phrase} ${agree(subject.plural, "is", "are")}`;
    },
    purpose: "Define the subject in one sentence taken from the sources",
    layout: "statement",
    // Only a definition of the deck's own subject: an uploaded report that defines some other term ("a microservice
    // architecture is…" in a revenue review) does not get a definition slide.
    available: (ctx) => {
      if (!ctx.knowledge.definition) return false;
      const words = researchSubject(ctx).phrase.toLowerCase().split(/[^\p{L}\d]+/u).filter((word) => word.length > 2);
      return words.some((word) => ctx.keywords.some((keyword) => keyword.length > 2 && (word.startsWith(keyword) || keyword.startsWith(word))));
    },
    build: (ctx) => {
      const subject = researchSubject(ctx);
      // A fact that answers a decision question belongs on that slide, not under the definition.
      const points = ctx.knowledge.keyPoints.filter((point) => !QUESTIONS.some(({ topic }) => topic.words.test(point.text))).slice(0, 3);
      return {
        title: `What ${subject.phrase} ${agree(subject.plural, "is", "are")}`,
        eyebrow: "Definition",
        body: ctx.knowledge.definition!.text,
        bullets: points.map((point) => shortPoint(point.text, 14)),
        footnote: creditFor([ctx.knowledge.definition!, ...points]),
      };
    },
  },
  {
    key: "history",
    group: "Context",
    title: (ctx) => `How ${researchSubject(ctx).phrase} developed`,
    purpose: "Show the real milestones, in date order, from the sources",
    layout: "timeline",
    available: (ctx) => ctx.knowledge.milestones.length >= 3,
    build: (ctx) => {
      // First and last kept, the rest spread between: the earliest five ended a history in the 1960s.
      const all = [...ctx.knowledge.milestones].sort((a, b) => a.year - b.year);
      const milestones = all.length <= 5 ? all : [0, 1, 2, 3, 4].map((i) => all[Math.round((i * (all.length - 1)) / 4)]);
      return {
        title: `How ${researchSubject(ctx).phrase} developed`,
        eyebrow: "History",
        timeline: milestones.map((milestone) => ({
          period: milestone.period,
          title: exampleHeadline(milestone.text.replace(/^(in|by|from|since|during)\s+[^,]{0,24}\d{4}s?,?\s*/i, ""), milestone.period),
          detail: milestone.text,
        })),
        footnote: creditFor(milestones),
      };
    },
  },
  {
    key: "parts",
    group: "Design",
    title: (ctx) => `Key areas of ${researchSubject(ctx).phrase}`,
    purpose: "Name the main areas of the subject, one per section of the sources",
    layout: "cards",
    available: (ctx) => goodConcepts(ctx).length >= 3,
    build: (ctx) => {
      const concepts = goodConcepts(ctx).slice(0, 4);
      return {
        title: `Key areas of ${researchSubject(ctx).phrase}`,
        eyebrow: "Overview",
        cards: concepts.map((concept, index) => ({ icon: String(index + 1).padStart(2, "0"), title: capFirst(concept.title), body: shortPoint(concept.text, 20) })),
        footnote: creditFor(concepts),
      };
    },
  },
  {
    key: "how-it-works",
    group: "Design",
    title: (ctx) => {
      const subject = researchSubject(ctx);
      return `How ${subject.phrase} ${agree(subject.plural, "works", "work")}`;
    },
    purpose: "Walk through the steps exactly as the sources describe them",
    layout: "process",
    // Only a real described process (a section of the source that walks through stages), never loose sentences that
    // happen to contain "then" or "third".
    available: (ctx) => Boolean(ctx.knowledge.processSection) && ctx.knowledge.steps.filter((step) => slideWorthy(step, 18)).length >= 3,
    build: (ctx) => {
      const subject = researchSubject(ctx);
      const steps = ctx.knowledge.steps.filter((step) => slideWorthy(step, 18)).slice(0, 5);
      return {
        title: `How ${subject.phrase} ${agree(subject.plural, "works", "work")}`,
        eyebrow: "Step by step",
        steps: steps.map((step, index) => ({ title: exampleHeadline(step.text, `Step ${index + 1}`), detail: shortPoint(step.text, 18) })),
        footnote: creditFor(steps),
      };
    },
  },
  {
    key: "pros-cons",
    group: "Evidence",
    title: (ctx) => `Benefits and challenges of ${researchSubject(ctx).phrase}`,
    purpose: "Weigh the benefits against the challenges the sources report",
    layout: "two-column",
    available: (ctx) => prosAndCons(ctx).benefits.length >= 2 && prosAndCons(ctx).challenges.length >= 2,
    build: (ctx) => {
      const { benefits, challenges } = prosAndCons(ctx);
      return {
        title: `Benefits and challenges of ${researchSubject(ctx).phrase}`,
        eyebrow: "Pros and cons",
        columns: [
          { title: "Benefits", points: benefits.map((item) => shortPoint(item.text)) },
          { title: "Challenges", points: challenges.map((item) => shortPoint(item.text)) },
        ],
        footnote: creditFor([...benefits, ...challenges]),
      };
    },
  },
  {
    key: "levers",
    group: "Design",
    title: (ctx) => `Three levers to get ${ctx.topicPhrase} right`,
    purpose: "Group the response into parallel, memorable workstreams",
    layout: "cards",
    build: (ctx) => ({
      title: `Three levers to get ${ctx.topicPhrase} right`,
      eyebrow: "The model",
      cards: ctx.profile.levers.map((lever, index) => ({
        icon: ["01", "02", "03"][index] ?? String(index + 1),
        title: lever.title,
        body: lever.body.replace("{topic}", ctx.topicPhrase),
        metric: lever.signal,
      })),
      footnote: "Each lever needs an owner, a first milestone and a measurable signal",
    }),
  },
  {
    key: "problem-solution",
    group: "Context",
    title: () => "The status quo is not neutral",
    purpose: "Quantify the problem qualitatively and frame the counter-move",
    layout: "problem-solution",
    available: (ctx) => !ctx.evidence.series.length,
    build: (ctx) => ({
      title: "The status quo is not neutral",
      eyebrow: "Problem → response",
      columns: [
        {
          title: "What the current approach costs",
          body: `${capFirst(ctx.topicPhrase)} ${agree(ctx.plural, "is", "are")} typically handled with heroic effort rather than designed capability.`,
          points: ctx.profile.problems.map((problem) => problem.replace("{topic}", ctx.topicPhrase)),
        },
        {
          title: "What changes with a designed approach",
          body: "Treat it as a system with owners, guardrails and feedback loops.",
          points: ctx.profile.responses,
        },
      ],
    }),
  },
  {
    key: "process",
    group: "Design",
    title: (ctx) => `How ${ctx.topicPhrase} ${agree(ctx.plural, "works", "work")} end to end`,
    purpose: "Make the operating flow explicit with clear hand-offs",
    layout: "process",
    build: (ctx) => ({
      title: `How ${ctx.topicPhrase} ${agree(ctx.plural, "works", "work")} end to end`,
      eyebrow: "Operating flow",
      steps: ctx.profile.process.map((step) => ({
        title: step[0],
        detail: step[1].replace("{topic}", ctx.topicPhrase),
      })),
    }),
  },
  {
    key: "architecture",
    group: "Design",
    title: (ctx) => `Reference architecture for ${ctx.topicPhrase}`,
    purpose: "Show the layered system and the interfaces between layers",
    layout: "architecture",
    available: (ctx) => ctx.profile.tiers.length > 0,
    build: (ctx) => ({
      title: `Reference architecture for ${ctx.topicPhrase}`,
      eyebrow: "Architecture",
      tiers: ctx.profile.tiers.map((tier) => ({ label: tier.label, nodes: tier.nodes })),
      footnote: "Layers are logical; deployment can consolidate them onto shared platforms",
    }),
  },
  {
    key: "data",
    group: "Evidence",
    title: (ctx) => `${ctx.evidence.series[0]?.name ?? "Evidence"} — measured values`,
    purpose: "Quantify the argument using only the supplied source data",
    layout: "chart",
    available: (ctx) => ctx.evidence.series.length > 0,
    build: (ctx) => {
      const series = ctx.evidence.series[0];
      return {
        title: truncate(series.name, 70),
        eyebrow: "Evidence · measured",
        chart: {
          type: series.values.length > 6 ? "line" : "bar",
          unit: "",
          origin: "source",
          data: series.labels.map((label, index) => ({ label, value: series.values[index] })),
          caption: `Source: ${series.locator}`,
        },
      };
    },
  },
  {
    key: "data-2",
    group: "Evidence",
    title: (ctx) => `${ctx.evidence.series[1]?.name ?? "Second series"} — supporting view`,
    purpose: "Provide a second measured cut when sources support it",
    layout: "chart",
    available: (ctx) => ctx.evidence.series.length > 1,
    build: (ctx) => {
      const series = ctx.evidence.series[1];
      return {
        title: truncate(series.name, 70),
        eyebrow: "Evidence · measured",
        chart: {
          type: series.values.length > 6 ? "line" : "bar",
          unit: "",
          origin: "source",
          data: series.labels.map((label, index) => ({ label, value: series.values[index] })),
          caption: `Source: ${series.locator}`,
        },
      };
    },
  },
  {
    key: "findings",
    group: "Evidence",
    title: () => "What the evidence shows",
    purpose: "Surface source-grounded findings with traceable locators",
    layout: "research-findings",
    available: (ctx) => findingFacts(ctx).length >= 3,
    build: (ctx) => findingsContent(ctx, 0),
  },
  {
    key: "examples",
    group: "Evidence",
    title: () => "Real-world examples",
    purpose: "Ground the argument in examples taken from the sources",
    layout: "cards",
    available: (ctx) => ctx.includeExamples && realExamples(ctx).length >= 2,
    build: (ctx) => {
      const examples = realExamples(ctx).slice(0, 3);
      return {
        title: "Real-world examples",
        eyebrow: "In practice",
        cards: examples.map((example, index) => ({ icon: String(index + 1).padStart(2, "0"), title: exampleHeadline(example.text, `Example ${index + 1}`), body: shortPoint(example.text, 26) })),
        footnote: creditFor(examples),
      };
    },
  },
  {
    key: "kpi",
    group: "Evidence",
    title: () => "The measurement framework",
    purpose: "Define the metrics that will prove progress, without inventing values",
    layout: "kpi",
    build: (ctx) => ({
      title: "The measurement framework",
      eyebrow: "Scorecard",
      metrics: ctx.profile.metrics.map((metric) => ({
        label: metric.label,
        value: metric.value,
        delta: metric.note,
        origin: "illustrative" as const,
        note: "Framework level — assess locally",
      })),
    }),
  },
  {
    key: "risks",
    group: "Evidence",
    title: () => "Risks, controls and owners",
    purpose: "Demonstrate that failure modes are already designed against",
    layout: "table",
    build: (ctx) => ({
      title: "Risks, controls and owners",
      eyebrow: "Assurance",
      table: {
        headers: ["Risk", "Exposure", "Control / owner"],
        rows: ctx.profile.risks,
      },
    }),
  },
  {
    key: "roadmap",
    group: "Path",
    title: () => "A four-phase path to value",
    purpose: "Sequence the work so early phases de-risk later value",
    layout: "timeline",
    build: (ctx) => ({
      title: "A four-phase path to value",
      eyebrow: "Roadmap",
      subtitle: "Each phase ends with a decision gate — no phase runs on momentum alone.",
      timeline: ctx.profile.phases.map((phase) => ({
        period: phase.period,
        title: phase.title,
        detail: phase.detail.replace("{topic}", ctx.topicPhrase),
      })),
      footnote: "Timings are planning assumptions, not commitments",
    }),
  },
  {
    key: "tradeoffs",
    group: "Path",
    title: () => "The trade-offs we are choosing",
    purpose: "Make the decisions explicit so disagreement is productive",
    layout: "two-column",
    build: (ctx) => ({
      title: "The trade-offs we are choosing",
      eyebrow: "Decisions",
      columns: [
        { title: "We optimise for", points: ctx.profile.optimise },
        { title: "We accept as a cost", points: ctx.profile.accept },
      ],
      footnote: "If the room rejects a trade-off, the roadmap changes — decide here, not later",
    }),
  },
  {
    key: "operating-model",
    group: "Design",
    title: () => "Who owns what",
    purpose: "Assign accountability across the operating model",
    layout: "org-chart",
    build: (ctx) => ({
      title: "Who owns what",
      eyebrow: "Operating model",
      hierarchy: ctx.profile.hierarchy.map((level) => ({ level: level.level, nodes: level.nodes })),
      footnote: "One accountable owner per outcome; contributors are explicit, not implied",
    }),
  },
  {
    key: "case",
    group: "Evidence",
    title: (ctx) => `What good looks like in practice`,
    purpose: "Make the abstract plan concrete with a realistic worked scenario",
    layout: "case-study",
    build: (ctx) => ({
      title: "What good looks like in practice",
      eyebrow: "Worked scenario",
      subtitle: "An example of how it works from start to finish",
      bullets: ctx.profile.casePattern,
      metrics: ctx.profile.metrics.slice(0, 2).map((metric) => ({
        label: metric.label,
        value: "Baseline → target",
        note: "Define locally",
        origin: "illustrative" as const,
      })),
    }),
  },
  {
    key: "insight",
    group: "Path",
    title: () => "The one idea to hold onto",
    purpose: "Anchor the argument in a memorable synthesis",
    layout: "quote",
    build: (ctx) => ({
      title: "The one idea to hold onto",
      eyebrow: "Key insight",
      quote: {
        // No attribution line: "synthesis from the planning brief" is provenance, not slide copy.
        text: `${capFirst(ctx.topicPhrase)} ${agree(ctx.plural, "is", "are")} not a tooling decision. It is a decision about who owns outcomes, what evidence settles arguments, and how fast the organisation is allowed to learn.`,
      },
    }),
  },
  {
    key: "before-after",
    group: "Path",
    title: () => "Before and after",
    purpose: "Show the transformation in observable terms",
    layout: "before-after",
    build: (ctx) => ({
      title: "Before and after",
      eyebrow: "Transformation",
      comparison: {
        beforeLabel: "Today",
        afterLabel: "After two quarters",
        before: ctx.profile.beforeState,
        after: ctx.profile.afterState,
      },
      footnote: "Observable behaviours, not aspirational adjectives",
    }),
  },
  {
    key: "code",
    group: "Evidence",
    title: () => "Implementation detail that matters",
    purpose: "Show the concrete mechanism for technical audiences",
    layout: "code",
    available: (ctx) => Boolean(ctx.evidence.code),
    build: (ctx) => ({
      title: "Implementation detail that matters",
      eyebrow: "Technical extract",
      code: {
        language: ctx.evidence.code?.language ?? "text",
        content: ctx.evidence.code?.content ?? "",
        caption: `Verbatim extract from ${ctx.evidence.documents[0] ?? "source"}`,
      },
      bullets: ["Read the excerpt as evidence, not as a proposal", "Any change must keep the contract intact"],
    }),
  },
  {
    key: "conflicts",
    group: "Evidence",
    title: () => "Where the sources disagree",
    purpose: "Surface contradictions instead of silently choosing a side",
    layout: "table",
    available: (ctx) => ctx.evidence.conflicts.length > 0,
    build: (ctx) => ({
      title: "Where the sources disagree",
      eyebrow: "Source integrity",
      table: {
        headers: ["Subject", "Values found", "Locations"],
        rows: ctx.evidence.conflicts.map((conflict) => [conflict.subject, conflict.values.join(" / "), conflict.locators.join(" · ")]),
      },
    }),
  },
  {
    key: "quote-source",
    group: "Evidence",
    title: () => "In the source's own words",
    purpose: "Use a verbatim quotation with an explicit locator",
    layout: "quote",
    // The user's own documents only: a line lifted from researched encyclopedia text ("A moped would require one, a
    // rickshaw two and a car four.") is not anyone's testimony and means nothing on its own (2026-12-13).
    available: (ctx) => Boolean(findQuotes(ctx.documents.filter((document) => document.meta?.sourceType !== "web"))),
    build: (ctx) => {
      const quote = findQuotes(ctx.documents.filter((document) => document.meta?.sourceType !== "web"));
      return {
        title: "In the source's own words",
        eyebrow: "Verbatim extract",
        quote: { text: quote?.text ?? "", attribution: quote?.locator ?? "Uploaded source" },
      };
    },
  },
];

/** Technical audiences: mechanism before management — architecture, flow and implementation come early. */
const TECH_ORDER = [
  "context",
  "architecture",
  "process",
  "code",
  "data",
  "findings",
  "examples",
  "tradeoffs",
  "risks",
  "kpi",
  "levers",
  "roadmap",
  "data-2",
  "operating-model",
  "problem-solution",
  "before-after",
  "case",
  "insight",
  "quote-source",
  "conflicts",
];

const BASE_ORDER = [
  "context",
  "levers",
  "data",
  "findings",
  "examples",
  "problem-solution",
  "process",
  "architecture",
  "risks",
  "kpi",
  "data-2",
  "roadmap",
  "tradeoffs",
  "operating-model",
  "case",
  "insight",
  "before-after",
  "quote-source",
  "conflicts",
  "code",
];

export function buildBlueprint(input: {
  topic: string;
  audience: string;
  purpose: string;
  tone: string;
  slideTarget: number;
  documents: SourceDocument[];
  /** Requested language name or code (e.g. "Hindi"). Optional; English when absent. */
  language?: string;
  /** When true, confidently non-English sources can select the language. */
  autoLanguage?: boolean;
  /** Student, teacher, business, investor, technical — or "auto" (detected from the audience text). */
  audienceStyle?: AudienceStyle | "auto" | null;
  /** Choose the slide count from the audience, depth and available material instead of slideTarget. */
  autoSlideCount?: boolean;
  depth?: "basic" | "intermediate" | "expert";
  includeExamples?: boolean;
  /** Rebuild the uploaded file itself (its own slides or headings, in order) instead of writing a new storyline. */
  rebuild?: boolean;
}): DeckBlueprint {
  const understanding = understandTopic({ topic: input.topic, audience: input.audience, purpose: input.purpose, tone: input.tone, style: input.audienceStyle ?? "auto" });
  const profile = PROFILES[understanding.domain] ?? detectDomain(input.topic);
  const evidence = extractEvidence({ topic: input.topic, documents: input.documents });
  // Mid-sentence subject with acronyms and proper nouns intact ("AI in modern healthcare"), not lower-cased wholesale.
  const article = input.documents.find((document) => document.meta?.provider === "wikipedia")?.meta as { title?: string; headings?: string[] } | undefined;
  const topicPhrase = recaseFromTitle(respellFromTitle(naturalPhrase(conciseSubject(input.topic)), article?.title), article?.title);
  // The researched article can tell an event from a thing ("Background", "Aftermath", "Legacy" sections).
  if (!understanding.event && isEventSubject(conciseSubject(input.topic), article?.headings ?? [])) understanding.event = true;
  const deckTitle = respellFromTitle(topicLabel(input.topic), article?.title);
  const keywords = topicKeywords(input.topic);
  const knowledge = buildKnowledge(input.documents, keywords);
  // A comparison researched both sides: each side is summarised from its own article, for the side-by-side slide.
  const sideDocs = input.documents.filter((document) => document.meta?.provider === "wikipedia").slice(0, 2);
  if (understanding.focus === "compare" && sideDocs.length === 2) {
    knowledge.sides = sideDocs.map((document) => {
      const name = String(document.meta?.title ?? document.filename);
      const own = buildKnowledge([document], topicKeywords(name));
      const points = unique([own.definition, ...own.keyPoints].filter((item) => item && item.text.split(/\s+/).length <= 26).map((item) => item!.text), (text) => text.toLowerCase()).slice(0, 3);
      return { name, points, locator: own.definition?.locator ?? document.chunks[0]?.locator ?? "", source: document.filename };
    });
  }
  const warnings: string[] = [];

  let slideCountReason: string | null = null;
  let requested = input.slideTarget;
  if (input.autoSlideCount) {
    const recommendation = recommendSlideCount({
      style: understanding.style,
      kind: understanding.kind,
      depth: input.depth,
      richness: knowledge.richness,
      documents: input.documents.length,
      numericSeries: evidence.series.length,
    });
    requested = recommendation.count;
    slideCountReason = recommendation.reason;
  }
  const target = Math.max(3, Math.min(24, requested));
  if (!input.documents.length) {
    warnings.push("No source documents were supplied — statistics, quotations and citations were withheld rather than invented.");
  }
  if (evidence.conflicts.length) {
    warnings.push(`${evidence.conflicts.length} conflicting value(s) detected across sources; they are flagged on a dedicated slide.`);
  }

  const deckLanguage = resolveDeckLanguage({
    requested: input.language,
    auto: input.autoLanguage,
    sources: input.documents.flatMap((document) => document.chunks.slice(0, 3).map((chunk) => chunk.text)),
  });
  if (deckLanguage.note) warnings.push(deckLanguage.note);
  for (const entry of evidence.crossLingual ?? []) {
    warnings.push(`“${entry.document}” appears to be in a different language (${entry.documentLanguage}) than the topic (${entry.topicLanguage}), so topic-word relevance filtering was skipped for it; review the extracts it contributed.`);
  }

  // An academic paper is presented by topic (background, contributions, approach … future work), each slide's sentences
  // retrieved from anywhere in the paper, not rebuilt section by section (Li et al., AAAI 2021: see paper.ts).
  const paper = paperDeck({ documents: input.documents, topic: input.topic, target, auto: input.autoSlideCount, labels: deckLanguage.info.labels ?? ENGLISH_LABELS });
  if (paper) {
    if (paper.dropped.length) warnings.push(`To fit ${target} slides, the least common paper topics were left out: ${paper.dropped.join(", ")}.`);
    return finishDeck({
      slides: paper.slides,
      title: paper.title,
      domain: "Research paper",
      understanding,
      arc: "paper",
      knowledge,
      documents: input.documents,
      warnings: warnings.filter((warning) => !warning.startsWith("No source documents")),
      constraints: [`Talk on ${paper.filename}`, `Topics: ${paper.topics.join(" → ")}`, "Sentences selected from the paper by topic, never written"],
      slideCountReason: `one slide per paper topic the paper covers (${paper.topics.length} of 9)`,
      languageCode: deckLanguage.code,
      faithful: true,
    });
  }

  if (input.rebuild && input.documents.length) {
    const rebuilt = rebuildFromSources({ documents: input.documents, topic: input.topic, audience: input.audience });
    if (rebuilt.slides.length > 1) {
      if (rebuilt.sectionsDropped) {
        warnings.push(`Your file has ${rebuilt.sectionsFound} sections; the last ${rebuilt.sectionsDropped} did not fit in 24 slides and were left out.`);
      }
      return finishDeck({
        slides: rebuilt.slides,
        title: rebuilt.title,
        domain: understanding.domainLabel,
        understanding,
        arc: "rebuild",
        knowledge,
        documents: input.documents,
        warnings: warnings.filter((warning) => !warning.startsWith("No source documents")),
        constraints: [`Rebuilt from ${input.documents.map((document) => document.filename).join(", ")}`, "Your own headings and points, in your order", "Nothing added that the file does not say"],
        slideCountReason: `one slide per slide or section of your file (${rebuilt.sectionsFound} found)`,
        languageCode: deckLanguage.code,
        faithful: true,
      });
    }
    warnings.push("No slides or headings were found in your file, so its content was arranged into a new storyline instead.");
  }

  const ctx = {
    topic: input.topic,
    topicPhrase,
    deckTitle,
    audience: input.audience,
    purpose: input.purpose,
    tone: input.tone,
    profile,
    keywords,
    evidence,
    documents: input.documents,
    slideTarget: target,
    narrativeGroups: [] as { label: string; titles: string[] }[],
    labels: deckLanguage.info.labels ?? ENGLISH_LABELS,
    languageCode: deckLanguage.code,
    knowledge,
    includeExamples: input.includeExamples ?? true,
    plural: isPluralPhrase(topicPhrase),
  };

  // Storyline choice. A subject to explain is always explained: without material the explainer is short and honest
  // (guiding questions), which is better than a business-decision template about "the Internet" or "climate change".
  const learner = understanding.style === "student" || understanding.style === "teacher";
  const useArc = understanding.kind === "pitch" || learner || understanding.kind === "explainer";
  if (useArc) {
    const arc = buildArc({
      u: { ...understanding, phrase: topicPhrase, title: deckTitle, plural: ctx.plural },
      k: knowledge,
      evidence,
      audience: input.audience,
      purpose: input.purpose,
      target,
      labels: ctx.labels,
      includeExamples: ctx.includeExamples,
      dateLocale: deckLanguage.info.dateLocale,
    });
    if (arc.slides.length < target) {
      warnings.push(`${arc.slides.length} slides were produced instead of ${target}: there was not enough distinct material for more without padding. Attach sources or enable research for a longer deck.`);
    }
    if (!knowledge.richness) {
      warnings.push("No source material was available, so the deck is short and asks the guiding questions instead of inventing facts. Add a document, or try again when research is reachable, for a full deck.");
    }
    return finishDeck({
      slides: arc.slides,
      title: deckTitle,
      domain: understanding.domainLabel,
      understanding,
      arc: arc.arc,
      knowledge,
      documents: input.documents,
      warnings,
      constraints: [
        `Audience: ${input.audience} (${understanding.style})`,
        `Purpose: ${input.purpose}`,
        `Storyline: ${arc.groups.join(" → ")}`,
        `Target length: ${target} slides`,
        evidence.hasResearch ? "Every point is summarised from the listed sources" : "No fabricated statistics, quotations or citations",
      ],
      slideCountReason,
      languageCode: deckLanguage.code,
    });
  }

  const included: Beat[] = [];
  const baseCount = 4 + (evidence.hasResearch ? 1 : 0); // title + agenda + conclusion + qa (+ references)
  const budget = Math.max(0, target - baseCount);
  // Research slides lead (the real subject matter); the built-in template slides fill the remaining budget, and a
  // template slide steps aside when a research slide already does its job with real content.
  const researchOrder = understanding.kind === "technical" ? ["definition", "how-it-works", "parts", "history", "pros-cons"] : ["definition", "parts", "history", "how-it-works", "pros-cons"];
  const order = [...researchOrder, ...(input.documents.some((document) => document.meta?.sourceType === "web") ? QUESTIONS.map((question) => question.key) : []), ...(understanding.kind === "technical" ? TECH_ORDER : BASE_ORDER)];
  const REPLACES: Record<string, string[]> = { "how-it-works": ["process"], history: ["findings"], "pros-cons": ["tradeoffs"] };
  const replaced = new Set<string>();
  // The most generic template slides ("Three levers…", "The status quo is not neutral") give way once the sources
  // supply three real slides; a layered "reference architecture" is drawn only for technology subjects.
  // So does every other slide written from the domain profile rather than the sources: "Why … is on the agenda now"
  // ("Users adopt {topic} in fragments…"), a "Discover → Define → Prototype" flow, generic risks, KPIs and phases are the
  // same lines for any topic in the domain, read as claims about this one. A shorter deck of real material is better.
  const GENERIC = ["levers", "problem-solution", "context", "process", "architecture", "kpi", "risks", "roadmap", "tradeoffs", "operating-model", "case", "insight", "before-after"];
  const real = [...researchOrder, ...QUESTIONS.map((question) => question.key)];
  const researched = () => included.filter((beat) => real.includes(beat.key)).length;
  for (const key of order) {
    if (included.length >= budget) break;
    if (replaced.has(key)) continue;
    if (GENERIC.includes(key) && researched() >= 3) continue;
    if (key === "architecture" && understanding.kind !== "technical" && profile.key !== "technology") continue;
    const beat = BEATS.find((candidate) => candidate.key === key);
    if (!beat) continue;
    if (beat.available && !beat.available(ctx)) continue;
    included.push(beat);
    for (const other of REPLACES[key] ?? []) replaced.add(other);
  }
  // Place the research slides in the story (they were chosen first, not shown first): definition and history open,
  // then "why now", then the areas and how it works, and the benefits/challenges before risks and measures.
  // Decks without research keep the template order unchanged.
  const research = included.filter((beat) => researchOrder.includes(beat.key));
  if (research.length) {
    const template = included.filter((beat) => !researchOrder.includes(beat.key));
    const take = (keys: string[]) => research.filter((beat) => keys.includes(beat.key));
    const opening = template[0]?.key === "context" ? [template.shift()!] : [];
    const lateAt = template.findIndex((beat) => ["risks", "kpi", "roadmap", "tradeoffs"].includes(beat.key));
    const before = lateAt < 0 ? template : template.slice(0, lateAt);
    const after = lateAt < 0 ? [] : template.slice(lateAt);
    included.splice(0, included.length, ...take(["definition", "history"]), ...opening, ...take(["parts", "how-it-works"]), ...before, ...take(["pros-cons"]), ...after);
  }

  // Extra grounded evidence slides if budget remains and there are more facts.
  if (included.length < budget && evidence.facts.length > 6) {
    const extra = BEATS.find((beat) => beat.key === "findings");
    // Only with three more facts that read as facts: the raw count includes menus and link lists, and the copy built the
    // first slide's four facts again (2026-12-18).
    const from = included.some((beat) => beat.key === "findings") ? 4 : 0;
    if (extra && findingFacts(ctx).length >= from + 3) included.push({ ...extra, key: "findings-2", title: () => "More from the evidence", build: (c) => findingsContent(c, from) });
  }

  // The agenda reads in slide order: up to three runs of consecutive slides, each named by its most common group.
  // Grouping by label alone listed slides 6 and 8 under one heading and 7 and 9 under the next (audit 2026-12-11).
  const parts = Math.min(3, included.length);
  const size = Math.ceil(included.length / Math.max(1, parts));
  ctx.narrativeGroups = Array.from({ length: parts }, (_, index) => included.slice(index * size, (index + 1) * size))
    .filter((part) => part.length)
    .map((part) => {
      const count = (group: string) => part.filter((beat) => beat.group === group).length;
      return { label: [...part.map((beat) => beat.group)].sort((a, b) => count(b) - count(a))[0], titles: part.map((beat) => beat.title(ctx)) };
    });

  const slides: SlideDraft[] = [];
  const theme = input.tone;

  slides.push({
    key: "title",
    layout: "title",
    title: deckTitle,
    eyebrow: profile.label,
    purpose: "Establish the topic, the audience and the promise of the deck",
    content: {
      title: deckTitle,
      eyebrow: profile.label,
      // Content only: never the form's own fields (audience, purpose), notes about how the deck was made or a stock
      // promise line ("Where we are, what we propose and what we need").
      footnote: new Date().toLocaleDateString(deckLanguage.info.dateLocale, { day: "numeric", month: "long", year: "numeric" }),
    },
    sources: evidence.references,
  });

  slides.push({
    key: "agenda",
    layout: "agenda",
    title: ctx.labels.agendaTitle,
    eyebrow: ctx.labels.agendaEyebrow,
    purpose: "Give the audience a map of the argument before the detail",
    content: {
      title: ctx.labels.agendaTitle,
      eyebrow: ctx.labels.agendaEyebrow,
      columns: ctx.narrativeGroups.map((group) => ({ title: group.label, points: group.titles.slice(0, 3) })),
    },
  });

  for (const beat of included) {
    const content = beat.build(ctx);
    slides.push({
      key: beat.key,
      layout: beat.layout,
      title: beat.title(ctx),
      eyebrow: content.eyebrow ?? beat.group,
      purpose: beat.purpose,
      content: { ...content, title: content.title || beat.title(ctx) },
      sources: beat.group === "Evidence" ? evidence.references : [],
    });
  }

  // The template's decision ("Approve “Narrow the promise”…") only follows from its levers. When the sources replaced
  // them, the close recaps what the deck showed instead of asking to approve a lever it never presented.
  const levered = included.some((beat) => beat.key === "levers");
  const recap = levered ? [] : recapLines(slides.slice(2));
  if (!levered && recap.length >= 2) {
    slides.push({
      key: "conclusion",
      layout: "conclusion",
      title: "Key takeaways",
      eyebrow: "Summary",
      purpose: "Sum up what the deck showed, one line per part",
      content: { title: "Key takeaways", eyebrow: "Summary", bullets: recap },
      sources: evidence.references,
    });
  } else slides.push({
    key: "conclusion",
    layout: "conclusion",
    title: "Decisions, owners and the next 30 days",
    eyebrow: "Recommendation",
    purpose: "Convert the argument into explicit decisions and immediate next actions",
    content: {
      title: "Decisions, owners and the next 30 days",
      eyebrow: "Recommendation",
      cards: [
        {
          icon: "1",
          title: "Decide",
          body: `Approve “${profile.levers[0].title}” as the first workstream and name one accountable owner.`,
        },
        {
          icon: "2",
          title: "Fund the evidence",
          body: "Baseline the measurement framework in phase one so phase two can be judged on data.",
        },
        {
          icon: "3",
          title: "Review at the gate",
          body: "Hold a 45-minute decision gate at the end of phase one; cancel or continue on evidence.",
        },
      ],
      bullets: [
        `Decision requested: mandate “${profile.levers[0].title}” with a named executive owner`,
        `Next step: 30-day evidence sprint covering ${ctx.profile.metrics[0].label.toLowerCase()} and ${ctx.profile.metrics[1].label.toLowerCase()}`,
        `Review: decide at the end of phase one whether to continue`,
      ],
    },
    sources: evidence.references,
  });

  if (evidence.hasResearch) {
    slides.push({
      key: "references",
      layout: "references",
      title: ctx.labels.sourcesTitle,
      eyebrow: ctx.labels.sourcesEyebrow,
      purpose: "Expose exactly which sources support the deck and where OCR limited extraction",
      // How the sources were used belongs to the speaker, not on the slide.
      content: {
        title: ctx.labels.sourcesTitle,
        eyebrow: ctx.labels.sourcesEyebrow,
        references: [
          ...evidence.references,
          // Page locators help find a passage in an uploaded file; web pages are already listed one by one above.
          ...(sourcesTouched(ctx) && evidence.references.some((reference) => reference.kind === "document")
            ? [{ label: "Locators cited in this deck", kind: "document" as const, locator: sourcesTouched(ctx) }]
            : []),
        ],
      },
      sources: evidence.references,
    });
  }

  slides.push({
    key: "qa",
    layout: "qa",
    title: ctx.labels.qaTitle,
    eyebrow: ctx.labels.qaEyebrow,
    purpose: "Open the discussion and capture objections",
    content: {
      title: ctx.labels.qaTitle,
      // English keeps the previous output exactly; the exporter already falls back to "Q&A".
      ...(ctx.languageCode === "en" ? {} : { eyebrow: ctx.labels.qaEyebrow }),
      // Questions only: an instruction to the room ("Name the decision owner…") is presenter text, not slide content.
      bullets: levered ? ["Which lever should start first?", "What evidence would change your mind?", "Who owns the first gate?"] : ["Which of these points matters most for us?", "What evidence would change your mind?", "What should we decide next?"],
      footnote: ctx.deckTitle,
    },
  });

  return finishDeck({
    slides,
    title: deckTitle,
    domain: profile.label,
    understanding,
    arc: understanding.kind === "technical" ? "technical" : "decision",
    knowledge,
    documents: input.documents,
    warnings,
    constraints: [
      `Audience: ${input.audience}`,
      `Purpose: ${input.purpose}`,
      `Tone: ${input.tone}`,
      `Target length: ${target} slides`,
      evidence.hasResearch ? "Evidence must be traceable to uploaded documents" : "No fabricated statistics, quotations or citations",
    ],
    slideCountReason,
    languageCode: deckLanguage.code,
  });
}

/**
 * Shared finishing pass for every storyline:
 *  1. content consistency — a point already made on an earlier slide is removed from later ones;
 *  2. story plan — each content slide's title says its point, and the close recaps those points (English only);
 *  3. professional language — acronym casing, articles, filler words (English only).
 * No speaker notes are written: the user does not want them in the deck or the exported file.
 */
function finishDeck(input: {
  slides: SlideDraft[];
  title: string;
  domain: string;
  understanding: TopicUnderstanding;
  arc: NonNullable<DeckBlueprint["arc"]>;
  knowledge: KnowledgeBase;
  documents: SourceDocument[];
  warnings: string[];
  constraints: string[];
  slideCountReason: string | null;
  languageCode: string;
  /** A rebuilt file keeps its own words: no repeat removal and no rewording. */
  faithful?: boolean;
}): DeckBlueprint {
  const english = input.languageCode === "en";
  const deduped = input.faithful ? { slides: input.slides, removed: [] as unknown[] } : dedupeDeck(input.slides);
  let slides = deduped.slides;
  // A slide left out as a repeat leaves the agenda too.
  const dropped = new Set(input.slides.filter((slide) => !slides.includes(slide) && !slides.some((kept) => kept.key === slide.key)).map((slide) => slide.title));
  if (dropped.size) {
    slides = slides.map((slide) =>
      slide.key === "agenda" && slide.content.columns
        ? { ...slide, content: { ...slide.content, columns: slide.content.columns.map((column) => ({ ...column, points: column.points?.filter((point) => !dropped.has(point)) })).filter((column) => column.points?.length !== 0) } }
        : slide,
    );
  }
  // A pitch keeps its template titles ("The problem", "The ask"): they are the founder's to fill in.
  if (english && !input.faithful && input.arc !== "pitch" && input.documents.length) slides = planStory({ slides, documents: input.documents, keywords: topicKeywords(input.title) });
  // Polish, then make sure every point starts with a capital ("{topic} now sits…" put a lower-case word first).
  if (english && !input.faithful) slides = slides.map((slide) => mapSlideText(slide, (value) => capFirst(polishText(value, "en"))));

  if (deduped.removed.length) {
    input.warnings.push(`${deduped.removed.length} repeated point(s) were removed from later slides (already made earlier in the deck).`);
  }

  return {
    title: input.title,
    domain: input.domain,
    narrative: slides.map((slide) => `${slide.layout}: ${slide.title}`),
    slides,
    constraints: input.constraints,
    warnings: input.warnings,
    understanding: input.understanding,
    arc: input.arc,
    slideCount: slides.length,
    slideCountReason: input.slideCountReason,
    knowledge: {
      richness: input.knowledge.richness,
      sources: input.knowledge.sources,
      examples: input.knowledge.examples.length,
      definitions: input.knowledge.definition ? 1 : 0,
      milestones: input.knowledge.milestones.length,
    },
    repeatsRemoved: deduped.removed.length,
  };
}
