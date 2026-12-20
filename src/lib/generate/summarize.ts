/**
 * Automatic summarisation + knowledge extraction (extractive, deterministic, offline).
 *
 * Turns long source text (uploads and optional Wikipedia research) into slide-sized material: a definition, ranked key
 * points, concepts per section, process steps, real examples, challenges, benefits and dated milestones. Every item keeps
 * the locator of the passage it came from, and nothing is paraphrased into a new claim: sentences are selected and
 * shortened (parentheticals, citation marks and trailing clauses removed), never invented.
 */
import type { SourceDocument } from "@/lib/generate/evidence";
import { findYear, isMeaningfulToken, normalizeForCompare, similarity, splitSentences, unique, wordCount } from "@/lib/text";
import { findEquation, type MathKnowledge } from "@/lib/generate/math";
import { meaningfulKeywords, tidyWebText } from "@/lib/generate/research";

export type KnowledgeItem = { text: string; locator: string; source: string };

export type KnowledgeBase = {
  definition: KnowledgeItem | null;
  keyPoints: KnowledgeItem[];
  /** One per section of the sources; `points`: more of that section's own sentences, for a slide of its own. */
  concepts: { title: string; text: string; locator: string; source: string; points?: string[] }[];
  steps: KnowledgeItem[];
  /** The section the steps were taken from, when the source really walks through a process (else the steps are loose). */
  processSection?: string;
  examples: KnowledgeItem[];
  challenges: KnowledgeItem[];
  benefits: KnowledgeItem[];
  /** What an event changed or left behind (its "Legacy", "Impact" or "Aftermath" section first). */
  significance: KnowledgeItem[];
  milestones: { period: string; year: number; text: string; locator: string; source: string; weight?: number }[];
  /** The kinds of the subject, from the source's own "Types" / "Approaches" section (empty when it has none). */
  types: { title: string; text: string | null; locator: string; source: string }[];
  /** Causes, from a "Causes" / "Background" section, or every section of an article that is itself about causes. */
  causes: { title: string; text: string | null; locator: string; source: string }[];
  /** Both sides of a comparison ("Agile vs waterfall"), each from its own article; set by the blueprint. */
  sides?: { name: string; points: string[]; locator: string; source: string }[];
  /** A subject that is a formula (a theorem, a law): its equation, proofs and uses; set by the blueprint. */
  math?: MathKnowledge | null;
  sources: string[];
  /** Number of usable items; drives the smart slide count. */
  richness: number;
};

const SKIP_SECTIONS = /^(see also|references|external links|further reading|notes|bibliography|sources|citations|gallery|footnotes|works cited|explanatory notes|literature)$/i;

