/**
 * Common English words: SCOWL sizes 10–50 (about 60,000 words, no names), from the MIT-licensed wordlist-english
 * package; SCOWL's copyright notice ships in its Copyright file. Server only: the lists are ~0.7 MB, and
 * understand.ts, which uses them through respellFromText, is also loaded in the browser.
 */
import words10 from "wordlist-english/english-words-10.json";
import words20 from "wordlist-english/english-words-20.json";
import words35 from "wordlist-english/english-words-35.json";
import words40 from "wordlist-english/english-words-40.json";
import words50 from "wordlist-english/english-words-50.json";

let common: Set<string> | null = null;
export const commonWords = (): ReadonlySet<string> => (common ??= new Set([...words10, ...words20, ...words35, ...words40, ...words50]));
