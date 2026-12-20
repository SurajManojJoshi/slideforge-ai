/**
 * An academic paper becomes a topic-aware draft talk, after Li, Huang, Ma and Lin, "Towards Topic-Aware Slide
 * Generation For Academic Papers With Unsupervised Mutual Learning" (AAAI 2021).
 *
 * What the paper found, and how it is used here:
 *  - Talks on papers reuse the same nine topics (its Table 1). Each becomes one slide, in talk order. When the slide
 *    budget is tight, the topic with the lowest popularity × extraction coverage (Table 1) is dropped first.
 *  - One slide covers one topic, and that topic's sentences can sit anywhere in the paper: a contribution can come from
 *    the abstract, the introduction or the conclusion (its "extraction distance"). So each topic is a query over the
 *    whole paper. Sentences are not taken in section order, which is what earlier systems did.
 *  - Sentences are scored with its log-linear priors, using `topicPoints`: the topic's keywords in the sentence, the
 *    section the sentence belongs to, and how much of the topic's question it covers (the BERT-QA feature, approximated
 *    here by word overlap). Position has weight 0, as in its initialisation. The best K = 3 become the slide's bullets,
 *    one sentence per bullet.
 *  - The deck is extractive: an upload is never rewritten (pipeline), so a slide says only what the paper says.
 * Not done: the neural extractor and mutual learning, which need training on an unlabelled corpus of papers. The
 * log-linear model alone scored 0.79–0.86 accuracy on "Contribution" (Table 2).
 */
import type { Reference, SlideDraft } from "@/lib/types";
import type { Labels } from "@/lib/i18n/languages";
import type { PdfFigure } from "@/lib/documents/figures";
import { WIDE_FIGURE } from "@/lib/visuals/image-crop";
import { topicKeywords, type SourceDocument } from "@/lib/generate/evidence";
import { compressClean, topicPoints, type KnowledgeItem, type SlideTopic } from "@/lib/generate/summarize";
import { splitSentences, unique, wordCount } from "@/lib/text";

/** Section headings papers use, optionally numbered ("3", "3.1", "III."). A sub-heading not listed stays in its section. */
const HEADING =
  /^(?:(?:\d+(?:\.\d+)*|[IVX]+)\.?\s+)?(abstract|introduction|background|motivation|preliminaries|related works?|prior work|literature review|problem (?:statement|formulation|definition)|task (?:overview|formulation|definition)|methods?|methodology|approach|proposed (?:method|approach|model|framework)|our approach|model|framework|experiments?|experimental (?:setup|settings?|results?)|experiments and results|evaluation|datasets?|data|baselines?|implementations?(?: details)?|results?|results and (?:discussion|analysis)|result analysis|analysis|ablation stud(?:y|ies)|human evaluation|discussion|limitations?|conclusions?(?: and future work)?|future work|acknowledge?ments?|references|bibliography|appendix)$/i;
const BACK_MATTER = /^(acknowledge?ments?|references|bibliography|appendix)$/i;
const AFFILIATION = /universit|institut|school|college|laborator|research|academy|department|centre|center/i;

export type PaperSection = { heading: string; body: string };
export type Paper = { title: string; authors: string; affiliations: string; sections: PaperSection[] };

/** A sub-heading the list above does not name ("Learning Algorithm", "Log-Linear Classifier with Prior Knowledge"). */
const SUBHEADING = /^\p{Lu}[\p{L}'-]*(?:\s+(?:\p{Lu}[\p{L}'-]*|of|and|for|on|with|in|the|a|to|via|by))*$/u;
/**
 * Text that is not the paper's own prose: a footnote ("1code and data…"), the copyright line, a figure or table caption,
 * placeholder text from a figure ("In this paper we propose…"), or two fragments glued where a figure cut a sentence
 * ("…in future work. scale this system…").
 */
const NOT_PROSE_LINE = /^\d{1,2}\p{Ll}|copyright|©|all rights reserved/iu;
// No `i` flag: it would let \p{Ll} match capitals too.
const NOT_PROSE_SENTENCE = /…|\.\.\.|^(?:[Ff]ig(?:ure)?\.?|[Tt]able|[Aa]lgorithm)\s*\d+[:.]|\b(?:[Ff]ig(?:ure)?\.?|[Tt]able|[Aa]lgorithm)\s*\d+:|^\p{Ll}|(?<!\b(?:e\.g|i\.e|vs|cf|etc|al|Eq|Fig|No))[.!?]\s+\p{Ll}/u;

