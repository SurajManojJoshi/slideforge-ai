/**
 * Story plan (deterministic, no AI key): each content slide makes one point, its title says that point, and the points
 * under it support it. "Water in storage" becomes "The storehouses for the vast majority of all water on Earth are the
 * oceans", with the section name above it as the eyebrow.
 *
 * After ppt-master's deck rules (MIT, github.com/hugohe3/ppt-master): the title is the finding and the eyebrow is the
 * topic; a comparison or a claim the source does not make is never written. Every title here is a sentence of the
 * sources about the deck's subject, whole or cut where the cut changes nothing. A slide without one keeps its topic
 * title: a plain label is better than a stray sentence in the largest type on the slide.
 */
import type { ChartSpec, SlideDraft } from "@/lib/types";
import type { SourceDocument } from "@/lib/generate/evidence";
import { CUES, topicPoints, topicStem, VERB } from "@/lib/generate/summarize";
import { NOT_A_TAKEAWAY, recapLines } from "@/lib/generate/arcs";
import { normalizeForCompare, similarity, wordCount } from "@/lib/text";

/** Two lines at title size; the validator flags titles over 88 characters. */
const MAX_WORDS = 14;
const MAX_CHARS = 84;

/** Titles open with their subject (or a place: "In India, …"): not a side clause, a date, or "other" than the subject. */
const NOT_A_SUBJECT = /^(?:if|when|whenever|whether|while|although|though|because|since|unless|whereas|after|before|once|until|as|by|with|without|on|at|for|from|during|despite|unlike|given|to|upon|through|under|over|between|note|see|include|there|other|another|such|both|each|every|even|half|one|some|early)\b/i;
const NOT_AN_OPENING = /^In (?!\p{Lu}\p{Ll}+,)|^["“'‘]|^\d{1,3}\s+\p{Lu}/u;
/** Who said it: cutting that off would turn a report into a fact. */
const ATTRIBUTED = /\b(?:study|studies|survey\w*|report(?:ed|s)?|claim(?:ed|s)?|according to|found that|estimates?|says?|said|suggests?|argues?|researchers|article|paper)\b/i;
/** Words in the title itself that point outside it or talk to the reader. */
const NOT_A_CLAIM = /\b(?:not (?:just|only|merely)|these|those|this|equally|same|also known|you|your|we|our|us)\b|\b(?:e\.g|i\.e)\./i;
const ENDS_OPEN = /\b(?:a|an|the|of|in|on|at|to|for|with|and|or|by|from|is|are|was|were|be|been|has|have|had|its|their|which|that|than|as|such|not|also|include|includes)$|[?…:"“”]/i;
/** What follows the cut limits the claim before it or finishes its list, so it may not go: "…is safe, but only in small doses". */
const LIMITS = /^(?:and|or|but|to|of|unless|except|only|if|when|though|although|however|provided|until|not|without|rather)\b|^[^,]{1,30},(?:\s[^,]{1,40},)*\s+(?:and|or)\b/i;
const CUT = /[,;:]\s+|\s[—–]\s|\s+(?=(?:as (?:it|they) (?:is|are)|because|including|such as|by [a-z]+ing|and (?:led|leads?|has|have|can|is|are|was|were|provides?|helps?|allows?))\b)/gi;

const capFirst = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

/** A source sentence as a slide title, or null when it cannot be one. `rest`: what the cut left out ("" for none). */
export function headlineFrom(sentence: string): { title: string; rest: string } | null {
  const text = sentence
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^(?:for example|for instance|in practice|in general|overall),\s+/i, "")
    // "The process of photosynthesis provides…" is about photosynthesis; "also" answers a sentence that is not here.
    .replace(/^the (?:process|practice|concept) of (?=\p{L})/iu, "")
    .replace(/\s(?:also|therefore|thus)(?=\s)/g, "")
    .replace(/\s(?:on the planet|around the world)(?=[.!]?$)/, "")
    // "Python uses whitespace indentation, rather than curly brackets or keywords, to delimit blocks."
    .replace(/,\srather than [^,]+,(?=\s\p{Ll})/u, "")
    .replace(/[.!]+$/, "");
  if (NOT_A_SUBJECT.test(text) || NOT_AN_OPENING.test(text) || ATTRIBUTED.test(text) || NOT_A_TAKEAWAY.test(text.replace(/^In (?=\p{Lu})/u, ""))) return null;
  const fits = (value: string) => wordCount(value) >= 5 && wordCount(value) <= MAX_WORDS && value.length <= MAX_CHARS && !ENDS_OPEN.test(value) && !NOT_A_CLAIM.test(value);
  if (fits(text)) return { title: capFirst(text), rest: "" };
  for (const match of [...text.matchAll(CUT)].reverse()) {
    const head = text.slice(0, match.index);
    const rest = text.slice(match.index + match[0].length);
    // ", and <a second whole statement>" may go; ", and <the list's last item>" may not.
    const second = match[0].startsWith(",") && /^and\b/i.test(rest) && !head.includes(",") && VERB.test(rest);
    if (fits(head) && VERB.test(head) && (match[0].trim() === "" || second || !LIMITS.test(rest))) return { title: capFirst(head), rest };
  }
  return null;
}

/** What the largest share of a chart says, read from its own numbers; null when no part clearly leads. */
export function chartHeadline(chart: ChartSpec, name: string): string | null {
  if (chart.unit !== "%" || !/^(?:pie|donut)$/.test(chart.type)) return null;
  const [top, next] = [...chart.data].sort((a, b) => b.value - a.value);
  if (!top || !next || top.value <= next.value || /^others?$/i.test(top.label)) return null;
  const of = /[:(]/.test(name) || wordCount(name) > 4 ? "" : ` of ${/\p{Lu}/u.test(name.slice(1)) ? name : name.toLowerCase()}`;
  return `${capFirst(top.label)} is the largest share${of}, at ${top.value}%`;
}

type Role = { cue: RegExp; not?: RegExp; search?: boolean; eyebrow?: string };
/** What each kind of slide has to say. `search`: a statement about the subject as a whole, looked for in all sources. */
const ROLES: [RegExp, Role][] = [
  [
    /^why-it-matters$/,
    {
      cue: /\b(?:important|essential|critical|vital|crucial|(?:key|major|central) role|basis of|necessary for|main (?:input|source)|transform(?:ed|s)|widely (?:used|taught|adopted|known)|most (?:common|popular)|largest|leading|fundamental|accounts? for|took the lives|killed|led to|resulted in|ended|first (?:major|global|time)|improves?|reduces?|saves?|protects?|benefits?|advantages?|enables?|used (?:to|in|for|by)|threat|doubles?)\b/i,
      not: /\b(?:limitations?|drawbacks?|depends? on|not|goal)\b/i,
      search: true,
    },
  ],
  [/^challenges$/, { cue: CUES.challenge, not: /\b(?:help|meet|address|overcome|solutions?|reduce|prevent|mitigate|without risk)\w*\b/i, search: true, eyebrow: "Challenges" }],
  [
    /^(?:key-ideas|parts)$/,
    {
      cue: /\b(?:two|three|four|five|six|seven|several|main|different|various) (?:[a-z]+ ){0,2}(?:types|kinds|sets|parts|laws|forms|factors|groups|processes|layers|causes|models|categories|branches|zones|principles|elements|components|services)\b|\b(?:consists? of|made up of|classified (?:as|into)|divided into|result(?:s|ed) from)\b/i,
      search: true,
    },
  ],
  [/^how-it-works$/, { cue: /\b(?:two|three|four|five|six|several) (?:[a-z]+ ){0,2}(?:stages|steps|phases|sets|processes|reactions)\b/i, search: true }],
  [/^(?:findings(?:-2)?|demand|cost|rules)$/, { cue: /\d|\b(?:largest|most|fastest|leads?|half|majority|million|billion|slow|high|popular)\b/i }],
  [/^(?:deeper-\d+|data(?:-2)?)$/, { cue: /\S/ }],
];
const FIXED = /^(?:title|agenda|takeaways|conclusion|references|qa|quiz)$/;

const same = (a: string, b: string) => similarity(a, b) >= 0.8 || normalizeForCompare(a).includes(normalizeForCompare(b));

/** The slide without a point its title now makes, or null when too little would be left under the title. */
function without(slide: SlideDraft, sentence: string): SlideDraft | null {
  const { body, bullets, findings, ...rest } = slide.content;
  const left = { body: body && same(body, sentence) ? undefined : body, bullets: bullets?.filter((text) => !same(text, sentence)), findings: findings?.filter((item) => !same(item.finding, sentence)) };
  const count = (points: { body?: string; bullets?: unknown[]; findings?: unknown[] }) => (points.bullets?.length ?? 0) + (points.findings?.length ?? 0) + (points.body ? 1 : 0);
  if (count(left) === count(slide.content)) return slide;
  if (count(left) < 2) return null;
  return { ...slide, content: { ...rest, ...(left.body ? { body: left.body } : {}), ...(left.bullets?.length ? { bullets: left.bullets } : {}), ...(left.findings?.length ? { findings: left.findings } : {}) } };
}

export function planStory(input: { slides: SlideDraft[]; documents: SourceDocument[]; keywords: string[] }): SlideDraft[] {
  // Prefix stems: "volcanoes" finds "volcanic", "laws" finds "law".
  const prefix = (word: string) => topicStem(word).slice(0, Math.max(5, topicStem(word).length - 2));
  const hits = (stems: string[], text: string) => stems.filter((stem) => normalizeForCompare(text).split(" ").some((word) => word.startsWith(stem))).length;
  // What the main article is called, when the topic says it too: "Python", not "programming", in a Python lesson.
  const article = input.documents.find((document) => document.meta?.provider === "wikipedia")?.meta?.title;
  const named = typeof article === "string" ? normalizeForCompare(article.replace(/\(.*\)/, "")).split(" ").filter((word) => word.length > 2 && word !== "the").map(prefix) : [];
  const subject = named.length && named.every((stem) => hits([stem], input.keywords.join(" "))) ? named : input.keywords.map(prefix);
  /** The words before the verb say who or what a sentence is about: not "Cockades were widely worn by revolutionaries". */
  const opening = (text: string) => (text.split(VERB.test(text) ? VERB : /\b\p{L}{3,}ed\b/u)[0]).split(" ").slice(0, 9).join(" ");
  /** Slide index → the sentence its title was made from. */
  const messages = new Map<number, string>();
  const used = (text: string) => [...messages.values()].some((sentence) => same(sentence, text));

  let slides = input.slides.map((slide, index): SlideDraft => {
    const role = ROLES.find(([key]) => key.test(slide.key ?? ""))?.[1];
    const content = slide.content;
    if (!role || slide.named) return slide;
    const retitled = (from: SlideDraft, title: string, eyebrow?: string): SlideDraft => ({ ...from, title, eyebrow: eyebrow ?? from.eyebrow, content: { ...from.content, title, eyebrow: eyebrow ?? from.content.eyebrow } });
    if (content.chart) {
      const title = chartHeadline(content.chart, slide.title);
      return title ? retitled(slide, title, slide.title.length <= 40 ? slide.title : undefined) : slide;
    }

    // A section of the sources ("Water in storage"): its title is about its heading, and the heading becomes the eyebrow.
    const section = /^deeper-/.test(slide.key!) ? slide.title : "";
    const about = section ? normalizeForCompare(section).split(" ").filter((word) => word.length > 3).map(prefix) : subject;
    const own = [content.body, ...(content.bullets ?? []), ...(content.findings ?? []).map((item) => item.finding)].filter((text): text is string => Boolean(text));
    const shown = input.slides.flatMap((other) => [...(other.content.cards ?? []).map((card) => card.body), ...(other.content.steps ?? []).map((step) => step.detail ?? "")]);
    const found = role.search ? topicPoints(input.documents, { words: role.cue, section: /^(?:overview|introduction|summary|abstract)$/i, question: "" }, input.keywords, 40, [...own, ...shown], 24, 0.5).map((item) => item.text) : [];
    const best = [...own, ...found]
      .flatMap((text, at) => {
        const headline = headlineFrom(text);
        if (!headline || used(text) || !role.cue.test(headline.title) || role.not?.test(headline.title)) return [];
        // About the subject: it opens with it, or (a section's own sentence) names what the heading names. One word of
        // a longer subject is another subject ("Climate is…", "Cloud migration is…", "Remote workers are…") unless it is
        // the one the rest describes ("The Revolution ended the monarchy").
        const whole = (text: string) => hits(subject, text) >= Math.min(2, subject.length);
        const named = section ? hits(about, headline.title) || Number(whole(headline.title)) : hits(about, opening(headline.title));
        if (about.length && (!named || (role.search && !whole(opening(headline.title)) && !hits(subject.slice(-1), opening(headline.title))))) return [];
        return [{ text, headline, score: named * 1.5 + (headline.rest ? 0 : 1) + (/\d{2}|\d%|\b(?:million|billion|half|majority)\b/i.test(headline.title) ? 1.5 : 0) + (at < own.length ? 1.5 - at * 0.2 : 0) }];
      })
      .sort((a, b) => b.score - a.score);
    for (const { text, headline } of best) {
      // A figure or a second half that the title leaves out stays on the slide with its sentence.
      const kept = /\d|^(?:and|as)\b/.test(headline.rest) ? slide : (without(slide, text) ?? (headline.rest ? slide : null));
      if (!kept) continue;
      messages.set(index, text);
      return retitled(kept, headline.title, section && section.length <= 40 ? section : role.eyebrow);
    }
    return role.eyebrow ? { ...slide, eyebrow: role.eyebrow, content: { ...content, eyebrow: role.eyebrow } } : slide;
  });

  // A point that is now a title is not also a bullet of another slide.
  slides = slides.map((slide, index) => [...messages].reduce((kept, [at, sentence]) => (at === index || FIXED.test(slide.key ?? "") ? kept : (without(kept, sentence) ?? kept)), slide));
  // The close repeats what the deck said, in its order: the titles' points and the definition; a line of another slide,
  // a card's last, only while there are fewer than three, and only when it names the subject.
  const lines = slides.map((slide, index) => {
    if (FIXED.test(slide.key ?? "")) return "";
    const definition = slide.key === "definition" ? [slide.content.body, ...(slide.content.bullets ?? [])].find((text) => text && wordCount(text) <= 26) : undefined;
    return messages.get(index)?.replace(/\salso(?=\s)/, "") ?? definition ?? recapLines([slide], 1)[0] ?? "";
  });
  const rank = (index: number) => (messages.has(index) || slides[index].key === "definition" ? 0 : slides[index].content.cards || slides[index].content.steps ? 2 : 1);
  const order = [...lines.keys()].filter((index) => lines[index] && wordCount(lines[index]) <= 26 && (rank(index) === 0 || !subject.length || hits(subject, lines[index]) > 0));
  const strong = order.filter((index) => rank(index) === 0).slice(0, 4);
  const others = order.filter((index) => rank(index) > 0).sort((a, b) => rank(a) - rank(b));
  const chosen = [...strong, ...others.slice(0, Math.max(0, 3 - strong.length))].sort((a, b) => a - b);
  const recap = chosen.map((index) => lines[index]).filter((line, at, all) => all.findIndex((other) => same(other, line)) === at);
  return slides.map((slide) => (/^(?:takeaways|conclusion)$/.test(slide.key ?? "") && slide.content.bullets && !slide.content.cards && recap.length >= 2 ? { ...slide, content: { ...slide.content, bullets: recap } } : slide));
}
