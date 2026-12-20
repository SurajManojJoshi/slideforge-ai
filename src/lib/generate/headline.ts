/**
 * A short card headline for an example taken from a source, so cards never read "Example 1 / Example 2".
 * Prefers the named actor ("Laxmi Bank", "State Bank of India"), then the sentence's subject ("Banking interfaces"),
 * then the opening words of the first clause. Pure string work: nothing is invented.
 */
const MONTHS = /^(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)$/i;
const OPENERS = /^(in|on|at|by|for|from|since|during|after|before|when|while|as|the|a|an|this|that|these|those|it|its|there|here|today|however|also|then|thus|yet|but|and|or|so|some|many|most|several|one|two|three|first|second|finally|recently|currently)$/i;
const LEAD_IN = /^(in practice|in short|for example|for instance|in general|in particular|in addition|at present|as a result|by contrast|in contrast|of course|in (19|20)\d{2}|in [a-z]+ (19|20)\d{2})[,:]?\s+/i;
/** A side clause or leading phrase before the main point: "Although all cells…, ", "In green plants, ". */
const CLAUSE_LEAD = /^(although|though|while|whereas|because|since|if|when|unless|as|in|on|at|for|with|by|after|before|during|unlike|despite|under|within|among)\b[^,]{0,90},\s+/i;
const FRAGMENT_START = /^(although|though|while|whereas|because|since|if|when|unless|as|in|on|at|for|with|by|after|before|during|unlike|despite|under|within|among|and|but|or|so|then|thus|whether)\b/i;
// Also adverbs and modals: "Organism's cells then" titled a step (2026-12-13).
// Also a reporting or stage verb and its adverb: "Newton's third law states" and "Process always begins" titled steps
// (2026-12-18).
const TRAILING_STOP = /\s+(a|an|the|of|in|on|at|to|for|with|and|or|by|from|is|are|was|were|be|been|has|have|had|its|their|which|that|then|also|now|often|usually|still|thus|only|can|could|may|might|will|would|must|should|states?|says?|said|notes?|explains?|shows?|begins?|starts?|always|never|first)$/i;

function properRun(text: string): string | null {
  const words = text.replace(/[“”"()]/g, " ").split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i].replace(/[,.;:!?]+$/, "");
    if (!/^\p{Lu}[\p{L}'’&.-]*$/u.test(word) || MONTHS.test(word) || OPENERS.test(word)) continue;
    const run = [word];
    // A name never runs across punctuation ("Scalability: Since…") or into an opener word.
    for (let j = i + 1; j < words.length && run.length < 5 && !/[,.;:!?]$/.test(words[i]); j += 1) {
      const next = words[j].replace(/[,.;:!?]+$/, "");
      if (/^\p{Lu}[\p{L}'’&.-]*$/u.test(next) && !MONTHS.test(next) && !OPENERS.test(next)) run.push(next);
      else if (/^(of|and|de|la|&)$/i.test(next) && /^\p{Lu}/u.test(words[j + 1] ?? "")) run.push(next);
      else break;
      if (/[,.;:!?]$/.test(words[j])) break;
    }
    // A single capitalised word at the very start is just the sentence's first word — unless an action follows it
    // ("Zain launched…", "Safaricom introduced…"), which makes it the actor.
    if (run.length === 1 && i === 0 && !/^(launched|founded|introduced|became|announced|opened|created|released|acquired|merged|started|began|signed|won|built|developed|unveiled|partnered|expanded)$/i.test(words[1] ?? "")) continue;
    if (run.join(" ").length >= 3) return run.join(" ");
  }
  return null;
}

/** The organisation, person or place a sentence is about ("Laxmi Bank Limited"), or null when it names none. */
export function namedActor(text: string): string | null {
  const run = properRun(text.replace(/\s+/g, " ").trim());
  // "OS-level" or "Cell-based" are descriptions, not names.
  return run && !/-\p{Ll}/u.test(run) ? run : null;
}

export function exampleHeadline(text: string, fallback: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  const named = properRun(clean);
  if (named && !/['’]s$/i.test(named)) return named;
  // "…specially adapted structures called leaves": the sentence names its example.
  const called = clean.match(/\b(?:called|known as|termed)\s+(?:the\s+)?(\p{L}[\p{L}-]{2,}(?:\s+\p{L}[\p{L}-]{2,})?)/iu)?.[1];
  if (called && !TRAILING_STOP.test(` ${called}`)) return called.charAt(0).toUpperCase() + called.slice(1);
  const body = clean.replace(LEAD_IN, "").replace(CLAUSE_LEAD, "");
  const subject = body.match(
    /^(.{3,48}?)\s+(is|are|was|were|has|have|had|can|will|became|remains|uses|use|allows|allow|lets|let|resembles|contains|contain|produces|produce|includes|include|shows|show|occurs|occur|takes|take|makes|make|forms|form|depends|depend|requires|require|provides|provide|creates|create|means|mean|leads|lead|helps|help|works|work|represents?|indicates?|refers?|describes?|consists?|involves?|denotes?|equals?|becomes?|plays?|gives?|moves?|stores?|keeps?|reflects?|causes?|affects?|reduces?|increases?|may|might|could|would|should|must)\b/i,
  )?.[1];
  const pronoun = /^(it|this|that|they|there|we|you|these|those)\b/i;
  let pick = subject && subject.split(/\s+/).length <= 5 && !pronoun.test(subject) ? subject : body.split(/[,;:—–(]/)[0].split(/\s+/).slice(0, 4).join(" ");
  if (pronoun.test(pick)) {
    // "It is too early in the service lifecycle…": the first pair of content words names the subject.
    const words = body.replace(/[^\p{L}\s-]/gu, " ").split(/\s+/).filter(Boolean);
    const content = (word: string) => word.length >= 4 && !OPENERS.test(word) && !/^(is|are|was|were|been|being|have|has|had|with|within|into|than|very|more|less|much|such|early|late|addressed)$/i.test(word);
    const at = words.findIndex((word, i) => content(word) && content(words[i + 1] ?? ""));
    pick = at >= 0 ? `${words[at]} ${words[at + 1]}` : "";
  }
  let headline = pick.replace(/[.,;:!?]+$/, "").replace(/^(the|a|an)\s+/i, "").trim();
  while (TRAILING_STOP.test(headline)) headline = headline.replace(TRAILING_STOP, "");
  // An owner without the thing owned ("Newton's") is half a label (2026-12-18).
  if (headline.length < 3 || FRAGMENT_START.test(headline) || /['’]s$/i.test(headline)) return fallback;
  return headline.charAt(0).toUpperCase() + headline.slice(1);
}