/** Wrapped PDF lines back into prose: hyphenated breaks rejoined, each bullet ends a sentence, debris left out. */
const joinLines = (lines: string[]) =>
  splitSentences(
    lines
      .join("\n")
      .replace(/([.!?])?[:;,]?[ \t]*\n[•▪◦‣●○■◆][ \t]*\n?/gu, (_, end: string | undefined) => `${end ?? "."}\n`)
      // "de-\ntails" is one word; "extraction-\nbased" and "state-of-\nthe-art" keep their hyphen.
      .replace(/(\p{Ll})-\n(?!(?:based|level|aware|specific|wise|like|driven|free|oriented|scale|art|trained|the|of|to|and|by)\b)(?=\p{Ll})/gu, "$1")
      .replace(/-\n/g, "-")
      .replace(/\s*\n\s*/g, " ")
      // "(Bird et al. 2008)" is one citation, not a sentence end.
      .replace(/\bet al\./g, "et al")
      // Footnote marks on words ("slide topics3.").
      .replace(/(\p{Ll}{3,})\d{1,2}(?=[.,;:]?(\s|$))/gu, "$1"),
  )
    .filter((sentence) => !NOT_PROSE_SENTENCE.test(sentence))
    .join(" ");

/**
 * Reads a paper's text (as extracted from a PDF or Word file) into title, authors and sections. Returns null when the
 * text is not a paper: it needs an abstract, references and at least three sections in between.
 */
export function readPaper(content: string): Paper | null {
  const raw = content.split("\n").map((line) => line.trim());
  // Running headers and watermarks ("Draft", a journal name) open most pages; numbers alone are page numbers or table cells.
  const pageStarts = new Map<string, number>();
  raw.forEach((line, index) => line && !raw[index - 1] && pageStarts.set(line, (pageStarts.get(line) ?? 0) + 1));
  const lines = raw.filter((line) => line && !((pageStarts.get(line) ?? 0) >= 3 && line.split(/\s+/).length <= 6) && !/^[\d\s.,%()±×*\-–—]+$/.test(line));
  // Two-column papers: a line wider than the column belongs to a full-width figure, table or text box, not the prose.
  const lengths = lines.filter((line) => line.length >= 20).map((line) => line.length).sort((a, b) => a - b);
  const median = lengths[Math.floor(lengths.length / 2)] ?? 0;
  const tooWide = (line: string) => median > 0 && median < 75 && line.length > median * 1.3;

  const front: string[] = [];
  const sections: { heading: string; lines: string[] }[] = [];
  let previous = "";
  let previousHeading = false;
  for (const line of lines) {
    const name = line.match(HEADING)?.[1];
    // A heading starts after a finished sentence: a table cell that says "Dataset" follows a number or another cell.
    const ended = /[.!?:)\]”"]$/.test(previous);
    const heading: boolean = Boolean(name) && (sections.length ? ended || previousHeading : /^(abstract|introduction)$/i.test(name!));
    if (heading) sections.push({ heading: line.replace(/^(?:(?:\d+(?:\.\d+)*|[IVX]+)\.?\s+)/i, ""), lines: [] });
    else if (!sections.length) front.push(line);
    else if (!NOT_PROSE_LINE.test(line) && !tooWide(line) && !(ended && line.split(/\s+/).length <= 7 && SUBHEADING.test(line))) sections.at(-1)!.lines.push(line);
    previous = line;
    previousHeading = Boolean(heading);
  }
  const names = sections.map((section) => section.heading);
  const body = names.filter((name) => !BACK_MATTER.test(name));
  if (!/^abstract$/i.test(names[0] ?? "") || !names.some((name) => /^(references|bibliography)$/i.test(name)) || body.length < 4) return null;

  // Front matter: the title runs until the author line (names separated by commas, superscript numbers, e-mails).
  const titleLines: string[] = [];
  for (const line of front) {
    if (titleLines.length >= 3 || /[,@]|\d/.test(line)) break;
    titleLines.push(line);
  }
  const rest = front.slice(titleLines.length);
  const authors = (rest.find((line) => /,|\band\b/.test(line) && !line.includes("@") && !AFFILIATION.test(line)) ?? "")
    .replace(/\s*\d+(?=\s|,|$)|(?<=\p{L})\d+|[*†‡§¶]/gu, "")
    .replace(/\s+,/g, ",")
    .trim();
  const affiliations = unique(rest.filter((line) => AFFILIATION.test(line) && !line.includes("@")).map((line) => line.replace(/^\d+\s*/, "")), (line) => line)
    .slice(0, 3)
    .join(" · ");

  return {
    title: titleLines.join(" ").replace(/\s+/g, " ").trim(),
    authors,
    affiliations,
    sections: sections.filter((section) => !BACK_MATTER.test(section.heading)).map((section) => ({ heading: section.heading, body: joinLines(section.lines) })),
  };
}

