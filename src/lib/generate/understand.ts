/**
 * Context understanding: read the request before writing anything.
 *
 * Deterministic and inspectable (no model call). Answers four questions the storyline depends on:
 *  1. What is the subject, written the way a person would write it mid-sentence ("AI in modern healthcare",
 *     not "ai in modern healthcare")?
 *  2. Which knowledge domain does it belong to? Scored across all domains instead of "first regex wins", so a
 *     healthcare topic that mentions AI is framed as healthcare, with technology noted as the secondary lens.
 *  3. What kind of deck is it: explain a subject, pitch to investors, a technical design, or a business decision?
 *  4. Who is it for: students, teachers, business, investors, technical, or a general audience?
 */

export type AudienceStyle = "student" | "teacher" | "business" | "investor" | "technical" | "general";
export type DeckKind = "explainer" | "pitch" | "technical" | "decision";

export type TopicUnderstanding = {
  /** Topic stripped of request phrasing ("create a 10 slide deck on …"). */
  subject: string;
  /** Mid-sentence form with acronyms and proper nouns preserved. */
  phrase: string;
  /** Title form for the cover slide. */
  title: string;
  domain: string;
  domainLabel: string;
  secondaryDomain: string | null;
  /** Subject is grammatically plural ("volcanoes") — verbs in titles must agree. */
  plural: boolean;
  /** The angle asked for ("causes of …", "types of …", "how … works"), or null for the subject as a whole. */
  focus: SubjectFocus;
  /** Something that happened (a war, a revolution): told in time, with past-tense titles. */
  event: boolean;
  kind: DeckKind;
  style: AudienceStyle;
  /** Plain-language reasons, shown in the run log so the choices are never a black box. */
  reasons: string[];
};

/* ── Casing ─────────────────────────────────────────────────────────────── */

/** Unambiguous acronyms: safe to upper-case even when typed in lower case. ("it", "us", "who" are NOT here.) */
const ACRONYMS = new Set([
  "ai", "ml", "iot", "api", "apis", "ui", "ux", "hr", "ceo", "cfo", "cto", "coo", "cio", "cmo", "esg", "gdp", "seo", "sql",
  "vr", "xr", "nlp", "llm", "llms", "5g", "4g", "b2b", "b2c", "saas", "paas", "iaas", "erp", "crm", "kpi", "kpis", "okr",
  "okrs", "roi", "usa", "uk", "eu", "nasa", "dna", "rna", "hiv", "gpu", "gpus", "cpu", "cpus", "ehr", "emr", "icu", "nhs",
  "fda", "sme", "smes", "ipo", "gst", "upi", "isro", "iit", "nep", "pwa", "mvp", "tam", "sam", "som", "ev", "evs", "co2",
  "ghg", "sdg", "sdgs", "cad", "cnc", "plc", "scada", "nft", "nfts", "ar/vr", "html", "css", "aws", "gcp", "sap", "bpo",
  "fmcg", "msme", "msmes", "ngo", "ngos", "csr", "mri", "ct", "ecg", "ivf", "bmi", "ppe", "rbi", "sebi", "imf", "wto",
  "opec", "nato", "unesco", "unicef", "who's", "gdpr", "hipaa", "pci", "iso", "rpa", "bi", "etl", "cicd", "ci/cd", "llmops",
]);

/** Words with a fixed, non-trivial casing. */
const SPECIAL_CASE: Record<string, string> = {
  devops: "DevOps", mlops: "MLOps", devsecops: "DevSecOps", iphone: "iPhone", ipad: "iPad", javascript: "JavaScript",
  typescript: "TypeScript", github: "GitHub", gitlab: "GitLab", linkedin: "LinkedIn", youtube: "YouTube", chatgpt: "ChatGPT",
  openai: "OpenAI", covid: "COVID", "covid-19": "COVID-19", powerpoint: "PowerPoint", fintech: "fintech", edtech: "edtech",
  healthtech: "healthtech", "e-commerce": "e-commerce", ecommerce: "e-commerce", wifi: "Wi-Fi", "wi-fi": "Wi-Fi",
  postgresql: "PostgreSQL", mysql: "MySQL", nodejs: "Node.js", "node.js": "Node.js", nextjs: "Next.js", reactjs: "React",
};

/** Capitalised words that are proper nouns and must stay capitalised at the start of a mid-sentence phrase. */
const PROPER_START = new Set([
  "india", "china", "america", "american", "europe", "european", "africa", "african", "asia", "asian", "japan", "japanese",
  "germany", "german", "france", "french", "britain", "british", "england", "english", "russia", "russian", "brazil",
  "canada", "australia", "mexico", "indian", "chinese", "maharashtra", "mumbai", "delhi", "pune", "bengaluru", "bangalore",
  "london", "paris", "tokyo", "google", "microsoft", "amazon", "apple", "tesla", "meta", "netflix", "python", "java",
  "excel", "mars", "earth", "jupiter", "saturn", "venus", "mercury", "moon", "sun", "world", "renaissance", "roman",
  "greek", "egyptian", "mughal", "gandhi", "shakespeare", "einstein", "newton", "darwin", "kubernetes", "linux", "windows",
  "android", "ios", "bitcoin", "ethereum", "blockchain", "hinduism", "buddhism", "islam", "christianity", "christmas",
  "diwali", "olympics", "himalayas", "amazonian", "pacific", "atlantic", "indus", "ganga", "nile", "monday", "january",
]);

