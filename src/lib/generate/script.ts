/**
 * Intelligent script writer: a complete presentation speech, built from the slides themselves (never stored as notes).
 *
 * Deterministic. Every sentence of the talk track comes from what is on the slide (points, steps, cards, timeline,
 * metrics, findings) plus connective language, so the speech always matches the slides — including after the user
 * edits them, because the speech is rebuilt from the current slides on request.
 */
import type { SlideContent } from "@/lib/types";
import type { AudienceStyle } from "@/lib/generate/understand";

export type ScriptSlide = { layout: string; title: string; content: SlideContent };

export type ScriptSection = { index: number; title: string; layout: string; script: string; words: number; seconds: number };

export type PresentationScript = {
  title: string;
  audienceStyle: AudienceStyle;
  sections: ScriptSection[];
  opening: string;
  closing: string;
  words: number;
  minutes: number;
  text: string;
  markdown: string;
};

/** Comfortable speaking pace for presentations. */
export const WORDS_PER_MINUTE = 130;

const ORDINALS = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"];

/** Varied openers so consecutive slides never start the same way. Picked deterministically from the slide index. */
const OPENERS: Record<AudienceStyle, string[]> = {
  student: ["Let's look at {t}.", "Now we move on to {t}.", "Here's the next idea: {t}.", "This part is about {t}.", "Next up: {t}."],
  teacher: ["The next part of the lesson is {t}.", "Moving on to {t}.", "Here we cover {t}.", "Now, {t}.", "This section is {t}."],
  business: ["Let's turn to {t}.", "Next: {t}.", "This slide covers {t}.", "Now to {t}.", "Moving on to {t}."],
  investor: ["Next, {t}.", "Let me show you {t}.", "Here's {t}.", "Now, {t}.", "This brings us to {t}."],
  technical: ["Next, {t}.", "Let's go through {t}.", "This slide shows {t}.", "Now, {t}.", "Moving on to {t}."],
  general: ["Let's look at {t}.", "Next: {t}.", "This slide is about {t}.", "Now, {t}.", "Moving on to {t}."],
};

const GREETING: Record<AudienceStyle, string> = {
  student: "Hello everyone, and thank you for being here.",
  teacher: "Good morning, everyone. Thank you for joining this session.",
  business: "Good morning, everyone, and thank you for your time.",
  investor: "Thank you for taking the time to meet with us today.",
  technical: "Thanks, everyone, for joining.",
  general: "Hello everyone, and thank you for being here.",
};

const CLOSING: Record<AudienceStyle, string> = {
  student: "Thank you for listening. I'm happy to answer any questions.",
  teacher: "Thank you. Let's open the floor for questions and discussion.",
  business: "Thank you. I'd welcome your questions and your decision on the next step.",
  investor: "Thank you. We'd love to hear your questions and talk about next steps.",
  technical: "That's the design. Let's take questions and challenge the trade-offs.",
  general: "Thank you for listening. I'm happy to take your questions.",
};

function lowerFirst(value: string): string {
  if (!value) return value;
  // Keep acronyms ("AI …") and proper nouns that are already capitalised mid-word intact.
  if (/^[\p{Lu}\d]{2,}\b/u.test(value)) return value;
  return value.charAt(0).toLowerCase() + value.slice(1);
}

function sentence(value: string): string {
  const clean = value.trim().replace(/\s+/g, " ").replace(/[;:,]+$/, "");
  if (!clean) return "";
  const capped = clean.charAt(0).toUpperCase() + clean.slice(1);
  return /[.!?…]$/.test(capped) ? capped : `${capped}.`;
}

/** The spoken points of a slide, in reading order. */
export function speakablePoints(content: SlideContent): string[] {
  const points: string[] = [];
  if (content.body) points.push(content.body);
  for (const bullet of content.bullets ?? []) points.push(bullet);
  for (const card of content.cards ?? []) points.push(card.body ? `${card.title}: ${lowerFirst(card.body)}` : card.title);
  for (const step of content.steps ?? []) points.push(step.detail ? `${step.title} — ${lowerFirst(step.detail)}` : step.title);
  for (const item of content.timeline ?? []) points.push(`${item.period}: ${item.title}${item.detail ? `, ${lowerFirst(item.detail)}` : ""}`);
  const item = (value: string) => lowerFirst(value.trim().replace(/[.;:,]+$/, ""));
  for (const column of content.columns ?? []) {
    const list = (column.points ?? []).slice(0, 3);
    points.push(list.length ? `${column.title}: ${list.map(item).join("; ")}` : column.title);
  }
  for (const finding of content.findings ?? []) points.push(finding.finding);
  for (const metric of content.metrics ?? []) points.push(`${metric.label}: ${metric.value}${metric.note ? ` (${lowerFirst(metric.note)})` : ""}`);
  if (content.comparison) {
    points.push(`Before: ${content.comparison.before.slice(0, 2).map(item).join("; ")}`);
    points.push(`After: ${content.comparison.after.slice(0, 2).map(item).join("; ")}`);
  }
  if (content.quote?.text) points.push(`As the quote puts it: “${content.quote.text}”`);
  if (content.chart?.data?.length) {
    const data = content.chart.data;
    const first = data[0];
    const last = data[data.length - 1];
    const peak = data.reduce((best, point) => (point.value > best.value ? point : best), first);
    points.push(`The chart runs from ${first.label} at ${first.value} to ${last.label} at ${last.value}, with the highest value in ${peak.label}`);
  }
  if (content.table?.rows?.length) points.push(`The table compares ${content.table.rows.length} rows across ${content.table.headers.join(", ")}`);
  if (content.subtitle && !points.length) points.push(content.subtitle);
  return points.map((point) => point.trim()).filter(Boolean);
}