/** `figure`: the caption of the paper figure or table that shows this topic, if it has one. */
type PaperTopic = SlideTopic & { key: string; title: string; group: "Motivation" | "Study design" | "Findings"; purpose: string; popularity: number; coverage: number; figure?: RegExp };

/** The nine topics of Table 1 in talk order, with its popularity and extraction coverage. */
const TOPICS: PaperTopic[] = [
  {
    key: "background",
    purpose: "The problem and why it matters",
    title: "Background",
    group: "Motivation",
    popularity: 1,
    coverage: 0.7023,
    words: /\b(tasks?|problems?|challeng\w*|commonly|widely|important|essential|aim to|goal|need for|time-consuming|motivat\w*)\b/i,
    section: /^(introduction|background|motivation|preliminaries|problem)/i,
    question: "What problem does the paper address and why does it matter?",
    figure: /^Figure.*\b(example|illustrat\w*|motivat\w*|task)\b/i,
  },
  {
    key: "contribution",
    purpose: "What we propose and contribute",
    title: "Contributions",
    group: "Motivation",
    popularity: 0.9,
    coverage: 0.8714,
    words: /\b(contributions?|we (propose|present|introduce|develop|adapt)|in this (paper|work)|this (paper|work) (proposes|presents|introduces)|our (approach|method|model|framework|system)|novel)\b/i,
    section: /^(abstract|introduction|conclusions?)/i,
    question: "What are the main contributions of this paper?",
  },
  {
    key: "related",
    purpose: "Prior work related to the paper",
    title: "Related work",
    group: "Motivation",
    popularity: 0.86,
    coverage: 0.8214,
    words: /\b(previous|prior|existing|earlier|early|et al|propos(ed|es)|approaches|studies)\b/i,
    section: /^(related works?|prior work|literature|background)/i,
    question: "What previous work is related, and where does it fall short?",
  },
  {
    key: "approach",
    purpose: "The components of the proposed approach",
    title: "Approach",
    group: "Study design",
    popularity: 1,
    coverage: 0.7439,
    words: /\b(we (use|adopt|adapt|encode|train|compute|design|define|formulate|model)|our (model|approach|method|framework)|consists? of|based on|encoder|decoder|algorithm|architecture|objective|loss|features?)\b/i,
    section: /^(approach|methods?|methodology|model|proposed|our approach|framework|task (formulation|definition)|problem)/i,
    question: "How does the proposed approach work?",
    figure: /^Figure.*\b(overview|architecture|framework|pipeline|approach|method|system|structure)\b/i,
  },
  {
    key: "dataset",
    purpose: "The data used for training and evaluation",
    title: "Dataset",
    group: "Study design",
    popularity: 0.84,
    coverage: 0.8912,
    words: /\b(datasets?|corpus|corpora|collected|annotat\w+|contains|samples|instances|test set|training set|benchmark)\b/i,
    section: /^(datasets?|data|experiments?|experimental|evaluation|task (overview|formulation))/i,
    question: "Which dataset is used for training and evaluation?",
    figure: /\b(statistics|dataset|data set|corpus|distribution)\b/i,
  },
  {
    key: "baseline",
    purpose: "The methods it is compared against",
    title: "Baselines",
    group: "Study design",
    popularity: 0.88,
    coverage: 0.9017,
    words: /\b(baselines?|compared? (with|to|against)|comparison|state-of-the-art|we compare)\b/i,
    section: /^(baselines?|experiments?|experimental|evaluation|comparison)/i,
    question: "Which baseline methods is the approach compared with?",
  },
  {
    key: "result",
    purpose: "The results the paper reports",
    title: "Results",
    group: "Findings",
    popularity: 1,
    coverage: 0.7233,
    words: /\b(outperform\w*|achiev\w+|results? (show|indicate|demonstrate)|improv\w+|accuracy|precision|recall|BLEU|ROUGE|F1|better than|best|significant(ly)?)\b/i,
    section: /^(results?|result analysis|analysis|experiments?|experimental|evaluation|human evaluation|ablation|discussion)/i,
    question: "What results does the approach achieve compared with the baselines?",
    figure: /\b(performance|results?|comparison|accuracy)\b/i,
  },
  {
    key: "conclusion",
    purpose: "A summary of what the paper concludes",
    title: "Conclusion",
    group: "Findings",
    popularity: 0.76,
    coverage: 0.7625,
    words: /\b(in this (paper|work)|we (present(ed)?|propos(e|ed)|show(ed)?|demonstrat\w+|design(ed)?|introduc\w+)|conclu\w+|overall|in summary|results? (show|indicate|demonstrate)|outperform\w*|indicat\w+)\b/i,
    section: /^(conclusions?|summary|discussion)/i,
    question: "What does the paper conclude?",
  },
  {
    key: "future",
    purpose: "What the authors will do next",
    title: "Future work",
    group: "Findings",
    popularity: 0.72,
    coverage: 0.9368,
    words: /\b(future|next step|plan to|we (would like|hope|intend|aim) to|further|extend\w*|open (questions?|problems?))\b/i,
    section: /^(conclusions?|future work|limitations?|discussion)/i,
    question: "What future work does the paper plan?",
  },
];
/**
 * Topics with sharp cues choose first, so the broad ones (background, conclusion) cannot take a contribution or a
 * future-work sentence before the slide that needs it.
 */