function fixToken(token: string, lowerOtherwise: boolean): string {
  const match = token.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}][\p{L}\p{N}'’./&+-]*?)([^\p{L}\p{N}]*)$/u);
  if (!match) return token;
  const [, lead, core, tail] = match;
  const lower = core.toLowerCase();
  if (SPECIAL_CASE[lower]) return `${lead}${SPECIAL_CASE[lower]}${tail}`;
  if (ACRONYMS.has(lower)) return `${lead}${core.toUpperCase()}${tail}`;
  // Roman numerals typed in capitals ("World War I", "Henry VIII") keep them.
  if (/^(?:I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)$/.test(core)) return token;
  // Anything the user typed in capitals (2+ letters) is treated as an acronym they meant: "IT", "WHO", "US".
  if (core.length >= 2 && /\p{Lu}/u.test(core) && core === core.toUpperCase() && /\p{L}/u.test(core)) return token;
  // Internal capitals ("eBay", "McKinsey") are deliberate.
  if (/\p{Ll}\p{Lu}/u.test(core)) return token;
  return lowerOtherwise ? `${lead}${lower}${tail}` : token;
}

/** True when most longer words start with a capital: "Cloud Cost Optimisation Strategy". Capitals then carry no meaning. */
function isTitleCased(words: string[]): boolean {
  const significant = words.filter((word) => /^\p{L}{4,}/u.test(word));
  if (significant.length < 2) return false;
  const capped = significant.filter((word) => /^\p{Lu}/u.test(word)).length;
  return capped / significant.length >= 0.6;
}