/** One slide's talk track: opener, the points in order, an example cue when relevant, and a transition. */
export function writeTalkTrack(input: {
  slide: ScriptSlide;
  index: number;
  total: number;
  nextTitle?: string | null;
  style: AudienceStyle;
  deckTitle: string;
  audience?: string;
}): string {
  const { slide, index, style } = input;
  const title = slide.content.title || slide.title;
  const parts: string[] = [];
  const points = speakablePoints(slide.content);

  if (slide.layout === "title") {
    parts.push(GREETING[style]);
    parts.push(`Today I'm going to talk about ${input.deckTitle}.`);
    if (input.audience) parts.push(sentence(`This session is for the ${lowerFirst(input.audience.replace(/^the\s+/i, ""))}`));
    parts.push(
      style === "student" || style === "teacher"
        ? "By the end, you'll understand the key ideas, see real examples, and be able to explain them in your own words."
        : style === "investor"
          ? "In the next few minutes I'll show you the problem, how we solve it, and what we're asking for."
          : "I'll walk through the context, what we recommend, and what we need from you.",
    );
  } else if (slide.layout === "agenda") {
    parts.push("Here's how this presentation is organised.");
    const groups = (slide.content.columns ?? []).map((column) => column.title).filter(Boolean);
    if (groups.length) parts.push(sentence(`We'll go through ${groups.length === 1 ? groups[0] : `${groups.slice(0, -1).join(", ")} and ${groups[groups.length - 1]}`}`));
  } else if (slide.layout === "qa") {
    parts.push(CLOSING[style]);
    const prompts = (slide.content.bullets ?? []).slice(0, 3);
    if (prompts.length) parts.push(`To get us started: ${prompts.map((prompt) => prompt.replace(/[?.]$/, "")).join("? ")}?`);
  } else {
    const openers = OPENERS[style];
    if (/\?$/.test(title.trim())) {
      // A question title is asked, not announced ("This part is about what is X" reads badly).
      parts.push(`So, ${lowerFirst(title.trim())}`);
    } else {
      parts.push(openers[index % openers.length].replace("{t}", lowerFirst(title.replace(/[.?!]$/, ""))));
    }
    const spoken = points.slice(0, 5);
    spoken.forEach((point, pointIndex) => {
      const prefix = spoken.length > 1 && pointIndex < ORDINALS.length ? (pointIndex === spoken.length - 1 && spoken.length > 2 ? "Finally, " : `${ORDINALS[pointIndex]}, `) : "";
      parts.push(sentence(`${prefix}${prefix ? lowerFirst(point) : point}`));
    });
    if (slide.layout === "case-study" || /example|case/i.test(title)) parts.push("Think about how this would look in your own context.");
    if (slide.layout === "chart" && slide.content.chart?.caption) parts.push(sentence(`The figures come from ${slide.content.chart.caption.replace(/^source:\s*/i, "")}`));
  }

  if (input.nextTitle && slide.layout !== "qa") {
    const next = lowerFirst(input.nextTitle.replace(/[.?!]$/, ""));
    parts.push(index === 0 ? `Let's begin with ${next}.` : `That brings us to ${next}.`);
  }
  return parts.filter(Boolean).join(" ");
}

export function secondsFor(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(15, Math.round((words / WORDS_PER_MINUTE) * 60));
}

export function buildPresentationScript(input: { title: string; slides: ScriptSlide[]; style: AudienceStyle; audience?: string }): PresentationScript {
  const { slides, style } = input;
  const sections: ScriptSection[] = slides.map((slide, index) => {
    const script = writeTalkTrack({ slide, index, total: slides.length, nextTitle: slides[index + 1]?.content.title || slides[index + 1]?.title, style, deckTitle: input.title, audience: input.audience });
    const words = script.split(/\s+/).filter(Boolean).length;
    return { index: index + 1, title: slide.content.title || slide.title, layout: slide.layout, script, words, seconds: secondsFor(script) };
  });
  const opening = sections[0]?.script ?? GREETING[style];
  const closing = CLOSING[style];
  const words = sections.reduce((sum, section) => sum + section.words, 0);
  const minutes = Math.max(1, Math.round((words / WORDS_PER_MINUTE) * 10) / 10);
  const text = [
    `${input.title}`,
    `Presentation script · ${slides.length} slides · about ${minutes} minutes at ${WORDS_PER_MINUTE} words per minute`,
    "",
    ...sections.flatMap((section) => [`[Slide ${section.index}] ${section.title}  (~${section.seconds}s)`, section.script, ""]),
  ].join("\n");
  const markdown = [
    `# ${input.title}`,
    "",
    `*Presentation script · ${slides.length} slides · about ${minutes} minutes at ${WORDS_PER_MINUTE} words per minute*`,
    "",
    ...sections.flatMap((section) => [`## Slide ${section.index} — ${section.title}`, `*~${section.seconds} seconds*`, "", section.script, ""]),
  ].join("\n");
  return { title: input.title, audienceStyle: style, sections, opening, closing, words, minutes, text, markdown };
}