const PICK_ORDER = ["contribution", "future", "baseline", "dataset", "result", "approach", "related", "background", "conclusion"];
const PER_SLIDE = 3;
/** Slide length: a sentence is cut at a clause boundary to fit, or passed over for one that fits. */
const MAX_WORDS = 20;
/** Two priors must agree (a keyword and the section, or the question): a caption naming "Future Work" is not future work. */
const MIN_SCORE = 1.5;
/**
 * "These", "such", "similar to" early on point back to a sentence the slide does not show. Not "its": "Each route was
 * annotated with its delivery time" names its own antecedent.
 */
const DANGLING = /^(?:\S+\s+){0,7}(?:these|those|such|the above|aforementioned|the former|the latter)\b|^similar(?:ly)? to\b/i;
/** On Results and Conclusion the paper's own findings come before what a baseline scored. */
const OWN = /\b(we|our|proposed)\b/i;

/** A short slide title from a caption: "Human evaluation results on slides generated by…" → "Human evaluation results". */
function captionTitle(caption: string): string {
  const words = caption.replace(/^(?:Figure|Table)\s*\d+:\s*/, "").replace(/[.:]$/, "").split(/\s+/);
  const cut = words.findIndex((word, index) => index >= 2 && /^(on|using|with|for|in|by|of|from|between|across)$/i.test(word));
  const head = words.slice(0, cut > 0 ? cut : words.length).slice(0, 8).join(" ");
  return head.charAt(0).toUpperCase() + head.slice(1);
}

/** The slide for a small results table: a bar chart of its first complete column, or the table itself when it has 2 rows. */
function tableSlide(figure: PdfFigure, filename: string, index: number): SlideDraft | null {
  const table = figure.table;
  if (!table) return null;
  const title = captionTitle(figure.caption);
  const base = { key: `paper-${figure.label.toLowerCase().replace(/\s+/g, "-")}-${index}`, title, eyebrow: "Findings", purpose: "The numbers behind a result", sources: [{ label: filename, kind: "document" as const, locator: `${filename} ${figure.label} (p.${figure.page})` }] };
  const column = table.headers.findIndex((_, col) => col > 0 && table.rows.every((row) => /^[-–+]?\d/.test(row[col] ?? "")));
  if (table.rows.length >= 3 && column > 0) {
    return {
      ...base,
      layout: "chart",
      content: {
        title,
        eyebrow: "Findings",
        chart: { type: "bar", data: table.rows.map((row) => ({ label: row[0], value: Number(row[column].replace(/[%,]/g, "")) })), caption: `${table.headers[column]} · ${figure.caption}`, origin: "source" },
      },
    };
  }
  return { ...base, layout: "table", content: { title, eyebrow: "Findings", table: { ...table, caption: figure.caption } } };
}