/** Writes a subject the way it reads mid-sentence: acronyms upper-cased, ordinary words lower-cased, proper nouns kept. */
export function naturalPhrase(subject: string): string {
  const words = subject.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  if (!words.length) return subject;
  const titled = isTitleCased(words);
  return words
    .map((word, index) => {
      const bare = word.replace(/[^\p{L}\p{N}'’-]/gu, "").toLowerCase().replace(/['’]s$/, "");
      if (titled) {
        // Title Case input: keep proper nouns, lower-case the rest.
        if (PROPER_START.has(bare)) return fixToken(word, false);
        return fixToken(word, true);
      }
      if (index === 0) {
        // Sentence-case input: only the first word's capital is uninformative.
        if (PROPER_START.has(bare) || /['’]s$/i.test(word)) return fixToken(word, false);
        return fixToken(word, true);
      }
      return fixToken(word, false);
    })
    .join(" ");
}

const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to", "vs", "with", "from", "into", "per", "via"]);

/** Cover-slide title: Title Case that keeps acronyms and special casing intact. */
export function naturalTitle(subject: string): string {
  const phrase = naturalPhrase(subject);
  return phrase
    .split(" ")
    .map((word, index) => {
      const bare = word.toLowerCase();
      if (index > 0 && SMALL_WORDS.has(bare)) return bare;
      if (/\p{Lu}/u.test(word.slice(1)) || ACRONYMS.has(bare.replace(/[^\p{L}\p{N}/&-]/gu, ""))) return word; // acronym / special
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

/**
 * Whether a subject phrase is grammatically plural, judged on its head noun (the last word before the first
 * preposition): "electric vehicles in India" → plural; "photosynthesis", "physics", "AI in healthcare" → singular.
 */
export function isPluralPhrase(phrase: string): boolean {
  const words = phrase.trim().split(/\s+/);
  const preposition = words.findIndex((word, index) => index > 0 && /^(in|of|for|on|at|with|to|from|across|during|and|vs|versus)$/i.test(word));
  const head = (preposition > 0 ? words[preposition - 1] : words[words.length - 1] ?? "").replace(/[^\p{L}'’-]/gu, "");
  if (!head) return false;
  if (/^\p{Lu}{2,}s$/u.test(head)) return true; // "APIs", "KPIs"
  if (/\p{Lu}{2,}/u.test(head)) return false; // other acronyms ("AI", "ESG") read as singular subjects
  const lower = head.toLowerCase();
  if (/(ss|us|is|ics|news|series|species|ness|ous|ias)$/.test(lower)) return false;
  if (/^(diabetes|rabies|measles|mumps|herpes|scabies)$/.test(lower)) return false;
  if (/^(people|children|data|media|criteria|phenomena|men|women|mice|teeth|feet)$/.test(lower)) return true;
  return /[^s]s$/.test(lower) || /ies$/.test(lower) || /ves$/.test(lower);
}

/** Picks the verb form that agrees with the subject: agree(plural, "matters", "matter"). */
export const agree = (plural: boolean, singular: string, pluralForm: string) => (plural ? pluralForm : singular);

/* ── Brief: the subject vs. the details typed around it ─────────────────── */

export type BriefTone = "professional" | "executive" | "academic" | "technical" | "persuasive" | "educational";
export type Brief = { subject: string; audience?: string; purpose?: string; tone?: BriefTone; slides?: number };

/** People a deck can be for. "for hospitals" or "for a bakery" is part of the subject; "for hospital managers" is not. */
const AUDIENCE_WORDS =
  /\b(students?|pupils?|kids|children|learners|beginners|teachers?|educators?|parents|(class|grade|std\.?|standard)\s*\d+|(high|middle|primary|secondary)\s+schools?|college|university|undergrad\w*|freshers|managers?|executives?|leadership|leaders|board( of directors)?|directors?|ceos?|cfos?|ctos?|investors?|vcs|stakeholders?|clients?|engineers?|developers?|programmers?|designers?|doctors?|nurses?|clinicians|administrators?|staff|employees|team|colleagues|professionals|practitioners|newcomers|new hires|general (audience|public)|everyone|farmers|entrepreneurs|founders|marketers|(?:my|our|the|this)\s+(?:[a-z-]+\s+)?class(?:es|room)?)\b/i;
const TONE_WORDS: Record<string, BriefTone> = {
  formal: "professional", professional: "professional", serious: "professional", business: "executive", executive: "executive",
  academic: "academic", scholarly: "academic", technical: "technical", persuasive: "persuasive", convincing: "persuasive",
  educational: "educational", simple: "educational", friendly: "educational", fun: "educational", engaging: "educational", interactive: "educational", easy: "educational",
};
const SLIDES = /^(?:(?:in|with|use|using|make it|keep it|under|up to|less than|no more than|at most|max(?:imum)?|about|around|only|exactly)\s+)*(\d{1,2})\s*-?\s*(?:slides?|pages?)(?:\s+(?:long|max(?:imum)?|only|deck|presentation))?$/i;
// "make it fun and simple": any tone word in it ("simple"); "keep it short" is a tone-word clause, not the subject.
const TONE = /^(?:(?:in|with|use|using|keep|make)\s+(?:an?\s+|it\s+)?)?(\p{L}+)\s+tone$|^tone\s*[:-]?\s*(\p{L}+)$|^(?:keep|make) it\s+([\p{L}\s&,-]+)$/iu;
const AUDIENCE = /^(audience\s*[:-]|for|to|aimed at|targeting|targeted at)\s*(.+)$/i;
const FOCUS = /^(?:focus(?:ing|ed)?\s+on|with\s+(?:an?\s+)?(?:focus|emphasis)\s+on|emphasi[sz](?:e|es|ing)|highlight(?:s|ing)?|cover(?:s|ing)?|includ(?:e|es|ing)|explain(?:s|ing)?|(?:purpose|goal|aim|focus)\s*[:-]|to\s+(?:explain|teach|show|convince|persuade|inform|help|pitch|win|raise|secure)|add(?:ing)?\s+(?:an?\s+)?(?:examples?|images?|pictures?|photos?|diagrams?|charts?|data|statistics|quiz(?:zes)?|case stud(?:y|ies)|summary)|with\s+(?:some\s+|real\s+)?(?:examples?|images?|pictures?|photos?|diagrams?|charts?|data|statistics|an?\s+quiz|quizzes|case stud(?:y|ies)))\b/i;
/** A subject that would be nothing but a format word ("Pitch deck") keeps its tail: "Pitch deck for investors". */
const ONLY_FORMAT = /^(?:an?\s+)?(?:pitch|pitch deck|deck|presentation|slides?|lesson|lecture|talk|overview|plan|strategy|update|review|report)$/i;
/** The start of a request rather than a subject: "I need a deck", "make a ppt", "help me with a presentation". */
const REQUEST_HEAD = /\b(?:deck|ppt|pptx|powerpoint|presentation|slides?|lecture|lesson|talk)\b|^(?:i|we)\s+(?:need|want|would like)\b|^(?:make|create|build|prepare|generate|give me|help me)\b/i;
const capFirst = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

/** One detail clause ("for hospital managers", "10 slides", "formal tone", "focus on costs"), or null when it is subject. */
function readDetail(clause: string): Partial<Brief> | "tone-word" | null {
  const text = clause.trim().replace(/[.!?]+$/, "");
  const slides = text.match(SLIDES);
  if (slides) return { slides: Number(slides[1]) };
  const tone = text.match(TONE);
  if (tone) {
    const words = (tone[1] ?? tone[2] ?? tone[3] ?? "").toLowerCase().split(/[\s&,-]+/);
    // "keep it short" is not a tone; "keep it formal" is. Unknown "<word> tone" is still a detail, just not mapped.
    const word = words.find((entry) => TONE_WORDS[entry]);
    if (word) return { tone: TONE_WORDS[word] };
    return "tone-word";
  }
  const audience = text.match(AUDIENCE);
  if (audience && (/^audience/i.test(audience[1]) || AUDIENCE_WORDS.test(audience[2]))) return { audience: capFirst(audience[2].trim()) };
  if (FOCUS.test(text)) return { purpose: capFirst(text) };
  return null;
}

/**
 * Splits what was typed in the topic box into the subject (which becomes the cover title, the research query and the
 * subject phrase) and the details around it: audience, focus, tone and slide count. "AI in healthcare for hospital
 * managers, focus on cost savings, 10 slides" → subject "AI in healthcare". Clauses that are not details stay in
 * the subject ("Lions, tigers and bears"), and "for <a non-person>" stays too ("Software for hospitals").
 */
export function parseBrief(raw: string): Brief {
  const brief: Brief = { subject: "" };
  const take = (detail: Partial<Brief>) => {
    for (const [key, value] of Object.entries(detail)) if (value !== undefined && (brief as Record<string, unknown>)[key] === undefined) (brief as Record<string, unknown>)[key] = value;
  };
  // 1. Clauses after a separator: comma, semicolon, new line, spaced dash, or a new sentence.
  const parts = raw.trim().split(/(\s*(?:\n+|;|,|\s[–—-]\s)\s*|(?<=\p{Ll}{2}[.!?])\s+(?=\p{Lu}))/u);
  let subject = parts[0] ?? "";
  for (let i = 2; i < parts.length; i += 2) {
    const detail = readDetail(parts[i]);
    if (detail === "tone-word") continue;
    if (detail) take(detail);
    else if (parts[i].trim()) subject += `${parts[i - 1]}${parts[i]}`;
  }
  // 2. Details written inside the subject itself: "Photosynthesis for class 8 students in 8 slides".
  const cut = (pattern: RegExp, read: (match: RegExpMatchArray) => Partial<Brief> | null) => {
    const match = subject.match(pattern);
    if (!match || match.index === undefined) return;
    const rest = `${subject.slice(0, match.index)}${subject.slice(match.index + match[0].length)}`.replace(/\s+/g, " ").trim();
    const detail = read(match);
    if (!detail || rest.split(/\s+/).length < 1 || ONLY_FORMAT.test(rest.replace(/[.,;:!?]+$/, ""))) return;
    take(detail);
    subject = rest;
  };
  // An audience named before the subject: "I need a deck for investors about our scooter startup", "make a ppt for
  // class 8 on photosynthesis". The subject is what follows "about"/"on" (2026-12-13).
  const aimed = subject.match(/^(.*?)\s+(?:for|to)\s+((?:my |our |the |a )?[^,]{2,40}?)\s+(?:about|on|regarding|covering)\s+(.+)$/i);
  // "I want to teach my students about fractions": "to teach…" is a purpose, not "to <audience>".
  if (aimed && AUDIENCE_WORDS.test(aimed[2]) && !/^(?:teach|explain|tell|show|present|make|create|learn|help)\b/i.test(aimed[2]) && (!aimed[1].trim() || REQUEST_HEAD.test(aimed[1]))) {
    take({ audience: capFirst(aimed[2].trim()) });
    subject = `${aimed[1]} about ${aimed[3]}`;
  }
  cut(/\s+(?:in|with|using|under|up to)?\s*(\d{1,2})\s*-?\s*(?:slides?|pages?)\b/i, (m) => ({ slides: Number(m[1]) }));
  cut(/\s+(?:in|with|using)\s+(?:an?\s+)?(\p{L}+)\s+tone\b/iu, (m) => (TONE_WORDS[m[1].toLowerCase()] ? { tone: TONE_WORDS[m[1].toLowerCase()] } : {}));
  cut(/\s+(?:focus(?:ing|ed)?\s+on|with\s+(?:an?\s+)?(?:focus|emphasis)\s+on|emphasi[sz]ing|highlighting)\s+.+$/i, (m) => ({ purpose: capFirst(m[0].trim()) }));
  // The last "for": "Pitch for a recycling app for investors" is for investors, about the recycling app.
  cut(/\s+(?:for|aimed at|targeting)\s+((?:(?!\s(?:for|aimed at|targeting)\s).)+)$/i, (m) => (AUDIENCE_WORDS.test(m[1]) ? { audience: capFirst(m[1].trim()) } : null));
  // "Explain machine learning to beginners": "to" names the audience only after a verb of telling ("Road to
  // leadership" and "Introduction to programming" keep theirs).
  if (/^(?:\S+\s+){0,6}?(?:explain|teach|introduce|describe|present|pitch|sell|show)\b/i.test(subject)) cut(/\s+to\s+((?:my |our |the )?(?:[\p{L}\d-]+\s+){0,3}?[\p{L}\d-]+)$/iu, (m) => (AUDIENCE_WORDS.test(m[1]) ? { audience: capFirst(m[1].trim()) } : null));
  brief.subject = subject.replace(/[\s.,;:–—-]+$/, "").trim() || raw.trim();
  return brief;
}

/** Removes request phrasing ("Create a 10-slide presentation on …") and the details around it, and keeps the subject. */
export function stripRequest(raw: string): string {
  let topic = parseBrief(raw).subject.replace(/\s+/g, " ").replace(/[.?!]+$/, "");
  // Chat-style requests, typos included: "give me ppt on X", "giive me X", "X on topic giive me", "X ppt please".
  // "Give" needs "me" after it, so subjects such as "Show business" or "Give and take" are left alone.
  const GIVE_ME = String.raw`(?:gimme|(?:g+i+v+e*|send|show|get)\s+me)`;
  const FILLER = String.raw`(?:please|pls|plz|${GIVE_ME}|for\s+me)`;
  topic = topic.replace(new RegExp(String.raw`^(?:please\s+|pls\s+|plz\s+)?(?:can you\s+)?${GIVE_ME}\s+(?:(?:a|an)\s+)?(?:(?:ppt|pptx|powerpoint|presentation|deck|slides?)\s+)?(?:(?:on|about|of|for)\s+)?`, "i"), "");
  // "Topic: X", "On topic of X" (but "Topic modeling" is a subject).
  topic = topic.replace(/^(?:on\s+)?(?:the\s+)?topic\s*(?:[:-]|\s+(?:of|is))\s*/i, "");
  for (let pass = 0; pass < 3; pass += 1) {
    topic = topic
      // "X on topic give me", "X on this topic" ("Hot topic" stays: "topic" alone at the end is part of the subject).
      .replace(new RegExp(String.raw`\s+(?:on|about|as|for)\s+(?:this\s+|the\s+|that\s+|a\s+)?topic(?:\s+${FILLER})*\s*$`, "i"), "")
      .replace(new RegExp(String.raw`\s+(?:this\s+|the\s+|that\s+)?topic(?:\s+${FILLER})+\s*$`, "i"), "")
      .replace(new RegExp(String.raw`\s+${FILLER}\s*$`, "i"), "")
      .replace(/\s+(?:a\s+|an\s+)?(?:ppt|pptx|powerpoint)\s*$/i, "")
      .trim();
  }
  // A prompt, not a title: "i want presentation about the french revolutin for my history class", "Explain machine
  // learnig to beginners" and "help me with presentation on solar system planets" became cover titles and Wikipedia
  // queries word for word; the look-up failed and a 20-slide request came back with 4 slides (review 2026-12-13).
  // A creation verb goes only before what is made ("Make a ppt on…"): "Design thinking" and "Make in India" are subjects.
  const FORMAT = String.raw`(?:ppt|pptx|powerpoint|presentation|slide\s*deck|deck|slides?)`;
  const AUDIENCE_OBJECT = String.raw`(?:me|us|them|my students|the students|students|the class|my class|kids|children|beginners|learners)`;
  const LEADS = [
    /^(?:hi|hello|hey)\b[\s,!.]*/i,
    /^(?:please|pls|plz|kindly)\s+/i,
    /^(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+|pls\s+)?/i,
    /^(?:i|we)\s+(?:want|need|would like|wanna|have)\s+(?:to\s+)?/i,
    /^help\s+(?:me|us)\s+(?:to\s+)?(?:with\s+)?/i,
    new RegExp(String.raw`^(?:create|build|make|generate|prepare|draft|design|write|do|give|show|get)\s+(?:me\s+|us\s+)?(?=(?:a|an|the|my|our|some|\d+|${FORMAT}|lecture|lesson|talk|on|about)\b)`, "i"),
    new RegExp(String.raw`^(?:(?:a|an|the|my|our|some)\s+)?(?:\d+\s*-?\s*(?:slides?|pages?)\s+)?(?:(?:short|quick|simple|detailed|brief|good|nice|professional|interactive|engaging|informative|fun|complete|full)\s+)*${FORMAT}\s+(?:on|about|of|for|regarding|covering|explaining|to explain|that explains|which explains)\s+`, "i"),
    /^(?:a|an|the|my|our)\s+(?:lecture|lesson|talk|session|class)\s+(?:on|about|of|regarding|covering)\s+/i,
    new RegExp(String.raw`^(?:explain|describe|discuss|introduce)\s+(?:(?:to\s+)?${AUDIENCE_OBJECT}\s+)?(?:about\s+|on\s+)?`, "i"),
    new RegExp(String.raw`^(?:teach|tell|talk)\s+(?:(?:to\s+)?${AUDIENCE_OBJECT}\s+)?about\s+|^teach\s+${AUDIENCE_OBJECT}\s+`, "i"),
    /^(?:explaining|describing|discussing|introducing|teaching)\s+(?=(?:how|what|why|when|where|who|the|a|an|about)\b)(?:about\s+)?/i,
    /^(?:regarding|concerning|on the topic of)\s+/i,
    /^(?:our|my|your)\s+/i,
  ];
  for (let pass = 0; pass < 6; pass += 1) {
    const before = topic;
    for (const lead of LEADS) topic = topic.replace(lead, "");
    if (topic === before) break;
  }
  topic = topic.replace(/(?<!\bpitch)\s+(?:presentation|slide deck|slides)$/i, "");
  topic = topic.replace(/^(?:ppt|pptx|powerpoint)\s*(?:on|about|for|of)\s+/i, "");
  topic = topic.replace(/^\d+\s*[-–]?\s*(slides?|pages?)?\s*(briefing|presentation|deck|overview|talk|lecture|lesson)?\s*(on|about|for|of|covering)\s+/i, "");
  topic = topic.replace(/^\d+\s*[-–]?\s*(slides?|pages?)\s+/i, "");
  topic = topic.replace(/^(presentation|deck|slide deck|slides|lecture|lesson|talk)\s*(on|about|for|covering)\s+/i, "");
  topic = topic.replace(/^(an?\s+)?(investor\s+|startup\s+|sales\s+)?pitch(\s+deck)?\s+(for|on|about|of)\s+(an?\s+|the\s+|our\s+)?/i, "");
  // "SlideForge AI investor pitch", "Acme pitch deck": the deck type, not part of the subject ("Make a pitch deck" stays).
  topic = topic.replace(/(?<!\b(?:a|an|the|my|our|your))\s+(?:(?:investor|startup|seed|fundraising|vc)\s+(?:pitch(?:\s+deck)?|deck)|pitch\s+deck)$/i, "");
  topic = topic.replace(/\b(presentation|slide deck)\b\s*(on|about|for|covering)?\s*/gi, "");
  topic = topic.replace(/^\s*(on|about)\s+/i, "").trim();
  return topic.length > 2 ? topic : raw.trim();
}

/* ── Focus: what about the subject the deck is for ─────────────────────── */

/** The angle the person asked for: it picks the slide that leads and the diagram that says it best. */
export type SubjectFocus = "how" | "types" | "causes" | "effects" | "history" | "compare" | null;
/** "Agile vs waterfall", "Mitosis versus meiosis", "Solar compared with wind". */
const COMPARE = /^(.+?)\s+(?:vs\.?|versus|compared (?:to|with))\s+(.+)$/i;

const FOCUS_RULES: [SubjectFocus, RegExp][] = [
  ["how", /^how\s+(?:does\s+|do\s+)?(?:an?\s+)?(.+?)\s+works?$/i],
  ["types", /^(?:the\s+)?(?:main\s+|different\s+|major\s+)?(?:types|kinds|forms|categories|classes|classification)\s+of\s+(.+)$/i],
  ["causes", /^(?:the\s+)?(?:main\s+|root\s+)?(?:causes|reasons|origins)\s+(?:of|for|behind)\s+(.+)$/i],
  ["effects", /^(?:the\s+)?(?:main\s+)?(?:effects|consequences|aftermath)\s+of\s+(.+)$/i],
  // "Artificial intelligence and its impact on the future" is about AI: as a whole phrase it cut titles to "What is
  // artificial intelligence and its impact on the?" and found "Workplace impact of AI" on Wikipedia (2026-12-11).
  ["effects", /^(.+?)\s+and\s+(?:its|their)\s+(?:impacts?|effects?|influence|role)\s+(?:on|in)\s+.+$/i],
  ["history", /^(?:the\s+|a\s+(?:brief\s+|short\s+)?)?(?:history|evolution|timeline)\s+of\s+(.+)$/i],
  [null, /^(?:what\s+(?:is|are|was|were)|who\s+(?:is|was|were))\s+(.+?)\??$/i],
  // A claim is about its subject: "Mango is king of the fruits" made "What is mango is king of the fruits?" (2026-12-18).
  // Not an action ("AI is transforming healthcare") and not a question or a pronoun ("Why is…", "It is…").
  [null, /^(?!(?:why|how|what|who|when|where|which|it|this|that|there|here)\b)((?:[\p{L}'’-]+\s+){0,2}[\p{L}'’-]+)\s+(?:is|are)\s+(?:(?:the|an?)\s+\p{L}|(?!(?:not|being|used|made|called|known)\b|\p{L}{3,}(?:ing|ed)\b)\p{L}).*$/iu],
];

/** "How vaccines work" → { focus: "how", core: "vaccines" }; "Causes of World War I" → { focus: "causes", core: "World War I" }. */
export function subjectFocus(subject: string): { focus: SubjectFocus; core: string; sides?: [string, string] } {
  const text = subject.trim().replace(/[?.!]+$/, "");
  const pair = text.match(COMPARE);
  if (pair && pair[1].trim().length > 1 && pair[2].trim().length > 1) return { focus: "compare", core: text, sides: [pair[1].trim(), pair[2].trim()] };
  for (const [focus, pattern] of FOCUS_RULES) {
    const match = text.match(pattern);
    if (match && match[1].trim().length > 2) return { focus, core: match[1].trim() };
  }
  return { focus: null, core: text };
}

/**
 * What to look up: "How vaccines work" and "Types of machine learning" are explained by the subject's own article
 * ("Vaccine", "Machine learning"); "Causes of World War I" and "History of the Internet" often have an article of
 * their own, so they are searched as typed (the search falls back to the subject words when none matches).
 */
export function researchSubject(topic: string): string {
  const subject = stripRequest(topic);
  const { focus, core } = subjectFocus(subject);
  // An angle written after the subject ("X and its impact on …") is a lens on X: X's own article explains it.
  return focus === "how" || focus === "types" || focus === null || subject.toLowerCase().startsWith(core.toLowerCase()) ? core : subject;
}

/** Everything to look up: both sides of a comparison, otherwise the one subject. */
export function researchSubjects(topic: string): string[] {
  return subjectFocus(stripRequest(topic)).sides ?? [researchSubject(topic)];
}

/**
 * Shorter look-ups for a subject no article matches: the scope ("for retail banks"), the period ("Quarterly") and the
 * plan word ("strategy", "review") come off in turn, so "Cloud migration for retail banks" still finds "Cloud migration".
 * Two words at least: a single word ("financial") would find a page about something else.
 */
export function researchFallbacks(subject: string): string[] {
  const out: string[] = [];
  let value = subject.trim();
  for (const cut of [/\s+(?:for|at|across|within|among)\s+.+$/i, /^(?:quarterly|annual|monthly|weekly|q[1-4])\s+/i, /\s+(?:strateg(?:y|ies)|plans?|roadmap|review|proposal|programme|program|initiative|rollout|update|overview|business case|playbook|polic(?:y|ies)|guidelines?|framework|charter)$/i]) {
    value = value.replace(cut, "").trim();
    if (value.split(/\s+/).length >= 2 && value.toLowerCase() !== subject.trim().toLowerCase() && !out.includes(value)) out.push(value);
  }
  return out;
}

/** Subjects that happened (a war, a revolution, an empire's rise) are told as a story in time, not "how it works". */
const EVENT_WORDS = /\b(revolutions?|wars?|battles?|empires?|dynast(?:y|ies)|movements?|crisis|rebellions?|revolts?|uprisings?|independence|partition|massacres?|depression|reformation|renaissance|crusades?|invasions?|conquests?|treaty|siege|mutiny|holocaust|genocide|pandemic|epidemic|colonisation|colonization|unification|collapse|fall of|rise of|era|civil rights|cold war|gold rush|moon landing|expedition)\b/i;
/** Wikipedia sections that only an event's article has. */
const EVENT_SECTIONS = /^(background|causes|aftermath|legacy|course of the \w+|outbreak|prelude|consequences|casualties|timeline)$/i;

export function isEventSubject(core: string, headings: string[] = []): boolean {
  return EVENT_WORDS.test(core) || headings.filter((heading) => EVENT_SECTIONS.test(heading.trim())).length >= 2;
}

/**
 * Takes the casing of words from the researched article's title ("World War I", "French Revolution"), so a phrase
 * typed in Title Case is not flattened to "World war i". The article's first word is skipped: Wikipedia always
 * capitalises it ("Photosynthesis", "Water cycle").
 */
export function recaseFromTitle(phrase: string, articleTitle: string | undefined): string {
  if (!articleTitle) return phrase;
  const known = new Map(articleTitle.replace(/\s*\(.*\)$/, "").split(/\s+/).slice(1).map((word) => [word.toLowerCase(), word]));
  // "Solar Energy Corporation of India" is a company's name: it made "Why solar Energy in India matters" (2026-12-19).
  const typed = new Set(phrase.toLowerCase().split(" "));
  if ([...known].some(([lower, word]) => word !== lower && !typed.has(lower))) return phrase;
  return phrase
    .split(" ")
    .map((word) => known.get(word.toLowerCase()) ?? word)
    .join(" ");
}

/** Edit distance, for spotting a typo next to the article's own word. */
function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length];
}

/**
 * A misspelt subject takes the spelling of the article researched for it: "Cloud Computhing" becomes "Cloud
 * Computing". Only long words one or two letters away from an article word change, keeping their capital.
 */
export function respellFromTitle(text: string, articleTitle: string | undefined): string {
  if (!articleTitle) return text;
  const words = articleTitle.replace(/\s*\(.*\)$/, "").split(/\s+/).filter((word) => word.length >= 5);
  return text.replace(/\p{L}{5,}/gu, (word) => {
    const lower = word.toLowerCase();
    const match = words.find((candidate) => {
      const target = candidate.toLowerCase();
      // "vaccines" and "Vaccine" are the same word (a plural, not a typo).
      if (target === lower || target[0] !== lower[0] || lower.startsWith(target) || target.startsWith(lower)) return false;
      const distance = editDistance(lower, target);
      return distance > 0 && distance <= (lower.length >= 8 ? 2 : 1);
    });
    if (!match) return word;
    return word[0] === word[0].toUpperCase() ? match[0].toUpperCase() + match.slice(1) : match.toLowerCase();
  });
}

/**
 * A space typed one or two letters off ("Mango i sking of the fruits"), fixed from the words of the pages researched
 * for it: a pair is split again only when one of its words appears nowhere in them and both new words do ("is king").
 * Wikipedia's suggestion cannot do this: it offered "mango i skiing of the fruit" (2026-12-18).
 */
export function respellFromText(text: string, corpus: string, common: ReadonlySet<string> = new Set()): string {
  const found = new Set(corpus.toLowerCase().match(/\p{L}+/gu) ?? []);
  const known = (word: string) => found.has(word.toLowerCase()) || common.has(word.toLowerCase());
  const tokens = text.split(" ");
  for (let i = 0; i + 1 < tokens.length; i++) {
    const [a, b] = [tokens[i], tokens[i + 1]];
    if (!/^\p{L}+$/u.test(a) || !/^\p{L}+$/u.test(b) || (known(a) && known(b))) continue;
    const joined = a + b;
    for (const shift of [1, -1, 2, -2]) {
      const at = a.length + shift;
      if (at < 1 || at >= joined.length) continue;
      const [x, y] = [joined.slice(0, at), joined.slice(at)];
      if (known(x) && known(y) && (x.length > 1 || /^[ai]$/i.test(x)) && (y.length > 1 || /^[ai]$/i.test(y))) {
        // Each new word keeps the case its position had: "I Sking" → "Is King", "i sking" → "is king".
        const like = (word: string, typed: string) => (/^\p{Lu}/u.test(typed) ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : word.toLowerCase());
        tokens.splice(i, 2, like(x, a), like(y, b));
        break;
      }
    }
  }
  return tokens.join(" ");
}

/* ── Domain scoring ─────────────────────────────────────────────────────── */

type DomainRule = { key: string; label: string; terms: [RegExp, number][] };

const DOMAIN_RULES: DomainRule[] = [
  {
    key: "healthcare",
    label: "Healthcare & Life Sciences",
    terms: [
      [/\b(health ?care|healthcare|hospitals?|clinical|clinics?|patients?|medical|medicine|nursing|nurses?|doctors?|physicians?)\b/i, 3],
      [/\b(pharma\w*|diagnos\w+|disease\w*|telemedicine|telehealth|public health|mental health|vaccin\w+|surgery|therap\w+|epidemi\w+|pandemic|wellness|ehr|emr|icu|nhs)\b/i, 3],
      [/\b(care|treatment|drug|cancer|diabetes|cardio\w*|biotech\w*|genomics?)\b/i, 2],
    ],
  },
  {
    key: "sustainability",
    label: "Sustainability & Environment",
    terms: [
      [/\b(climate|sustainab\w+|carbon|emissions?|renewables?|net[- ]zero|esg|decarboni\w+|greenhouse|ghg)\b/i, 3],
      [/\b(environment\w*|pollution|recycl\w+|biodiversity|deforestation|solar|wind power|energy transition|circular economy|water scarcity|global warming)\b/i, 3],
      [/\b(energy|waste|green|ecolog\w+|conservation|ocean|forest)\b/i, 1],
    ],
  },
  {
    key: "technology",
    label: "Technology & Infrastructure",
    terms: [
      [/\b(servers?|infrastructure|infra|cloud|kubernetes|devops|data ?cent(er|re)s?|observability|microservices?|networks?|databases?|cyber ?security|apis?)\b/i, 3],
      [/\b(software|platforms?|architecture|engineering|it systems?|computing|digital transformation|automation|blockchain|iot|5g|saas)\b/i, 2],
      // "AI" alone is a lens on another domain more often than the domain itself.
      [/\b(ai|artificial intelligence|machine learning|ml|llms?|deep learning|neural networks?|generative ai|data science|algorithms?)\b/i, 1],
    ],
  },
  {
    key: "research",
    label: "Research & Academic",
    terms: [
      [/\b(research|thesis|dissertation|literature review|methodology|peer review|hypothes[ie]s|experiment\w*)\b/i, 3],
      [/\b(academic|university|study|scientific|paper|journal)\b/i, 2],
    ],
  },
  {
    key: "finance",
    label: "Finance & Performance",
    terms: [
      [/\b(finance|financial|revenue|margins?|budgets?|profit\w*|forecasts?|cash ?flow|capital|audit|p&l|ebitda|valuation)\b/i, 3],
      [/\b(investment|costs?|pricing|earnings|quarterly|fiscal|accounting|banking|stock market|inflation|economy|economics)\b/i, 2],
    ],
  },
  {
    key: "product",
    label: "Product & Growth",
    terms: [
      [/\b(product launch|go[- ]to[- ]market|startup|pitch|onboarding|funnel|activation|retention|growth hacking)\b/i, 3],
      [/\b(products?|market\w*|customers?|users?|brand\w*|launch|growth|sales|e-?commerce|advertising)\b/i, 2],
    ],
  },
  {
    key: "education",
    label: "Education & Learning",
    terms: [
      [/\b(education|teaching|pedagogy|curriculum|classroom|lesson plans?|e-?learning|edtech|learners?)\b/i, 3],
      [/\b(learning|training|course|students?|teachers?|school|assessment|skills?)\b/i, 2],
    ],
  },
  {
    key: "strategy",
    label: "Business Strategy",
    terms: [
      [/\b(strategy|strategic|transformation|operating model|roadmap|business plan|competitive advantage)\b/i, 3],
      [/\b(board|leadership|change management|organi[sz]ation\w*|management|governance|policy)\b/i, 2],
    ],
  },
];

export function scoreDomains(text: string): { key: string; label: string; score: number }[] {
  return DOMAIN_RULES.map((rule) => ({
    key: rule.key,
    label: rule.label,
    score: rule.terms.reduce((sum, [pattern, weight]) => sum + ((text.match(new RegExp(pattern.source, "gi")) ?? []).length > 0 ? weight : 0), 0),
  }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
}

/* ── Audience style + deck kind ─────────────────────────────────────────── */

const STYLE_RULES: { style: AudienceStyle; pattern: RegExp }[] = [
  { style: "teacher", pattern: /\b(teachers?|educators?|faculty|lecturers?|instructors?|trainers?|professors? (planning|teaching)|lesson)\b/i },
  { style: "student", pattern: /\b(students?|class \d+|grade \d+|std\.? ?\d+|pupils?|learners?|undergrad\w*|school|college|beginners?|kids|children|freshers?)\b/i },
  { style: "investor", pattern: /\b(investors?|vcs?|venture|angels?|funding|fundrais\w*|shareholders?|seed round|series [a-d])\b/i },
  { style: "technical", pattern: /\b(engineers?|developers?|technical|architects?|sre|devops|data scientists?|it team|programmers?)\b/i },
  { style: "business", pattern: /\b(board|executives?|leadership|management|ceo|cfo|cto|directors?|managers?|stakeholders?|clients?|committee|team leads?)\b/i },
];

const EXPLAINER_CUES = /\b(what is|what are|how does|how do|introduction to|intro to|basics of|fundamentals of|explain\w*|understanding|history of|overview of|types of|causes of|effects of|importance of|role of|benefits of|impact of|evolution of|principles of|concept of|lesson on|chapter)\b/i;
const DECISION_CUES = /\b(strategy|plan|roadmap|programme|program|projects?|initiative|review|proposal|investment|launch|transformation|migration|adoption|rollout|implementation|budget|quarterly|business case|approval|decision|optimi[sz]ation|modernisation|modernization|go-to-market|okrs?|forecast|audit|regression|performance)\b/i;
const PITCH_CUES = /\b(pitch|startup|fundrais\w*|seed|series [a-d]|investor deck|raise|venture)\b/i;
const TECHNICAL_CUES = /\b(architecture|system design|api design|implementation details?|technical deep dive|deep dive|internals|design review|infrastructure|pipeline|deployment)\b/i;

export function detectAudienceStyle(audience: string, topic = ""): AudienceStyle {
  for (const rule of STYLE_RULES) if (rule.pattern.test(audience)) return rule.style;
  // The topic can name the room too ("… for class 8 students").
  for (const rule of STYLE_RULES) if (rule.style !== "business" && rule.pattern.test(topic)) return rule.style;
  return "general";
}

export function understandTopic(input: { topic: string; audience?: string; purpose?: string; tone?: string; style?: AudienceStyle | "auto" | null }): TopicUnderstanding {
  const reasons: string[] = [];
  const subject = stripRequest(input.topic);
  const phrase = naturalPhrase(subject);
  const title = naturalTitle(subject);
  const audience = input.audience ?? "";
  const purpose = input.purpose ?? "";

  let style: AudienceStyle;
  if (input.style && input.style !== "auto") {
    style = input.style;
    reasons.push(`Audience style set to ${style} by the brief.`);
  } else {
    style = detectAudienceStyle(audience, input.topic);
    reasons.push(style === "general" ? `No specialist audience signal in “${audience || "the brief"}”, so a general register is used.` : `Audience “${audience}” reads as ${style}.`);
  }

  const scored = scoreDomains(`${subject} ${purpose}`);
  const top = scored[0];
  const second = scored[1] && scored[1].score >= 2 && scored[1].key !== top?.key ? scored[1] : null;
  const domain = top?.key ?? "generic";
  const domainLabel = top?.label ?? "General Programme";
  reasons.push(top ? `Subject framed as ${domainLabel}${second ? `, with ${second.label} as a secondary lens` : ""} (strongest topic signals).` : "No domain signal in the topic, so a general structure is used.");

  const text = `${input.topic} ${purpose}`;
  let kind: DeckKind;
  // Investors get a pitch unless the topic is a review/update/plan ("Q3 revenue and churn review" is reported, not pitched).
  if (PITCH_CUES.test(text) || (style === "investor" && !DECISION_CUES.test(input.topic))) {
    kind = "pitch";
  } else if (style === "student" || style === "teacher" || input.tone === "educational") {
    kind = "explainer";
  } else if ((EXPLAINER_CUES.test(input.topic) || COMPARE.test(subject)) && !DECISION_CUES.test(text)) {
    // "Agile vs waterfall" is explained side by side, not argued as a business decision.
    kind = "explainer";
  } else if (TECHNICAL_CUES.test(input.topic) || (style === "technical" && DECISION_CUES.test(text))) {
    // Engineers get the architecture deck for a system, a platform or a plan; a bare subject ("Cloud computing") is
    // still explained, with its real mechanism, to an engineering room.
    kind = "technical";
  } else if (DECISION_CUES.test(text)) {
    // Only a plan, review, migration, budget… is argued as a decision. A bare subject ("Cloud computing", "AI in
    // healthcare") is explained, even in a technology or finance domain and even for a business room.
    kind = "decision";
  } else {
    // A bare subject ("Photosynthesis", "The French Revolution") with no programme or decision words is something to explain.
    kind = "explainer";
  }
  reasons.push(
    {
      explainer: "Deck type: explain the subject (beginning → middle → end), not argue for a decision.",
      pitch: "Deck type: investor pitch (problem → solution → business → ask).",
      technical: "Deck type: technical design (context → architecture → how it works → trade-offs).",
      decision: "Deck type: business decision (context → response → evidence → ask).",
    }[kind],
  );

  const { focus, core } = subjectFocus(subject);
  return { subject, phrase, title, domain, domainLabel, secondaryDomain: second?.key ?? null, plural: isPluralPhrase(phrase), focus, event: isEventSubject(core), kind, style, reasons };
}

/* ── Smart slide count ──────────────────────────────────────────────────── */

export function recommendSlideCount(input: {
  style: AudienceStyle;
  kind: DeckKind;
  depth?: "basic" | "intermediate" | "expert";
  /** Count of usable knowledge items (definitions, concepts, examples, milestones…) from sources and research. */
  richness: number;
  documents: number;
  numericSeries: number;
}): { count: number; reason: string } {
  const base: Record<DeckKind, number> = { explainer: 10, pitch: 12, technical: 12, decision: 10 };
  let count = base[input.kind];
  const why: string[] = [`${base[input.kind]} slides is the usual length for a ${input.kind === "decision" ? "decision" : input.kind} deck`];
  if (input.depth === "basic") {
    count -= 2;
    why.push("−2 because basic depth favours fewer, simpler slides");
  } else if (input.depth === "expert") {
    count += 2;
    why.push("+2 for expert depth");
  }
  if (input.richness >= 24 || input.documents >= 3) {
    count += 2;
    why.push("+2 because the sources contain a lot of material");
  } else if (input.richness < 6 && input.documents === 0) {
    count -= 1;
    why.push("−1 because there is little source material to fill more slides honestly");
  }
  if (input.numericSeries >= 2) {
    count += 1;
    why.push("+1 for the measured data series");
  }
  const clamped = Math.max(6, Math.min(18, count));
  return { count: clamped, reason: `${why.join("; ")} → ${clamped} slides.` };
}