export const CUES = {
  example: /\b(for example|for instance|e\.g\.|case stud(y|ies)|in practice|one example|a notable example|examples include|an example (of|is))\b/i,
  /**
   * "X is used in Y" and "such as" / "including" are used only when real examples run out: "Glucose is used in
   * respiration" and "Carbon dioxide is used in the light-independent reactions" were photosynthesis's "real-world
   * examples" (2026-12-13).
   */
  usage: /\b(is used (in|by|for)|are used (in|by|for)|is found in|are found in)\b/i,
  weakExample: /\b(such as|including)\b/i,
  /** Equations and formula lead-ins survive plain-text extraction as debris ("CO2carbondioxide + …", "… is."). */
  // Also a fraction whose numerator was a stripped formula: "improper fractions are 9/4, ⁠/3⁠, and 3/3" (2026-12-13).
  formula: /(→|⇌|\b[a-z]=[a-z]{2,}|\s[+=]\s|\b(is|are|as follows|given by|written as)\.$|:$|[a-z]{3,}[A-Z0-9]{2,}[a-z]{3,}|(?:^|[\s,(])[⁠​]*\/\d)/,
  // Not "however": it marks a contrast, not a problem ("However, the membrane may be tightly folded…" and "The French
  // legal system, however, was adopted" were challenges, 2026-12-13).
  challenge: /\b(challenges?|risks?|limitations?|concerns?|criticis\w*|drawbacks?|barriers?|threats?|disadvantages?|controvers\w*|difficult\w*|ethical|bias|shortage|lack of|inefficien\w*)\b/i,
  // "Why it matters": importance and contribution, not any sentence that happens to contain "use".
  benefit: /\b(important|essential|critical|vital|crucial|key role|major role|central role|responsible for|provides?|supports?|basis of|depends? on|dependent on|necessary for|enables?|benefits?|advantages?|improves?|sustains?|underpins?|widely (?:used|taught|adopted)|most popular|leading cause|accounts? for|affects? (?:people|millions|more than)|transformed how)\b/i,
  /** What an event left behind: why it still matters, not who played "a central role" in it. */
  significance: /\b(legac(?:y|ies)|influenc\w+|lasting|enduring|inspired|remains? (?:central|important|relevant|a)|considered|paved the way|led to|resulted in|abolish\w*|transform\w*|reshap\w*|destroyed|collapse[ds]?|turning point|fundamental|principles?|changed the|took the lives|killed|spread|modern|first (?:use|major|global))\b/i,
  // Explicit sequence language only; process verbs alone ("produces") made non-steps look like steps.
  step: /\b(first(ly)?|second(ly)?|third(ly)?|then|next|finally|steps?|stages?|phases?|begins? (with|by|when)|followed by|after (this|that|which)|in turn|subsequently|the (first|second|third|final|last) (step|stage|phase))\b/i,
  // "The French Revolution was a period of…": an event is defined in the past tense, and had no definition (2026-12-19).
  definition: /\b(is an?|is the|was an?|was the|are the|are an?|are (?:two|three|four|five|six|seven)|refers to|is (?:commonly |usually |often )?defined as|means|describes|represents an?|is a (term|process|method|field|branch|type))\b/i,
  // Also file paths and commands from technical documents ("npx tsx scripts/run.ts", "/api/system", "docs/A.md").
  // "may also mean / may refer to" is a disambiguation line ("Fraction may also mean: Fraction, a quotient of numbers", 2026-12-18).
  noise: /(\bISBN\b|\bdoi\b|retrieved|archived from|\bmay (?:also )?(?:mean|refer to)\b\s*:|https?:\/\/|\bpp?\.\s*\d|^\W*$|\bcite\b|\bWikipedia\b|(?:^|\s)\.{0,2}\/[\w.-]+\/|\b[\w-]+\.(?:md|tsx?|m?js|json|ya?ml|py|sh)\b|\b(?:npm|npx|pnpm|yarn|git|curl)\s+\w)/i,
  /**
   * Web page furniture read as prose: menus, buttons and boxes ("Educator Resources EPA provides…", "Alert Me When
   * Launched", "See the resources Learn more about…"), a list's labels run together ("…for several reasons: Primary
   * Production: It is…"), and a site's notice about its own content ("all content on this website is ©…").
   */
  webNoise: /\b(alert me|notify me|click here|read more|learn more|sign up now|subscribe (?:now|to our)|add to (?:cart|wishlist)|buy now|shop now|book (?:a|your) test ride|explore (?:upcoming|more|our|the latest)|see the resources|educator resources|privacy policy|terms of use|all rights reserved|this website|our website|on this site|written by qualified|(?:changed|added|new|deprecated) in version)\b|:\s*\p{Lu}[\p{L} ]{2,30}:\s|^\d+\)\s|\bwebsite is\b|\b(?:resource|guide|site)s? for (?:studying|learning|students|teachers|educators)\b|\bdeeper dive\b|\bmore worked examples\b|\byou(?:'ll|’ll| will| can)? (?:also )?(?:find|download|grab|access) (?:a|an|the|our|three|two|several|some|more|free)\b|\bevery purchase\b|\bdonat(?:e|ions?)\b|\b[\w-]+\.(?:com|org|net|io)\b|^by \p{L}+(?: \p{L}+)? (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w* \d|\[[\p{L} ]{3,30}\]/iu,
};
// The last five: a shop, a fund-raiser, a site's own name, a byline ("By Amogh Aug 31, 2026 All Bikes…" defined a scooter
// deck) and a template's blank ("[Company Name] recognizes…") (2026-12-19). Before them: a site describing itself
// ("Alpha History's French Revolution website is a comprehensive textbook-quality resource…" defined a deck's subject) or
// its next page ("For a deeper dive with more worked examples…", "You'll also find three general hybrid work policy
// templates…") (2026-12-18).

/**
 * A run of capitalised words is a menu, a list of article links or a headline, not a sentence: "How Electric Mobility
 * Is Reshaping India's Logistics and Delivery Ecosystem Traffic Challan Payment Guide" was a finding (2026-12-18).
 */
export function isTitleCaseRun(text: string): boolean {
  const words = text.match(/\p{L}[\p{L}'’-]*/gu) ?? [];
  return words.length >= 8 && words.filter((word) => /^\p{Lu}/u.test(word)).length / words.length >= 0.6;
}

/** Cut where a link, a list or a price was: "…themselves with the types of.", "…at an estimated price around Rs." */
const CUT_SHORT = /\b(?:of|by|the|and|or|an|than|from|Rs)\.$|\bRs\.\s+\p{L}/iu;

/** Page furniture, a document talking about itself, or a link list: never slide content. */
export function isFurniture(sentence: string): boolean {
  return CUES.noise.test(sentence) || CUES.webNoise.test(sentence) || SELF_REFERENCE.test(sentence) || isTitleCaseRun(sentence) || CUT_SHORT.test(sentence.trim());
}

/**
 * Shortens a sentence to slide length without changing what it claims: removes citation marks, parentheticals and
 * dash asides, then cuts at a clause boundary. Returns null when it cannot be shortened cleanly (it would need a cut
 * mid-phrase), so callers can prefer another sentence instead of showing a broken one.
 */
export function compressClean(sentence: string, maxWords = 24): string | null {
  let text = sentence
    .replace(/\[\s*(\d+|[a-z]|citation needed|note \d+)\s*\]/gi, "")
    // Parentheticals, one level of nesting; maths keeps its brackets ("(a + b)²": letters and an operator, no word).
    .replace(/\s*\((?:[^()]|\([^()]*\))*\)/g, (match) => (/\p{L}/u.test(match) && /[+−×·⋅=/^]|\s-\s/.test(match) && !/\p{L}{3,}/u.test(match) ? match : ""))
    .replace(/\s*[—–]\s*[^—–.]{1,80}?\s*[—–]\s*/g, " ") // "light energy—typically from sunlight—into" → "light energy into"
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
  text = text.replace(/^(however|moreover|furthermore|additionally|in addition|also|thus|therefore|hence|overall|in general|generally|today|currently),\s*/i, "");
  // A web page's own label: "Definition: Hybrid work refers to…" (2026-12-18).
  text = text.replace(/^(?:definition|meaning|overview|summary|in short)\s*:\s*(?=\p{Lu})/iu, "");
  // A pointer to a figure the slide does not show: "As shown in Algorithm 1, our training…" → "Our training…".
  text = text.replace(/^(?:as (?:shown|illustrated|depicted|seen|listed|described|reported|summari[sz]ed) in|according to (?:the \w+ (?:shown |reported |listed )?in)?)\s*(?:figure|fig\.|table|algorithm|section|eq(?:uation)?\.?|appendix)\s*[\dA-Z]+(?:\.\d+)?,\s*/i, "");
  if (wordCount(text) > maxWords) {
    // Participle tails (", allowing …", ", offering …") add detail to a claim that is complete without them.
    const boundaries = [";", " — ", " – ", ", which ", ", while ", ", whereas ", ", although ", ", but ", ", where ", ", as ", ", and ", ", then ", ", allowing ", ", enabling ", ", making ", ", offering ", ", including "];
    let cut: string | null = null;
    for (const boundary of boundaries) {
      const position = text.indexOf(boundary);
      if (position > 0) {
        const head = text.slice(0, position);
        // ", and" closing a list is not a clause: "during the design, development, and deployment" lost its last item
        // and ended on "the design, development" (2026-12-11).
        if (boundary === ", and " && /,\s*[^,\s]+(\s+[^,\s]+){0,3}$/.test(head)) continue;
        // A head that is only a side clause has lost its main clause: "Whether you telework, supervise teleworking
        // employees, or coordinate your agency's telework policy." (2026-12-13).
        if (SUBORDINATE.test(head) && !/,\s+(?:then\s+)?(?:the|a|an|it|its|they|their|we|you|this|these|that|those|there|he|she|[\p{Lu}\d])/u.test(head)) continue;
        // Nor may the cut end on a small word: "…should familiarize themselves with the types of." (2026-12-19).
        if (/\b(?:of|to|for|with|by|in|from|the|a|an|and|or)$/i.test(head)) continue;
        if (wordCount(head) >= 7 && wordCount(head) <= maxWords) {
          cut = head;
          break;
        }
      }
    }
    if (!cut) return null;
    text = cut;
  }
  text = text.replace(/[,;:\s]+$/, "");
  if (!text) return null;
  text = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?…]$/.test(text) ? text : `${text}.`;
}

/** Like compressClean, but always returns something (hard cut at a word limit as a last resort, marked with “…”). */
export function compressSentence(sentence: string, maxWords = 24): string {
  const clean = compressClean(sentence, maxWords);
  if (clean) return clean;
  const words = sentence.replace(/\s*\((?:[^()]|\([^()]*\))*\)/g, "").replace(/\[\s*\d+\s*\]/g, "").trim().split(/\s+/);
  const head = words.slice(0, maxWords).join(" ").replace(/[,;:—–-]+$/, "");
  return `${head.charAt(0).toUpperCase()}${head.slice(1)}…`;
}

/**
 * A sentence that only makes sense after the one before it ("He then undermined this…", "But by 1791…", "The next
 * three years…", a quotation followed by "the magazine added") cannot stand alone on a slide. Nor can a short lead-in
 * before a pronoun: "In 1950, he proposed the Turing test" opened a deck's timeline without saying who, and
 * "Phillips, it is a burden on the electricity grid" a business slide without saying what (2026-12-11).
 */
const NEEDS_CONTEXT =
  /^(?:["'“‘]|the (?:company|firm|event|book|author)(?:['’]s)?\b|(?:he|she|they|it|his|her|their|its|this|these|that|those|such|both|neither|another|the latter|the former|the next|the same|but|and|or|so|yet|still|then|later|thereafter|afterwards|finally|consequently|nevertheless|nonetheless|instead|meanwhile|similarly|likewise|by then|in response|at the same time|as a result|even so|in turn|after this|despite this|thus|hence|therefore)\b)|^[^,]{2,60},\s+(?:he|she|they|it|his|her|their|its)\b|^(?:when|after|before|while|as|once|until|since|because|although|though|if)\s+(?:he|she|they|his|her|their)\b|^(?:in|by|on|during|from)\s+[^,\s]+(?:\s+[^,\s]+)?\s+(?:he|she|they)\b|^(?:for|by|with|after|because of|from|through|unlike|like)\s+(?:that|this|these|those|such)\b|["'”’],? (?:he|she|they|the \w+) (?:added|said|wrote|noted|argued|claimed)\b|^(?!in (?:this|the present) (?:paper|work|study|article|thesis|report|review|survey|chapter)\b)[^,]{0,40}\b(?:this|these|those|such)\s+\w+[^,]{0,60},\s|^\w+(?:ed|ing) (?:with|by|on|to) (?:this|these|that|those)\b|\bin the event\.$/i;
// The last: a lead-in that points back ("Shaken by this challenge to his authority, the king agreed…", 2026-12-13).
/** Opens a clause that needs a main clause after it. */
const SUBORDINATE = /^(whether|if|when|whenever|while|although|though|even though|even if|because|since|unless|whereas|once|until)\b/i;
const SELF_REFERENCE =
  /\b(in this (unit|lesson|chapter|section|article|page|tutorial|video|post|guide|course|module)|(will|shall) be (discussed|explained|covered|described|introduced|presented|examined)|(we|you) will (discuss|learn|look|explore|cover|see|examine)|(below|above) (we|you)\b)|^(consider|imagine|suppose|let's|let us|recall|note that|notice that|as we (saw|have seen))\b|\b(below|above|following|preceding) (table|figure|list|chart|diagram|graph|image)s?\b|\b(table|figure|list|chart|diagram|graph|image|illustration)s? (below|above)\b|\b(the following|as follows)\W*$|\bbut (are )?not limited to\b|\b(focus|goal|aim|purpose|objective)s? of (this |the )?(lesson|unit|chapter|module|section|page|article|tutorial)\b|\b(lesson|unit|chapter|module) \d+\b|\b(is|are) (discussed|described|explained|covered|presented|examined) (below|later|separately|next|in detail|in (this|the following|the next) \w+)\b|^next,\s/i;
// The last three: a pointer to the source's own layout ("The below table that provides a comparison of the approaches.")
// or a list the slide does not show ("…topics include but are not limited to the following.") (2026-12-13).
/** Openers a step may have in a real process ("Then the water condenses…"), unlike other slide points. */
const SEQUENCE_OPENER = /^(?:then|next|finally|afterwards|later|thereafter|in turn)\b/i;

const SECOND_PERSON = /\byour\b(?! (?:organi[sz]ation|company|business|team)\b)|\b(you|yours|you['’](?:re|ll|ve)|we|our|let['’]s|don['’]t|haven['’]t)\b/i;
/**
 * A web "sentence" without one is a heading or a menu line: "Every upcoming electric scooter in India for 2026-27."
 * Nor is a word in a heading run into the text a verb: "Anti-Phishing Training Program Support Cybersecurity services
 * available to public safety agencies." (2026-12-19).
 */
export const hasVerb = (text: string) => {
  const body = text.replace(/^(?:\p{Lu}[\p{L}-]*\s+){4,}/u, "");
  return VERB.test(body) || /\p{L}{3,}ed\b/u.test(body);
};
export const VERB = /(?<!\bto )\b(?:is|are|was|were|has|have|had|can|could|may|might|will|would|must|should|does|do|did|becomes?|became|remains?|contains?|produces?|includes?|occurs?|takes?|took|makes?|made|forms?|depends?|requires?|provides?|creates?|means?|leads?|led|helps?|works?|represents?|describes?|consists?|involves?|plays?|gives?|gave|moves?|stores?|keeps?|reflects?|causes?|affects?|reduces?|increases?|improves?|supports?|uses?|began|begins?|ends?|results?|starts?|grew|grows?|rose|fell|threatens?|drives?|releases?|converts?|turns?|delivers?|offers?|allows?|lets?|enables?|brings?|brought|goes|comes?|came|saw|shows?|refers?|establish(?:es)?|protects?|ensures?|poses?|carr(?:y|ies)|appl(?:y|ies)|covers?|doubles?|accounts?|needs?|emphasi[sz]es?|stimulates?|played|ended|resulted|started|expresses|caused)\b/i;

/** `order`: across all sources; `position`: within its own source (a definition opens its source, not the first one). */
type Candidate = KnowledgeItem & { raw: string; score: number; order: number; position: number; section: string; clean: boolean; standalone: boolean; web: boolean };

/** Section headings that hold a source's own list of advantages, or of problems and risks. */
export const BENEFIT_SECTION = /^(benefits?|advantages?|strengths?|pros|positive (effects?|impacts?))\b/i;
export const CHALLENGE_SECTION = /\b(criticisms?|concerns?|challenges?|drawbacks?|disadvantages?|limitations?|risks?|problems|issues|controvers\w*|security|threats?|weaknesses|cons)\b/i;

export function sectionOf(locator: string): string {
  const match = locator.match(/§\s*(.+)$/);
  return match ? match[1].trim() : "";
}

/** "launching" → "launch", "volcanoes" → "volcano": one form for a topic word and the same word in a source. */
export const topicStem = (word: string) => (word.length > 4 ? word.replace(/(?:ing|es|s)$/, "") : word);

/**
 * Topic words the main article's title does not have: "india" and "launch" for "Launching an electric scooter in India"
 * read from "Electric motorcycles and scooters". They are what the person asked about beyond the general subject, so
 * facts naming them lead: that deck showed a racing medal and an Ohio patent instead of India (2026-12-19). Only words
 * the sources cover: "for a city council" names the room, and no article about solar power mentions it.
 */
export function focusWords(documents: SourceDocument[], keywords: string[]): string[] {
  const title = documents.find((document) => document.meta?.provider === "wikipedia")?.meta?.title;
  const named = typeof title === "string" ? normalizeForCompare(title) : "";
  if (!named) return [];
  const text = documents.map((document) => document.content).join("\n").toLowerCase();
  return meaningfulKeywords(keywords).map(topicStem).filter((stem) => stem.length > 3 && !named.includes(stem) && text.split(stem).length > 8);
}

function collect(documents: SourceDocument[], keywords: string[], focus = focusWords(documents, keywords)): Candidate[] {
  const out: Candidate[] = [];
  let order = 0;
  for (const document of documents) {
    // Web text is prose: a "sentence" without a full stop is a chunk cut mid-sentence ("In the time since Newton, new
    // insights") or a menu line. An uploaded file's bullets often have no full stop and stay.
    const web = document.meta?.sourceType === "web";
    // A web page found by search, not the encyclopedia article (both are "web" sources): it ranks behind the article.
    const page = web && document.meta?.provider !== "wikipedia";
    let position = 0;
    for (const chunk of document.chunks) {
      const section = sectionOf(chunk.locator);
      if (section && SKIP_SECTIONS.test(section)) continue;
      for (const raw of splitSentences(web ? tidyWebText(chunk.text) : chunk.text)) {
        // A list item's label run into its sentence: "Phishing Scams: Employees may fall victim to…" (2026-12-19).
        const sentence = web ? raw.replace(/^\p{Lu}[\p{L}-]*(?: [\p{L}-]+){0,3}:\s+(?=\p{Lu}[^:]{30,}$)/u, "") : raw;
        const words = wordCount(sentence);
        if (web && !/[.!?…]["'”’)\]]*$/.test(sentence.trim())) continue;
        // A question is not a fact ("To what extent did Napoleon's revival…?" filled a history slide from a study
        // guide), and on a web page neither is a call to action ("Find graphics… to support your … efforts") or a
        // heading ("Why security in healthcare facilities is essential…") (2026-12-13).
        if (/\?["'”’)]*$/.test(sentence.trim())) continue;
        // Nor a document talking about itself ("In this unit, the ways in which motion can be explained will be
        // discussed"), or setting up an example it finishes elsewhere ("Consider the motion of a car…") (2026-12-13).
        if (SELF_REFERENCE.test(sentence)) continue;
        if (web && /^(find|download|discover|join|visit|check out|get|explore|watch|register|contact|share|follow|request|click|learn|see|read|why|how to|what you need)\b/i.test(sentence.trim())) continue;
        // A readable equation ("if a² + b² = c², then …") is content; only formula debris is dropped.
        // A page that talks to its reader is advice or copy ("Take our 60-Second Risk Test today", "You only pay for…").
        if (page && (SECOND_PERSON.test(sentence) || !hasVerb(sentence) || /^(?:take|include|make|use|try|start|set|ensure|keep|avoid|consider|choose|create|build|add|address|work) (?:a|an|the|it|all|any|each|up|sure|on)\b/i.test(sentence.trim()))) continue;
        // A list the sentence only announces: "The principal challenges include: …".
        if (CUT_SHORT.test(sentence.trim()) || /\binclud(?:e|es|ing):\s/i.test(sentence)) continue;
        if (words < 6 || words > 70 || CUES.noise.test(sentence) || CUES.webNoise.test(sentence) || (CUES.formula.test(sentence.trim()) && !findEquation(sentence))) continue;
        // A sentence that ends on its verb lost its object to a formula: "…given by: P = 0.5 × ρ × A × v3 → electricity
        // output is." — the readable equation inside does not make it whole.
        if (/\b(is|are|was|were|as follows|given by|written as)\.$/i.test(sentence.trim())) continue;
        // A fraction whose numerator was a stripped formula ("improper fractions are 9/4, ⁠/3⁠, and 3/3"), even beside a
        // readable one; and a side clause with no main clause ("Whether you telework, supervise…, or coordinate…").
        if (/(?:^|[\s,(])[⁠​ ]*\/\d/.test(sentence)) continue;
        if (SUBORDINATE.test(sentence.trim()) && !/,\s+(?:then\s+)?(?:the|a|an|it|its|they|their|we|you|this|these|that|those|there|he|she|[\p{Lu}\d])/u.test(sentence)) continue;
        if (/^[\p{Lu}\s\d\W]+$/u.test(sentence) || isTitleCaseRun(sentence)) continue; // shouting headings, link lists, table debris
        const normalized = normalizeForCompare(sentence);
        const overlap = keywords.filter((keyword) => normalized.includes(keyword)).length;
        const sweetSpot = words >= 10 && words <= 28 ? 1.5 : 0;
        const early = Math.max(0, 3 - order / 25);
        // The lead / overview of an article or report is written as its own summary.
        const lead = !section || /^(overview|summary|introduction|abstract|executive summary)$/i.test(section) ? 2 : 0;
        const clean = compressClean(sentence);
        out.push({
          text: clean ?? compressSentence(sentence),
          raw: sentence,
          locator: chunk.locator,
          source: document.filename,
          // A sentence that cannot be shortened without a mid-phrase cut is a last resort.
          // A web page ranks behind an encyclopedia or the user's own file on a tie: "Newton's fourth law of motion" and
          // "The focus of Lesson 1…" came from study sites (2026-12-13).
          score: overlap * 2 + focus.filter((stem) => normalized.includes(stem)).length * 3 + sweetSpot + early + lead - (clean ? 0 : 6) - (page ? 1.5 : 0),
          web: page,
          order: order++,
          position: position++,
          section,
          clean: Boolean(clean),
          // Also once its connector is gone: "Overall, this creates a proton gradient…" is shown as "This creates…".
          standalone: !NEEDS_CONTEXT.test(sentence.trim()) && !NEEDS_CONTEXT.test(clean ?? ""),
        });
      }
    }
  }
  return out;
}

function pick(
  candidates: Candidate[],
  test: RegExp,
  limit: number,
  taken: Set<string>,
  options: { bonus?: (entry: Candidate) => number; exclude?: RegExp; keepSourceOrder?: boolean; allowSequence?: boolean; maxWords?: number } = {},
): KnowledgeItem[] {
  const chosen: (KnowledgeItem & { order: number })[] = [];
  // Steps have a larger box than bullets, so they may keep a longer sentence whole instead of losing it.
  const textOf = (entry: Candidate) => (options.maxWords ? compressClean(entry.raw, options.maxWords) : entry.clean ? entry.text : null);
  // The cue must be in what the slide shows, or open the sentence ("However, …" loses its connector): a "however" in a
  // clause the shortening cut made "The membrane may be tightly folded…" a challenge (2026-12-13).
  const cued = (entry: Candidate, text: string) => test.test(text) || test.test(entry.raw.trim().split(/\s+/).slice(0, 2).join(" "));
  const scored = candidates
    .map((entry) => ({ entry, text: textOf(entry) ?? "", score: entry.score + (options.bonus?.(entry) ?? 0) }))
    .filter(({ entry, text }) => text && (entry.standalone || (options.allowSequence && SEQUENCE_OPENER.test(entry.raw.trim()))) && cued(entry, text) && !(options.exclude?.test(entry.raw) ?? false))
    .sort((a, b) => b.score - a.score);
  for (const { entry, text } of scored) {
    if (chosen.length >= limit) break;
    const key = normalizeForCompare(text).slice(0, 80);
    // The same claim told twice opens the same way: "Remote work improves efficiency by reducing travel time…" and
    // "…by reducing or eliminating employees commute time" were two bullets of one slide (2026-12-18).
    const opening = normalizeForCompare(text).split(" ").slice(0, 6).join(" ");
    if (taken.has(key) || chosen.some((item) => similarity(item.text, text) > 0.7 || normalizeForCompare(item.text).startsWith(opening))) continue;
    taken.add(key);
    chosen.push({ text, locator: entry.locator, source: entry.source, order: entry.order });
  }
  // A process must be told in the order the source tells it, not in relevance order.
  if (options.keepSourceOrder) chosen.sort((a, b) => a.order - b.order);
  return chosen.map(({ text, locator, source }) => ({ text, locator, source }));
}

/** The last part of a section path: "Approaches › Supervised learning" → "Supervised learning". */
const leafHeading = (section: string) => section.split(" › ").pop() ?? section;
/** A heading as a card title: its last part without dates or subtitle ("Bosnian Crisis, 1908: Worsening…" → "Bosnian Crisis"). */
export function headingTitle(section: string): string {
  // A PDF's numbering and page numbers are not part of the heading: "13.6 Implementation 98" → "Implementation", and
  // "CHAPTER 13" names nothing (a cybersecurity deck's card and slide titles, 2026-12-13).
  // A trailing page number goes, a year stays for the rule below: "Estates-General of 1789" read "Estates-General of"
  // because this cut the year first (2026-12-18).
  let leaf = leafHeading(section).replace(/^\s*(?:chapter|section|part|unit)?\s*\d+(?:\.\d+)*\.?\s+(?=\p{L})/iu, "").replace(/(\p{L})\s+(?!(?:1[0-9]{3}|20[0-9]{2})$)\d{1,4}$/u, "$1").trim();
  if (!leaf || /^(?:chapter|section|part|unit|appendix)\s*[\dIVX]*$/i.test(leaf)) return "";
  // A part that only qualifies its parent keeps it: "Carbon concentrating mechanisms › On land" was the slide "On land".
  const parent = section.split(" › ").slice(-2, -1)[0];
  if (parent && /^(in|on|at|for|with|by|under|during|from|outside|inside|within|among|without)\s/i.test(leaf)) leaf = `${parent} ${leaf[0].toLowerCase()}${leaf.slice(1)}`;
  // A year that a heading needs stays: "Estates-General of 1789" lost it and read "Estates-General of" (2026-12-13).
  const undated = leaf.replace(/:\s.*$/, "").replace(/,?\s*\(?\b(1[0-9]{3}|20[0-9]{2})(\s*[–-]\s*\d{2,4})?\)?\s*$/, "").trim();
  const bare = (/\s(of|in|on|at|to|for|from|since|until|and|the)$/i.test(undated) ? leaf.replace(/:\s.*$/, "").trim() : undated) || leaf;
  if (bare.length <= 54) return bare;
  // Never end on a small word: "Cyanobacteria and the evolution of…" (2026-12-13).
  const cut = bare.slice(0, 54);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 24)).trim().replace(/(\s+(of|in|on|at|to|for|from|and|or|the|a|an|with|by))+$/i, "")}…`;
}
// Not "method" or "operation": in Python's article "Methods" are functions on objects, and its sentences became the
// steps of "How Python programming works" (2026-12-13).
const PROCESS_SECTION = /\b(mechanisms?|process(es)?|how it works|stages|steps|procedures?|cycle|phases|reactions?|pathways?|workflow)\b/i;
const TYPES_SECTION = /^(types|kinds|classifications?|categories|varieties|forms|approaches|variants|subtypes|branches|paradigms|classes)\b/i;
const CAUSES_SECTION = /^(causes|origins|background|contributing factors|factors|reasons|long-term causes|short-term causes)\b/i;
/** Catch-all parts ("Other types", "Historiography") are not one more type or cause. */
const OTHER_PART = /^(other\b|historiography|overview|summary|see also|lenin)/i;

/** Sentences that describe a stage of a process ("In the first stage…", "During the second stage…"). */
const STAGE_LANGUAGE = /\b(first|second|third|fourth|final|last|next) (stage|step|phase)\b|\b(during|in) the \w+ (stage|step|phase)\b|\b(then|finally|subsequently|afterwards)\b/i;
/** Sentences that merely talk about steps without describing one. */
// Nor a document's tour of itself: "The first four sections will introduce…" was step 1 of "How climate change works".
const META_STEPS = /\b(some|all|many|several|most) of the (steps|stages)\b|\b(not (yet |completely )?understood|unknown)\b|\b(this|the present) (paper|article|study|review|report|page|chapter)\b|\bsections?\s+\d|\b(first|following|next|remaining) (\w+ )?sections?\b|\bSect\.|\bwill (introduce|describe|discuss|present|review)\b/i;

export function buildKnowledge(documents: SourceDocument[], keywords: string[]): KnowledgeBase {
  const meaningful = keywords.filter((keyword) => isMeaningfulToken(keyword, 2));
  const focus = focusWords(documents, meaningful);
  const candidates = collect(documents, meaningful, focus);
  const taken = new Set<string>();

  // Definition: earliest sentence that names the subject and defines it ("X is a …").
  // It must stand alone ("It is an original implementation…" needs the sentence before it). A document's opening line
  // that starts with the subject's name ("SlideForge turns a topic … into a deck") defines it too.
  // The subject (the words before "is …") names the topic: "The Bhadla Solar Park … is the third largest" shares one
  // word with "solar energy in India" but defines a park, and opened that deck as its definition (audit 2026-12-11).
  // Singular or plural: "a fraction describes…" names the subject "fractions" (2026-12-13).
  const stems = meaningful.map(topicStem);
  const subjectHits = (text: string) => stems.filter((stem) => text.includes(stem)).length;
  const namesSubject = (raw: string) => subjectHits(normalizeForCompare(raw.slice(0, raw.search(CUES.definition)))) >= Math.min(2, meaningful.length);
  const defines = (entry: Candidate) => entry.standalone && CUES.definition.test(entry.raw) && !SUBORDINATE.test(entry.raw.trim()) && !/^for\b/i.test(entry.raw.trim()) && !(entry.web && SECOND_PERSON.test(entry.raw));
  // "Cloud computing is a technology that…" before "Cloud computing architecture refers to…" (2026-12-19).
  const exactness = (entry: Candidate) => {
    const before = entry.raw.slice(0, entry.raw.search(CUES.definition)).replace(/\([^)]*\)/g, " ").split(/,|\b(?:also |commonly |more commonly )*known as\b|\bor\b/i).filter((part) => !/^\s*(?:in|on|at|for|as|with|by)\b/i.test(part));
    const scores = before.map((part) => {
      const words = normalizeForCompare(part).split(" ").filter((word) => word && !/^(?:the|an?|of|in)$/.test(word));
      const named = stems.filter((stem) => words.some((word) => word.includes(stem))).length;
      return named >= Math.min(2, stems.length) ? named * 2 - (words.length - named) * 3 : -9;
    });
    return Math.max(...scores) - (entry.web ? 1 : 0);
  };
  const definitionCandidate =
    candidates
      .filter((entry) => entry.position < 60 && defines(entry) && !/\bis an? (?:new|privilege|win)\b/i.test(entry.raw) && exactness(entry) > 0)
      .sort((a, b) => exactness(b) - exactness(a) || a.order - b.order)[0] ??
    // Per source: with two articles read, the second one's opening definition sat at order 40 and lost to "A uniform
    // velocity means…" from the first (Newton's laws, 2026-12-13).
    candidates.find((entry) => defines(entry) && !entry.web && entry.position < 25 && namesSubject(entry.raw)) ??
    // An early "X means …" defines the subject only if X names part of it: "A uniform velocity means…" opened a
    // Newton's laws deck as its definition (2026-12-13).
    candidates.find((entry) => defines(entry) && entry.order < 8 && (!meaningful.length || subjectHits(normalizeForCompare(entry.raw.slice(0, entry.raw.search(CUES.definition)))) >= 1)) ??
    // An opening line that starts with the subject's name: with one word of a longer subject ("Revenue grew 12%…" for
    // "cloud migration revenue and churn review") it is a fact, not a definition (2026-12-13).
    // It says what the subject is or does: "Climate change has an increasingly large impact on the environment" opened
    // with the subject but defined nothing (2026-12-13).
    candidates.find((entry) => {
      if (entry.order >= 8) return false;
      const opening = normalizeForCompare(entry.raw).split(" ").slice(0, meaningful.length + 3).join(" ");
      const says = /^[^,]{0,60}?\b(is|are|refers?|means|describes?|includes?|represents?|denotes?|consists?|comprises?|covers?|turns?|converts?|lets?|allows?|enables?|helps?|uses?|provides?|offers?)\b/i.test(entry.raw);
      return says && stems.some((stem) => opening.startsWith(stem)) && subjectHits(opening) >= Math.min(2, meaningful.length);
    }) ??
    null;
  // Definitions may run a little longer than a bullet, but are still never cut mid-phrase when avoidable.
  const definition = definitionCandidate
    ? { text: compressClean(definitionCandidate.raw, 34) ?? compressClean(definitionCandidate.raw, 42) ?? compressSentence(definitionCandidate.raw, 34), locator: definitionCandidate.locator, source: definitionCandidate.source }
    : null;
  if (definition) taken.add(normalizeForCompare(definition.text).slice(0, 80));

  const strongExamples = pick(candidates, CUES.example, 6, taken);
  const usages = strongExamples.length >= 3 ? [] : pick(candidates, CUES.usage, 3 - strongExamples.length, taken);
  const found = [...strongExamples, ...usages];
  const examples = found.length >= 3 ? found : [...found, ...pick(candidates.filter((entry) => !entry.web), CUES.weakExample, 3 - found.length, taken)];
  // A section headed "Benefits" or "Criticism" is the source's own verdict: its sentences come first.
  // Within it, the ones that say so: "a majority of workers preferred a hybrid model" stood under "Challenges" (2026-12-19).
  const fromSection = (heading: RegExp, cue: RegExp, exclude?: RegExp, from = taken) => pick(candidates.filter((entry) => heading.test(entry.section)), /\S/, 3, from, { exclude, bonus: (entry) => (cue.test(entry.raw) ? 4 : 0) });
  const PRAISE = /\b(benefits?|advantages?|preferr?(?:ed|s)?|well-being|wellbeing|compelling)\b/i;
  const PROBLEM = /\b(challeng\w+|risks?|concerns?|problems?|issues?|threat\w*|inefficien\w*|flaws?|costly|expensive|loss(?:es)?|damag\w+|harm\w*|shortage|lack\w*|unable|cannot|fail\w*|limit\w*|difficult\w*|critici\w+|against|negative\w*|may not|reduced|slow\w*|expos\w+|disput\w+|controvers\w*|resist\w*|requires?|varies|compet\w+|need for)\b/i;
  // Advice is not a challenge: "Employees could be taught about common threats…" and "Organizations could also seek to
  // reduce the risk…" filled a cybersecurity deck's "Challenges and limitations" (2026-12-13).
  // Nor one that refers back to its paragraph: "Descartes knew about this controversy…", "…from this resemblance".
  const ADVICE = /\b(could|should|can|may) (also )?(be taught|seek|include|help)\b|\b(reduce|reduces|reducing|mitigat\w+|avoid|prevent|address\w*|overcome|tackle|counter)\b|\b(this|these|those) (controvers\w*|resemblance|problems?|issues?|debates?|criticisms?|approach\w*|views?|claims?|ideas?)\b/i;
  const OFF_ROLE = new RegExp(`${ADVICE.source}|${PRAISE.source}|\\b(?:essential|crucial|vital|solutions?)\\b`, "i");
  const challengeLead = fromSection(CHALLENGE_SECTION, CUES.challenge, OFF_ROLE).filter((item) => PROBLEM.test(item.text));
  const challenges = [...challengeLead, ...pick(candidates, CUES.challenge, 5 - challengeLead.length, taken, { exclude: OFF_ROLE })];
  const benefitLead = fromSection(BENEFIT_SECTION, CUES.benefit);
  // Why the subject matters is said about the subject: a sentence whose subject is the topic ("Photosynthesis plays a
  // critical role…") before one that only has a cue word ("Despite increases in overall prosperity, its benefits were…"
  // was why the French Revolution matters, 2026-12-18).
  // The first four words, and the whole subject: "The Intergovernmental Panel on Climate Change… spurred research" and
  // "Newton cited the work of Huygens… to support" only name it (2026-12-18).
  const leadsWithSubject = (entry: Candidate) => meaningful.length > 0 && subjectHits(normalizeForCompare(entry.raw).split(" ").slice(0, 4).join(" ")) >= Math.min(2, meaningful.length);
  // Not a negated one: "Not all wavelengths of light can support photosynthesis" was why it matters (2026-12-13).
  // Nor a concession: "Despite support from sections of the military, the revolt was easily crushed" (2026-12-18).
  // "The behaviour of volcanoes depends on several factors" is what it needs, not why it matters (2026-12-19).
  const needs = (entry: Candidate) => subjectHits(normalizeForCompare(entry.raw.split(/\bdepends? on\b/i)[0])) > 0 && /\bdepends? on\b/i.test(entry.raw);
  const benefits = [...benefitLead, ...pick(candidates.filter((entry) => !needs(entry)), CUES.benefit, 5 - benefitLead.length, taken, { exclude: /^(not|despite|in spite of|as of|there (?:is|are))\b|\b(?:flaws?|limitations?|drawbacks?|hypothesis)\b|\b(cannot|can't|not all|no longer|fails? to)\b|\b(1[0-9]{3}|20[0-9]{2})\b/i, bonus: (entry) => (leadsWithSubject(entry) ? 2.5 : subjectHits(normalizeForCompare(entry.raw)) ? 0 : -3) })];
  // What an event left behind, said about the event; kept apart from the other lists, which a non-event deck uses.
  const own = new Set(taken);
  const legacy = fromSection(/\b(legacy|influence|impacts?|significance|consequences?|aftermath|outcomes?|effects?|results?|historiography)\b/i, CUES.significance, undefined, own);
  const about = candidates.filter((entry) => !/\bmemorials?\b|\bhistoriography\b/i.test(entry.section + entry.raw) && subjectHits(normalizeForCompare(entry.raw).split(" ").slice(0, 6).join(" ")) >= 1);
  const significance = [...pick(about, CUES.significance, 4, own), ...legacy].slice(0, 5);
  // A process is described in one place: take the steps from the section with the most stage language, in order.
  // Dated sentences ("the first station opened in 1966") are history, not steps.
  const DATED = /\b(1[0-9]{3}|20[0-9]{2})\b/;
  // Counted per source: two articles each have an "Overview", and photosynthesis's steps mixed both (2026-12-13).
  const place = (entry: Candidate) => `${entry.source}§${entry.section}`;
  const stageCount = new Map<string, number>();
  for (const entry of candidates) {
    // A story about people ("then he dates…", "subsequently she…") is a plot, not the stages of a process.
    if (entry.clean && STAGE_LANGUAGE.test(entry.raw) && !DATED.test(entry.raw) && !/\b(he|she|his|her|him|we|our)\b|^if\b/i.test(entry.raw)) stageCount.set(place(entry), (stageCount.get(place(entry)) ?? 0) + 1);
  }
  // A section named for a process ("Mechanism", "Light-dependent reactions", "Life cycle") walks through one too.
  // Without either there are no steps: loose "then/finally" sentences from across a source are not a process.
  // Loose "then … subsequently" is how prose reads, not a process: Python's "Variables may subsequently be rebound…"
  // and "…then the zip_longest function…" became its steps. A section counts when it names a stage or step at least once.
  const STRONG_STAGE = /\b(first|second|third|fourth|final|last|next) (stage|step|phase)\b|\b(during|in) the \w+ (stage|step|phase)\b|\b(stage|step|phase) (one|two|three|\d)\b|\bbegins? (with|when|by)\b/i;
  const staged = new Set(candidates.filter((entry) => STRONG_STAGE.test(entry.raw)).map(place));
  const processPlace =
    [...stageCount.entries()].filter(([key, count]) => count >= 2 && staged.has(key)).sort((a, b) => b[1] - a[1])[0]?.[0] ??
    candidates.filter((entry) => !entry.web && PROCESS_SECTION.test(leafHeading(entry.section))).map(place)[0];
  const processSection = processPlace?.slice(processPlace.indexOf("§") + 1);
  // Not an author's own method ("We took the 150 most predictive words, then…": a climate paper's methods section) or
  // a rule with a condition ("If the input is an iterator, then…": library docs): neither is how the subject works.
  const inPlace = candidates.filter((entry) => place(entry) === processPlace && !/\b(we|our|us)\b|^if\b/i.test(entry.raw));
  // A process starts at its first stage: "…cells then metabolize the organic compounds" came before "In the first
  // stage…" and opened photosynthesis's steps with respiration (2026-12-13).
  const firstStage = inPlace.findIndex((entry) => /\b(first|initial) (stage|step|phase)\b|\bbegins? (with|when|by)\b/i.test(entry.raw));
  const stepPool = firstStage > 0 ? inPlace.slice(firstStage) : inPlace;
  const named = processPlace !== undefined && !stageCount.has(processPlace);
  const picked = pick(stepPool, named ? /\S/ : CUES.step, 4, taken, {
    bonus: (entry) => (STAGE_LANGUAGE.test(entry.raw) ? 3 : 0),
    exclude: new RegExp(`${META_STEPS.source}|${DATED.source}`, "i"),
    keepSourceOrder: true,
    allowSequence: true,
    maxWords: 34,
  });
  // A source that numbers its stages is followed by number, not by where a lead summary mentions them: photosynthesis's
  // lead names the Calvin cycle before "In the first stage…" (2026-12-13). Unnumbered lines then give way.
  const stageRank = (text: string) => {
    const ordinal = ["first|initial", "second", "third", "fourth", "fifth"].findIndex((word) => new RegExp(`\\b(${word}) (stage|step|phase)\\b`, "i").test(text));
    return ordinal >= 0 ? ordinal + 1 : /\bbegins? (with|when|by)\b/i.test(text) ? 0 : /\b(final|last) (stage|step|phase)\b|^finally\b/i.test(text) ? 9 : -1;
  };
  const numbered = picked.filter((step) => stageRank(step.text) >= 1 && stageRank(step.text) <= 5).length >= 2;
  const steps = numbered ? picked.filter((step) => stageRank(step.text) >= 0).sort((a, b) => stageRank(a.text) - stageRank(b.text)) : picked;

  // Key points: the highest-scoring remaining sentences, spread across sections rather than all from the lead.
  const keyPoints: KnowledgeItem[] = [];
  const perSection = new Map<string, number>();
  // A sentence about the subject itself first ("Many of the revolution's ideas are…"), as for why it matters.
  const keyScore = (entry: Candidate) => entry.score + (leadsWithSubject(entry) ? 1.5 : 0);
  for (const candidate of [...candidates].sort((a, b) => keyScore(b) - keyScore(a))) {
    if (keyPoints.length >= 10) break;
    if (!candidate.clean || !candidate.standalone) continue;
    const key = normalizeForCompare(candidate.text).slice(0, 80);
    if (taken.has(key) || keyPoints.some((item) => similarity(item.text, candidate.text) > 0.65)) continue;
    const used = perSection.get(candidate.section) ?? 0;
    if (used >= 3) continue;
    perSection.set(candidate.section, used + 1);
    taken.add(key);
    keyPoints.push({ text: candidate.text, locator: candidate.locator, source: candidate.source });
  }

  // Concepts: one per content section (Wikipedia sections, document headings), described by its best sentence.
  const concepts: KnowledgeBase["concepts"] = [];
  // An encyclopedia's or the user's own sections first: a study site's "Two Clauses and a Condition" became a slide
  // title in a Newton's laws deck (2026-12-13). Web sections fill in only when those run out.
  const sections = unique(
    // Not a section about other things: "Relationships to other fields › Statistics" was a machine learning slide.
    [...candidates.filter((entry) => !entry.web), ...candidates.filter((entry) => entry.web)].filter((entry) => entry.section && !/^(statistics|faqs?|frequently asked .*|.*\bat a glance|introduction (?:to|of) .*|key takeaways|conclusions?|illustration.*|quick facts|.*\?|history|etymology|overview|summary|introduction|relation(?:s|ships?)? (?:to|with) .*|see also|in (?:popular )?culture|in fiction|in literature|further reading)$/i.test(entry.section.split(" › ")[0])).map((entry) => entry.section),
    (value) => value.toLowerCase(),
  );
  // Enough for a long deck: a 20-slide request gets one slide per further section instead of stopping at 8 (2026-12-13).
  for (const section of sections) {
    if (concepts.length >= 16) break;
    // A web page's section must name the subject: a literature site's "Wordsworth" and "Coleridge" became slides of
    // "The French Revolution" (2026-12-13). An encyclopedia article's sections are all about its subject.
    const webOnly = candidates.every((entry) => entry.section !== section || entry.web);
    if (webOnly && !stems.some((stem) => normalizeForCompare(section).includes(stem))) continue;
    // Card text: the best sentence of the section that shortens cleanly to card length.
    // A card explains its heading in its own words: "For example, …" belongs on an examples slide, not here.
    const opensWithExample = (entry: Candidate) => /^for (example|instance)\b/i.test(entry.raw.trim());
    // The card answers its heading: a sentence of the section's own source naming what the heading names comes first.
    // Ranked by the deck's topic alone, "Differences by region" read "The thermal energy in the global climate system has
    // grown…" and "Battery swapping" read "P.E.T. also had a streamlined two-wheel seated motor scooter" (2026-12-18; the
    // query-per-item retrieval of Paper2Slides, MIT, without its LLM). A word of a generic heading ("Origin", "Causes")
    // names nothing: it matched "…that is the origin of all elements" from another page.
    // Prefix stems: "times" finds "time", "swapping" finds "swapped", "battery" finds "batteries".
    const headingStems = normalizeForCompare(headingTitle(section)).split(" ").filter((word) => word.length >= 4 && !TITLE_STOP.has(word) && !GENERIC_HEADING_WORD.test(word)).map((word) => word.slice(0, Math.max(4, word.length - 2)));
    const inSection = candidates.filter((entry) => entry.section === section && entry.standalone);
    const counts = new Map<string, number>();
    for (const entry of inSection) counts.set(entry.source, (counts.get(entry.source) ?? 0) + 1);
    const home = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const fit = (entry: Candidate) => {
      // "Microsoft is a partner in the event." was the card for "Public awareness campaigns" (2026-12-19).
      const stray = subjectHits(normalizeForCompare(entry.raw)) || headingStems.some((stem) => normalizeForCompare(entry.raw).includes(stem)) ? 0 : -3;
      if (entry.source !== home) return stray;
      const words = normalizeForCompare(entry.raw).split(" ");
      const hits = (list: string[]) => headingStems.filter((stem) => list.some((word) => word.startsWith(stem))).length;
      // A sentence that opens with the heading explains it ("The residence time of a reservoir… is the average time…");
      // one that mentions it in passing ("An alternative method to estimate residence times…") less so.
      return stray + Math.min(2, hits(words)) * 2.5 + (hits(words.slice(0, 4)) ? 1.5 : 0);
    };
    // Only a sentence that stands alone: "This is the process that water starts and ends in the water cycle" was a
    // card because it was its section's only candidate (2026-12-13). A section without one gets no card.
    const ranked = inSection.sort((a, b) => Number(!opensWithExample(b)) - Number(!opensWithExample(a)) || b.score + fit(b) - (a.score + fit(a)));
    let chosen: { entry: Candidate; text: string } | null = null;
    for (const entry of ranked) {
      const text = compressClean(entry.raw, 22);
      if (text) {
        chosen = { entry, text };
        break;
      }
    }
    // A heading that names a kind of section, not an idea ("Prerequisites" was a Newton's laws slide title, 2026-12-13).
    const title = headingTitle(section);
    if (!chosen || !title || /^(prerequisites?|notation|names?|nomenclature|terminology|vocabulary|definitions?|background|see also|description)$/i.test(title)) continue;
    // More of the section's own sentences, for a slide of its own: not "For example…", not a repeat of the card text.
    const points: string[] = [];
    for (const entry of ranked) {
      if (points.length >= 3 || entry === chosen.entry || opensWithExample(entry)) continue;
      const text = compressClean(entry.raw, 24);
      if (text && similarity(text, chosen.text) < 0.6 && !points.some((point) => similarity(point, text) > 0.6)) points.push(text);
    }
    concepts.push({ title, text: chosen.text, locator: chosen.entry.locator, source: chosen.entry.source, points });
  }

  // Types and causes come only from a section that is about them, so a "types" or "causes" slide never relabels
  // unrelated sections ("Data mining" is not a type of machine learning).
  const partsOf = (parent: RegExp, wholeArticle: boolean): KnowledgeBase["types"] => {
    const out: KnowledgeBase["types"] = [];
    for (const section of unique(candidates.map((entry) => entry.section), (value) => value)) {
      const path = section.split(" › ");
      if (path.length > 2) continue; // a part of a part ("Unsupervised learning › Dimensionality reduction") is not one more type
      const [top, leaf] = path;
      const inside = leaf ? parent.test(top) : wholeArticle && Boolean(top);
      if (!inside || OTHER_PART.test(leaf ?? top) || out.length >= 6 || !headingTitle(section)) continue;
      const own = candidates.filter((entry) => entry.section === section);
      const text = own.filter((entry) => entry.standalone).sort((a, b) => b.score - a.score).map((entry) => compressClean(entry.raw, 12)).find(Boolean) ?? null;
      out.push({ title: headingTitle(section), text, locator: own[0].locator, source: own[0].source });
    }
    return out.length >= 2 ? out : [];
  };
  const types = partsOf(TYPES_SECTION, false);
  const causes = partsOf(CAUSES_SECTION, documents.some((document) => /^(wikipedia — )?causes of\b/i.test(document.filename)));

  // Milestones: sentences that carry a year AND report something that happened (launched, founded, introduced…), earliest
  // first. "38% of the population as of 2011" or "surveys in 2012" are statistics, not history.
  // Past-tense event verbs only: "banking", "significant" or "developing countries" must not count as events.
  const EVENT = /\b(launched|founded|introduced|invented|established|created|developed|released|started|began|begun|opened|adopted|became|passed|signed|built|discovered|published|announced|acquired|merged|banned|approved|declared|won|ended|formed|elected|abolished|replaced|expanded|rolled out|unveiled|enacted|completed|deployed|coined|wrote|proposed|presented|popularized|popularised|used the term|tested|demonstrated|patented|commissioned|installed|recorded)\b/i;
  // "a body that had not met since 1614" names an old date, not the event's.
  const NOT_EVENT = /\b(as of|according to|survey\w*|data (is|are|was|were)|sourced from|estimated|forecast|projected|report(ed)? that|study|studies|since (1[0-9]{3}|20[0-9]{2})|until (1[0-9]{3}|20[0-9]{2}))\b/i;
  const milestones: KnowledgeBase["milestones"] = [];
  const years = [...(definitionCandidate?.raw.matchAll(/\b(1[0-9]{3}|20[0-9]{2})\b/g) ?? [])].map((match) => Number(match[1]));
  const TURN = /\b(?:began|started|broke out|ended|declared|signed|armistice|surrendered|abolished|executed|stormed|overthrew|overthrown|entered|invaded|assassinat\w+|seized|adopted|proclaimed|coup|independence|founded|defeated)\b/i;
  const span = years.length >= 2 && /\bwas an?\b/i.test(definitionCandidate!.raw) ? [Math.min(...years) - 1, Math.max(...years) + 1] : null;
  for (const candidate of candidates) {
    // A year, not a count: "provide 1000 free charging stations" must not become the year 1000.
    const found = findYear(candidate.raw);
    if (!found) continue;
    // In a History section every dated sentence is an event; elsewhere it must say what happened.
    const historySection = /\b(history|timeline|origins?|background|development|chronology|early years)\b/i.test(candidate.section);
    if ((!historySection && !EVENT.test(candidate.raw)) || NOT_EVENT.test(candidate.raw)) continue;
    const year = found.year;
    if (year > new Date().getFullYear() + 1 || (span && (year < span[0] || year > span[1]))) continue;
    if (!candidate.standalone) continue;
    if (focus.length && !focus.some((stem) => normalizeForCompare(candidate.raw).includes(stem))) continue;
    const text = compressClean(candidate.raw, 20);
    // The date stays in what the slide shows: "The practice of working at home has been documented for centuries" sat
    // under "1970s", the year its cut clause named (2026-12-13).
    if (!text || findYear(text)?.year !== year) continue;
    if (milestones.some((entry) => similarity(entry.text, text) > 0.6)) continue;
    const weight = (TURN.test(text) ? 2 : 0) + subjectHits(normalizeForCompare(text)) - (/^(?:some|many|when)\b|\bpamphlets?\b|\bit as\b/i.test(text) ? 2 : 0);
    const held = milestones.findIndex((entry) => entry.year === year);
    if (held >= 0 && (!span || (milestones[held].weight ?? 0) >= weight)) continue;
    milestones.splice(held >= 0 ? held : milestones.length, held >= 0 ? 1 : 0, { period: found.raw, year, text: text.replace(/^\d{4}s?:\s+(?=\p{Lu})/u, ""), locator: candidate.locator, source: candidate.source, weight });
  }
  milestones.sort((a, b) => a.year - b.year);
  // Kept evenly across the whole story: the first eight of AI's dated events all predate 1990, so "The evolution of AI"
  // stopped in 1967 (2026-12-11).
  const spread = span ? [...milestones].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0)).slice(0, 5).sort((a, b) => a.year - b.year) : milestones.length <= 8 ? milestones : Array.from({ length: 8 }, (_, i) => milestones[Math.round((i * (milestones.length - 1)) / 7)]);

  const sources = unique(documents.map((document) => document.filename), (value) => value);
  const richness = (definition ? 2 : 0) + keyPoints.length + concepts.length + examples.length + challenges.length + benefits.length + steps.length + Math.min(6, milestones.length);
  return { definition, keyPoints, concepts, steps, processSection, examples, challenges, benefits, significance, milestones: spread, types, causes, sources, richness };
}

const TITLE_STOP = new Set("what when where which with from into that this their about does more most".split(" "));
/** Heading words that name a kind of section, not its subject: they match sentences about anything. */
const GENERIC_HEADING_WORD = /^(causes?|origins?|types?|kinds?|effects?|uses?|usage|overview|history|background|features?|other|others|general|impacts?|roles?|process|processes|description|details?|basics|introduction|summary|notes?|aspects?|parts?|forms?|ways?|methods?|examples?)$/;
// A slide named for problems or gains finds sentences that say so without its exact word ("risks" on "Challenges").
const SYNONYMS: [RegExp, RegExp][] = [
  [/^(challenge|risk|problem|concern|limitation|danger)s?$/, CUES.challenge],
  [/^(benefit|advantage|opportunit(y|ie))s?$/, /\b(benefits?|advantages?|opportunit\w+|improv\w+|transform\w*|boost\w*)\b/i],
];

/**
 * Points for a slide nobody wrote (no AI key, or a slide added or renamed in the outline): the source sentences that
 * name the slide's own subject, best first, none already said elsewhere in the deck. Selected and shortened like
 * everything here, never written. "Benefits and opportunities" matches either word; "Deep learning" needs both.
 * Eight of fifteen slides of a no-key deck were a bare title before this (2026-12-11).
 */
export function pointsFor(documents: SourceDocument[], title: string, topic: string, said: string[], limit = 4): KnowledgeItem[] {
  const words = (text: string) => normalizeForCompare(text).split(" ").filter((word) => word.length > 3 && !TITLE_STOP.has(word));
  const topicWords = new Set(words(topic));
  const stem = (word: string) => (word.length > 5 ? word.replace(/(ies|es|s)$/, "") : word);
  const groups = title.split(/\s+(?:and|&|or|vs\.?)\s+|,\s*/i).map((part) => words(part).filter((word) => !topicWords.has(word))).filter((group) => group.length);
  if (!groups.length) return [];
  const hits = (word: string, text: string) => SYNONYMS.find(([name]) => name.test(word))?.[1].test(text) || new RegExp(`\\b${stem(word)}`, "i").test(text);
  const scored = collect(documents, [...topicWords])
    .filter((entry) => entry.standalone && !said.some((text) => similarity(text, entry.raw) > 0.6))
    .map((entry) => ({ entry, text: compressClean(entry.raw, 24) }))
    .map(({ entry, text }) => {
      // Matched on the words the slide will show: "healthcare" in a clause the shortening cuts put a sentence about
      // paralegals and fast-food cooks on "AI in healthcare" (2026-12-11).
      const group = text ? groups.find((group) => group.every((word) => hits(word, `${entry.section} ${text}`))) : undefined;
      const inSection = group ? group.filter((word) => hits(word, entry.section)).length : 0;
      return { entry, text: text ?? "", score: group ? entry.score + 4 * inSection + 2 * group.length : -1 };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
  const chosen: KnowledgeItem[] = [];
  for (const { entry, text } of scored) {
    if (chosen.length >= limit) break;
    if (chosen.some((item) => similarity(item.text, text) > 0.6)) continue;
    chosen.push({ text, locator: entry.locator, source: entry.source });
  }
  return chosen;
}

export type SlideTopic = { words: RegExp; section: RegExp; question: string };

/**
 * Topic-aware retrieval after Li et al., "Towards Topic-Aware Slide Generation for Academic Papers" (AAAI 2021): a slide
 * is about one topic, and its sentences may sit anywhere in the source, so each sentence is scored log-linearly on
 * features of that topic: its keywords in the sentence, the topic named by the section heading, and how much of the
 * question the slide answers the sentence covers (the paper's QA feature, here by word overlap). Position has weight 0,
 * as the paper learned. The best K (1–3) that stand alone and score at least `minScore` are kept, in rank order.
 */
export function topicPoints(documents: SourceDocument[], topic: SlideTopic, keywords: string[], limit = 3, said: string[] = [], maxWords = 24, minScore = 1): KnowledgeItem[] {
  // Whole words, plural or not: "network" does not answer a question about "work".
  const stem = (word: string) => (word.length > 4 ? word.replace(/(es|s)$/, "") : word);
  const asked = normalizeForCompare(topic.question).split(" ").filter((word) => word.length > 3 && !TITLE_STOP.has(word)).map(stem);
  const scored = collect(documents, keywords)
    .map((entry) => ({ ...entry, text: compressClean(entry.raw, maxWords) ?? "" }))
    .filter((entry) => entry.text && entry.standalone && !said.some((text) => similarity(text, entry.raw) > 0.6))
    .map((entry) => {
      const words = new Set(normalizeForCompare(entry.raw).split(" ").map(stem));
      const phi = [Math.min(1, (entry.raw.match(new RegExp(topic.words.source, "gi"))?.length ?? 0) / 2), topic.section.test(leafHeading(entry.section)) || topic.section.test(entry.section) ? 1 : 0, asked.length ? asked.filter((word) => words.has(word)).length / asked.length : 0];
      return { entry, score: phi[0] + phi[1] + phi[2] };
    })
    .filter((item) => item.score >= minScore)
    .sort((a, b) => b.score - a.score || b.entry.score - a.entry.score);
  const chosen: KnowledgeItem[] = [];
  for (const { entry } of scored) {
    if (chosen.length >= limit) break;
    if (chosen.some((item) => similarity(item.text, entry.text) > 0.6)) continue;
    chosen.push({ text: entry.text, locator: entry.locator, source: entry.source });
  }
  return chosen;
}

/** Condenses a long passage into N slide-length points (used for "summarise this document" style requests). */
export function summarizeText(text: string, keywords: string[], max = 5): string[] {
  const knowledge = buildKnowledge(
    [{ filename: "text", content: text, chunks: [{ id: "c0", text, locator: "text", tokens: 0 }], numericSeries: [] }],
    keywords,
  );
  return unique([knowledge.definition, ...knowledge.keyPoints].filter(Boolean).map((item) => item!.text), (value) => value.toLowerCase()).slice(0, max);
}