/**
 * The paper's own list of contributions ("Our contributions include: • We conduct… • We adapt…", or "The contributions
 * are threefold. First, … Second, …"), the ground truth of its Table 4, read directly when the paper has one.
 */
function listedContributions(sections: PaperSection[], filename: string): KnowledgeItem[] {
  for (const section of sections.filter((entry) => /^(abstract|introduction)$/i.test(entry.heading))) {
    const sentences = splitSentences(section.body);
    const lead = sentences.findIndex((sentence) => /\bcontributions?\b.*(\b(include|are|as follows|threefold|twofold|fourfold)\b|:)\W*$/i.test(sentence) || /\bcontributions? (of this (paper|work) )?are (two|three|four)fold\b/i.test(sentence));
    if (lead < 0) continue;
    const items: KnowledgeItem[] = [];
    for (const sentence of sentences.slice(lead + 1)) {
      if (items.length >= PER_SLIDE || !/^(we|our|first(ly)?|second(ly)?|third(ly)?|fourth|finally|lastly|\(?\d\))\b/i.test(sentence)) break;
      const text = compressClean(sentence.replace(/^(first(ly)?|second(ly)?|third(ly)?|fourth|finally|lastly|\(?\d\)),?\s*/i, ""), MAX_WORDS);
      if (text) items.push({ text, locator: `${filename} § ${section.heading}`, source: filename });
    }
    if (items.length >= 2) return items;
  }
  return [];
}

export type PaperDeck = { title: string; filename: string; slides: SlideDraft[]; topics: string[]; dropped: string[] };

/**
 * The talk for the first paper among the documents, or null when none is a paper. `target` caps the slide count unless
 * `auto`. A topic the paper says fewer than two things about gets no slide (no padding).
 */
export function paperDeck(input: { documents: SourceDocument[]; topic: string; target: number; auto?: boolean; labels: Labels }): PaperDeck | null {
  const match = input.documents.map((document) => ({ document, paper: readPaper(document.content ?? "") })).find((entry) => entry.paper);
  if (!match?.paper) return null;
  const { document } = match;
  const { title: paperTitle, authors, affiliations, sections } = match.paper;
  const sectioned: SourceDocument = {
    ...document,
    chunks: sections.map((section, index) => ({ id: `paper-${index}`, text: section.body, locator: `${document.filename} § ${section.heading}`, tokens: Math.round(wordCount(section.body) * 1.3) })),
  };
  const keywords = topicKeywords(`${paperTitle} ${input.topic}`);

  const said: string[] = [];
  const found = new Map<string, KnowledgeItem[]>();
  for (const key of PICK_ORDER) {
    const topic = TOPICS.find((entry) => entry.key === key)!;
    const listed = key === "contribution" ? listedContributions(sections, document.filename) : [];
    const pool = listed.length ? listed : topicPoints([sectioned], topic, keywords, PER_SLIDE * 3, said, MAX_WORDS, MIN_SCORE).filter((point) => !DANGLING.test(point.text));
    const ranked = key === "result" || key === "conclusion" ? [...pool.filter((point) => OWN.test(point.text)), ...pool.filter((point) => !OWN.test(point.text))] : pool;
    const points = ranked.slice(0, PER_SLIDE);
    // One future-work sentence is not a slide, but it can close the conclusion (many papers end "Conclusion and Future Work").
    if (points.length < (key === "future" ? 1 : 2)) continue;
    found.set(key, points);
    said.push(...points.map((point) => point.text));
  }
  const future = found.get("future");
  if (future?.length === 1) {
    found.delete("future");
    if (found.has("conclusion")) found.set("conclusion", [...found.get("conclusion")!, ...future]);
  }
  const titleOf = (topic: PaperTopic) => (topic.key === "conclusion" && future?.length === 1 ? "Conclusion and future work" : topic.title);

  let kept = TOPICS.filter((topic) => found.has(topic.key));
  // The paper's own figures: each shows the topic its caption names (method diagram → Approach, results table → Results).
  const figures = [...(document.figures ?? [])];
  const pictured = new Map<string, PdfFigure>();
  for (const key of ["approach", "result", "dataset", "background"]) {
    const topic = TOPICS.find((entry) => entry.key === key)!;
    // A table read into cells gets a native slide of its own; the picture of it is not needed.
    const figure = found.has(key) ? figures.find((entry) => !entry.table && topic.figure?.test(entry.caption)) : undefined;
    if (!figure) continue;
    pictured.set(key, figure);
    figures.splice(figures.indexOf(figure), 1);
  }
  // Results tables small enough to read as cells: a chart or a native table after the Results slide.
  let extras = figures.filter((figure) => figure.table && /\b(results?|performance|evaluation|accuracy|comparison|ablation)\b/i.test(figure.caption)).slice(0, 2);
  const dropped: string[] = [];
  if (!input.auto) {
    // Title and Q&A, plus an outline once the talk is long enough to need one.
    const room = (count: number) => count + 2 + (count + 3 >= 7 ? 1 : 0) <= Math.max(4, input.target);
    while (extras.length && !room(kept.length + extras.length)) extras = extras.slice(0, -1);
    const byValue = [...kept].sort((a, b) => a.popularity * a.coverage - b.popularity * b.coverage);
    while (kept.length > 1 && !room(kept.length)) {
      const weakest = byValue.shift()!;
      dropped.push(titleOf(weakest));
      kept = kept.filter((topic) => topic !== weakest);
    }
  }
  if (!kept.length) return null;

  const title = paperTitle || input.topic.trim() || document.filename;
  const slides: SlideDraft[] = [
    {
      key: "title",
      layout: "title",
      title,
      eyebrow: "Research paper",
      purpose: "Name the paper and its authors",
      content: { title, eyebrow: "Research paper", subtitle: authors || undefined, footnote: affiliations || document.filename },
      sources: [{ label: document.filename, kind: "document", locator: `${kept.length} topics drawn from the paper` }],
    },
  ];
  if (kept.length + extras.length + 3 >= 7) {
    const groups = unique(kept.map((topic) => topic.group), (group) => group);
    slides.push({
      key: "agenda",
      layout: "agenda",
      title: input.labels.agendaTitle,
      eyebrow: input.labels.agendaEyebrow,
      purpose: "Show the parts of the talk",
      content: {
        title: input.labels.agendaTitle,
        eyebrow: input.labels.agendaEyebrow,
        columns: groups.map((group) => ({ title: group, points: kept.filter((topic) => topic.group === group).map(titleOf) })),
      },
    });
  }
  for (const topic of kept) {
    const figure = pictured.get(topic.key);
    const wide = figure ? figure.width / figure.height >= WIDE_FIGURE : false;
    // A slide-wide figure leaves room for two points under it.
    const points = wide ? found.get(topic.key)!.slice(0, 2) : found.get(topic.key)!;
    const where = unique(points.map((point) => point.locator.split(" § ")[1] ?? ""), (value) => value).filter(Boolean);
    const sources: Reference[] = points.map((point) => ({ label: point.source, kind: "document", locator: point.locator }));
    if (figure) sources.push({ label: document.filename, kind: "document", locator: `${document.filename} ${figure.label} (p.${figure.page})` });
    const slideTitle = titleOf(topic);
    slides.push({
      key: `paper-${topic.key}`,
      layout: "bullets",
      title: slideTitle,
      eyebrow: topic.group,
      purpose: topic.purpose,
      content: {
        title: slideTitle,
        eyebrow: topic.group,
        bullets: points.map((point) => point.text),
        ...(figure ? { image: { dataUrl: figure.dataUrl, alt: figure.caption, caption: figure.caption, fit: "contain" as const, naturalWidth: figure.width, naturalHeight: figure.height } } : {}),
        footnote: figure ? `${figure.caption} Source: ${document.filename}` : `Source: ${document.filename}${where.length ? ` · ${where.join(", ")}` : ""}`,
      },
      sources,
    });
    if (topic.key === "result") extras.forEach((extra, index) => slides.push(tableSlide(extra, document.filename, index)!));
  }
  // No Results slide: the tables still show what the paper found, at the end of the talk.
  if (!kept.some((topic) => topic.key === "result")) extras.forEach((extra, index) => slides.push(tableSlide(extra, document.filename, index)!));
  slides.push({
    key: "qa",
    layout: "qa",
    title: input.labels.qaTitle,
    eyebrow: input.labels.qaEyebrow,
    purpose: "Invite questions",
    content: { title: input.labels.qaTitle, subtitle: "Thank you", footnote: title },
  });
  return { title, filename: document.filename, slides, topics: kept.map(titleOf), dropped };
}
