/**
 * Formulas the way a teacher uses them, with no AI key: read from the source (MathML in Wikipedia's HTML, or
 * "a² + b² = c²" in any text), parsed into an expression, and solved for worked examples whose numbers are computed,
 * never invented. A Pythagorean-theorem deck had no formula, garbled proofs ("BC2+AC2=AB·BH") and "How it works" steps
 * named "A-K-L" (2026-12-11); topics that are mostly equations need rules of their own, not sentence picking
 * (Li et al., "Towards Topic-Aware Slide Generation for Academic Papers", AAAI 2021).
 */
import { DOMParser, type Element as XmlElement, type Node as XmlNode } from "@xmldom/xmldom";
import type { SourceDocument } from "@/lib/generate/evidence";
import { compressClean, headingTitle, sectionOf, topicPoints, type KnowledgeItem } from "@/lib/generate/summarize";
import { splitSentences, wordCount } from "@/lib/text";

/* ── MathML → readable text ─────────────────────────────────────────────── */

const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", "−": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", i: "ⁱ" };
const SUB: Record<string, string> = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋", "−": "₋", "=": "₌", "(": "₍", ")": "₎", a: "ₐ", e: "ₑ", o: "ₒ", x: "ₓ", i: "ᵢ", j: "ⱼ", k: "ₖ", n: "ₙ", m: "ₘ", r: "ᵣ", t: "ₜ" };
const OPERATOR = /^[=+−<>≤≥±≈≠→⇒∈×÷]$/;
const squash = (text: string) => text.replace(/\s+/g, " ").trim();
const script = (text: string, map: Record<string, string>, mark: string) => {
  const t = squash(text);
  if (t && [...t].every((ch) => map[ch])) return [...t].map((ch) => map[ch]).join("");
  return `${mark}${/^[\p{L}\p{N}]$/u.test(t) ? t : `(${t})`}`;
};
const group = (text: string) => (/^[\p{L}\p{N}.²³¹⁰⁴-⁹ⁿ]+$/u.test(text) || /^\(.*\)$/.test(text) ? text : `(${text})`);
const elements = (node: XmlNode) => Array.from(node.childNodes as unknown as ArrayLike<XmlNode>).filter((child) => child.nodeType === 1) as XmlElement[];

function walk(node: XmlNode | undefined): string {
  if (!node) return "";
  if (node.nodeType === 3) return node.nodeValue ?? "";
  if (node.nodeType !== 1) return "";
  const el = node as XmlElement;
  const kids = elements(el);
  const all = () => Array.from(el.childNodes as unknown as ArrayLike<XmlNode>).map(walk).join("");
  const text = () => (el.textContent ?? "").replace(/[⁡-⁣]/g, "");
  switch (el.localName) {
    case "annotation":
    case "annotation-xml":
      return "";
    case "mi":
    case "mn":
    case "mtext":
    case "ms":
      return text();
    case "mo": {
      const t = text().trim();
      if (!t) return "";
      if (t === "-") return " − ";
      return OPERATOR.test(t) ? ` ${t} ` : t === "," ? ", " : t;
    }
    case "mspace":
      return " ";
    case "msup":
      return `${walk(kids[0])}${script(walk(kids[1]), SUP, "^")}`;
    case "msub":
      return `${walk(kids[0])}${script(walk(kids[1]), SUB, "_")}`;
    case "msubsup":
      return `${walk(kids[0])}${script(walk(kids[1]), SUB, "_")}${script(walk(kids[2]), SUP, "^")}`;
    case "mfrac":
      return `${group(squash(walk(kids[0])))}/${group(squash(walk(kids[1])))}`;
    case "msqrt":
      return `√${group(squash(all()))}`;
    case "mroot":
      return `${script(walk(kids[1]), SUP, "^")}√${group(squash(walk(kids[0])))}`;
    case "mover":
    case "munder":
    case "munderover":
      return walk(kids[0]); // accents and limits: the symbol itself
    case "mtable":
      return kids.map((row) => squash(walk(row))).join("; ");
    case "mtr":
    case "mlabeledtr":
      return kids.map((cell) => squash(walk(cell))).join("  ");
    default:
      return all();
  }
}

/** Text content as Wikipedia's plain-text extract prints it: every token run together ("a2+b2=c2."). */
function plainOf(node: XmlNode): string {
  if (node.nodeType === 3) return node.nodeValue ?? "";
  if (node.nodeType !== 1 || /^annotation/.test((node as XmlElement).localName ?? "")) return "";
  return Array.from(node.childNodes as unknown as ArrayLike<XmlNode>).map(plainOf).join("");
}

/** Every <math> of an HTML fragment, in order: how the plain extract shows it, and how it reads ("a² + b² = c²."). */
export function mathFormulas(html: string): { plain: string; pretty: string }[] {
  const out: { plain: string; pretty: string }[] = [];
  for (const match of html.matchAll(/<math\b[\s\S]*?<\/math>/g)) {
    const doc = new DOMParser({ onError: () => undefined }).parseFromString(match[0].replace(/&nbsp;/g, " "), "text/xml");
    const root = doc.documentElement;
    if (!root) continue;
    const plain = plainOf(root as unknown as XmlNode).replace(/\s+/g, "");
    const pretty = squash(walk(root as unknown as XmlNode)).replace(/\s+([.,;])$/, "$1");
    if (plain) out.push({ plain, pretty });
  }
  return out;
}

/**
 * Puts the readable formulas back into a plain-text extract, in document order: "a2+b2=c2." becomes "a² + b² = c².".
 * Matched as a whole token, spaces ignored ("(a + b)2"); a formula that is not found is left alone.
 */
export function repairMath(extract: string, html: string): string {
  let out = "";
  let cursor = 0;
  for (const { plain, pretty } of mathFormulas(html)) {
    if (plain.length < 2 || plain === pretty.replace(/\s+/g, "")) continue;
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${[...plain].map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*")}(?![\\p{L}\\p{N}])`, "u");
    const found = pattern.exec(extract.slice(cursor));
    if (!found) continue;
    out += extract.slice(cursor, cursor + found.index) + pretty;
    cursor += found.index + found[0].length;
  }
  return out + extract.slice(cursor);
}

/* ── Expressions ────────────────────────────────────────────────────────── */

export type MathNode =
  | { k: "num"; v: number }
  | { k: "var"; n: string }
  | { k: "bin"; o: "+" | "-" | "*" | "/" | "^"; a: MathNode; b: MathNode }
  | { k: "neg"; a: MathNode }
  | { k: "sqrt"; a: MathNode };

export type Formula = { text: string; lhs: MathNode; rhs: MathNode; vars: string[] };

const SUP_DIGITS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

function tokenize(text: string): string[] | null {
  const tokens: string[] = [];
  for (let i = 0; i < text.length; ) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      i += 1;
    } else if (/[0-9]/.test(ch)) {
      const run = text.slice(i).match(/^[0-9]+(?:\.[0-9]+)?/)![0];
      tokens.push(run);
      i += run.length;
    } else if (SUP_DIGITS.includes(ch) || ch === "ⁿ") {
      let exp = "";
      while (i < text.length && (SUP_DIGITS.includes(text[i]) || text[i] === "ⁿ")) {
        exp += text[i] === "ⁿ" ? "n" : String(SUP_DIGITS.indexOf(text[i]));
        i += 1;
      }
      tokens.push("^", exp);
    } else if (/\p{L}/u.test(ch)) {
      tokens.push(ch);
      i += 1;
    } else {
      const map: Record<string, string> = { "√": "sqrt", "·": "*", "⋅": "*", "×": "*", "*": "*", "−": "-", "-": "-", "–": "-", "+": "+", "/": "/", "÷": "/", "^": "^", "(": "(", ")": ")" };
      if (!map[ch]) return null;
      tokens.push(map[ch]);
      i += 1;
    }
  }
  return tokens;
}

const isOperand = (token: string | undefined) => token !== undefined && (token === "(" || token === "sqrt" || /^[0-9.]+$/.test(token) || /^\p{L}$/u.test(token));

function parseSide(tokens: string[]): MathNode | null {
  let pos = 0;
  const atom = (): MathNode => {
    const token = tokens[pos++];
    if (token === "(") {
      const inner = expr(1);
      if (tokens[pos++] !== ")") throw new Error("unbalanced");
      return inner;
    }
    if (token === "sqrt") return { k: "sqrt", a: power() };
    if (token !== undefined && /^[0-9.]+$/.test(token)) return { k: "num", v: Number(token) };
    if (token !== undefined && /^\p{L}$/u.test(token)) return { k: "var", n: token };
    throw new Error("unexpected");
  };
  const power = (): MathNode => {
    const base = atom();
    if (tokens[pos] !== "^") return base;
    pos += 1;
    const exponent = tokens[pos] === "-" ? (pos++, { k: "neg", a: power() } as MathNode) : power();
    return { k: "bin", o: "^", a: base, b: exponent };
  };
  const unary = (): MathNode => {
    if (tokens[pos] === "-") return (pos++, { k: "neg", a: unary() });
    if (tokens[pos] === "+") return (pos++, unary());
    return power();
  };
  const expr = (min: number): MathNode => {
    let left = unary();
    for (;;) {
      const token = tokens[pos];
      const explicit = token === "+" || token === "-" || token === "*" || token === "/";
      // "2ab", "mc²": letters and numbers side by side multiply.
      const implicit = !explicit && isOperand(token);
      if (!explicit && !implicit) break;
      const prec = token === "+" || token === "-" ? 1 : 2;
      if (prec < min) break;
      if (explicit) pos += 1;
      const right = expr(prec + 1);
      left = { k: "bin", o: implicit ? "*" : (token as "+" | "-" | "*" | "/"), a: left, b: right };
    }
    return left;
  };
  try {
    const node = expr(1);
    return pos === tokens.length ? node : null;
  } catch {
    return null;
  }
}

function varsOf(node: MathNode, out: string[] = []): string[] {
  if (node.k === "var" && !out.includes(node.n)) out.push(node.n);
  if (node.k === "bin") {
    varsOf(node.a, out);
    varsOf(node.b, out);
  }
  if (node.k === "neg" || node.k === "sqrt") varsOf(node.a, out);
  return out;
}

/** "a² + b² = c²" → a formula with letters a, b, c; null for chains ("x = y = z"), words or anything not algebra. */
export function parseFormula(text: string): Formula | null {
  const clean = text.replace(/[.,;:]+$/, "").trim();
  const sides = clean.split("=");
  if (sides.length !== 2) return null;
  const [lhs, rhs] = sides.map((side) => {
    const tokens = tokenize(side);
    return tokens?.length ? parseSide(tokens) : null;
  });
  if (!lhs || !rhs) return null;
  const vars = varsOf(rhs, varsOf(lhs));
  if (vars.length < 2 || vars.length > 4) return null;
  return { text: clean, lhs, rhs, vars };
}

/** Two-letter words that are English, not a product of two letters ("is", "of"). */
const SHORT_WORDS = new Set("is it in on of or to as at an be by if we us so no do go up me my he".split(" "));

/** The equation written in a sentence ("… the Pythagorean equation: a² + b² = c²."), or null. */
export function findEquation(sentence: string): string | null {
  const pieces = sentence.split(/\s+/);
  const isMath = (piece: string) =>
    /^[\p{L}\p{N}²³¹⁰⁴-⁹ⁿ√()+\-−·×⋅/^=.,:;]+$/u.test(piece) && !/\p{L}{3,}/u.test(piece) && !SHORT_WORDS.has(piece.toLowerCase().replace(/[.,:;]+$/, ""));
  for (let at = pieces.findIndex((piece) => piece.includes("=")); at >= 0 && at < pieces.length; at = pieces.findIndex((piece, i) => i > at && piece.includes("="))) {
    if (!isMath(pieces[at])) continue;
    let i = at;
    let j = at;
    while (i > 0 && isMath(pieces[i - 1]) && !/[:;,.]$/.test(pieces[i - 1])) i -= 1;
    while (j < pieces.length - 1 && isMath(pieces[j + 1]) && !/[,;:.]$/.test(pieces[j])) j += 1;
    const text = pieces.slice(i, j + 1).join(" ").replace(/[.,;:]+$/, "");
    if (parseFormula(text)) return text;
  }
  return null;
}

export function evaluate(node: MathNode, env: Record<string, number>): number {
  switch (node.k) {
    case "num":
      return node.v;
    case "var":
      return env[node.n] ?? NaN;
    case "neg":
      return -evaluate(node.a, env);
    case "sqrt":
      return Math.sqrt(evaluate(node.a, env));
    case "bin": {
      const a = evaluate(node.a, env);
      const b = evaluate(node.b, env);
      return node.o === "+" ? a + b : node.o === "-" ? a - b : node.o === "*" ? a * b : node.o === "/" ? a / b : Math.pow(a, b);
    }
  }
}

/** The positive value of `target` that makes both sides equal, or null (searched from 0.000001 to 10 000). */
export function solveFor(formula: Formula, target: string, env: Record<string, number>): number | null {
  const gap = (x: number) => evaluate(formula.lhs, { ...env, [target]: x }) - evaluate(formula.rhs, { ...env, [target]: x });
  let lo = 1e-6;
  let fLo = gap(lo);
  for (let i = 1; i <= 600; i += 1) {
    const hi = 1e-6 * Math.pow(1e10, i / 600);
    const fHi = gap(hi);
    if (fHi === 0) return hi;
    if (Number.isFinite(fLo) && Number.isFinite(fHi) && Math.sign(fLo) !== Math.sign(fHi)) {
      let [a, b, fa] = [lo, hi, fLo];
      for (let k = 0; k < 200; k += 1) {
        const mid = (a + b) / 2;
        const fm = gap(mid);
        if (Math.sign(fm) === Math.sign(fa)) [a, fa] = [mid, fm];
        else b = mid;
      }
      return (a + b) / 2;
    }
    [lo, fLo] = [hi, fHi];
  }
  return null;
}

/* ── Printing ───────────────────────────────────────────────────────────── */

export const formatNumber = (value: number) => (Number.isInteger(value) ? String(value) : String(Math.round(value * 1000) / 1000));
const PREC = { "+": 1, "-": 1, "*": 2, "/": 2, "^": 3 } as const;
const precOf = (node: MathNode) => (node.k === "bin" ? PREC[node.o] : node.k === "neg" ? 2 : 4);

/** The expression as it reads on a slide, with known letters replaced by their values ("3² + 4²"). */
export function printMath(node: MathNode, env: Record<string, number> = {}): string {
  const inner = (child: MathNode, min: number) => (precOf(child) < min ? `(${printMath(child, env)})` : printMath(child, env));
  switch (node.k) {
    case "num":
      return formatNumber(node.v);
    case "var":
      return env[node.n] !== undefined ? formatNumber(env[node.n]) : node.n;
    case "neg":
      return `−${inner(node.a, 3)}`;
    case "sqrt":
      return `√${inner(node.a, 4)}`;
    case "bin": {
      if (node.o === "^") {
        const base = precOf(node.a) < 4 || (node.a.k === "num" && node.a.v < 0) ? `(${printMath(node.a, env)})` : printMath(node.a, env);
        const exp = printMath(node.b, env);
        return /^[0-9n]+$/.test(exp) ? `${base}${[...exp].map((ch) => SUP[ch]).join("")}` : `${base}^${group(exp)}`;
      }
      const a = inner(node.a, PREC[node.o]);
      const b = inner(node.b, PREC[node.o] + (node.o === "-" || node.o === "/" ? 1 : 0));
      if (node.o === "*") return /^[\p{L}(√]/u.test(b) && !/^[0-9]/.test(b) ? `${a}${b}` : `${a} × ${b}`;
      return node.o === "/" ? `${a}/${b}` : `${a} ${node.o === "+" ? "+" : "−"} ${b}`;
    }
  }
}

/* ── Worked examples ────────────────────────────────────────────────────── */

export type WorkedExample = { target: string; given: Record<string, number>; answer: number; question: string; steps: { title: string; detail: string }[] };

const contains = (node: MathNode, name: string): boolean =>
  node.k === "var" ? node.n === name : node.k === "bin" ? contains(node.a, name) || contains(node.b, name) : node.k === "neg" || node.k === "sqrt" ? contains(node.a, name) : false;

/** Top-level terms of a sum: a² + b² − c → [+a², +b², −c]. */
function termsOf(node: MathNode, sign = 1): { sign: number; node: MathNode }[] {
  if (node.k === "bin" && (node.o === "+" || node.o === "-")) return [...termsOf(node.a, sign), ...termsOf(node.b, node.o === "-" ? -sign : sign)];
  return [{ sign, node }];
}

const sumText = (terms: { sign: number; node: MathNode }[], env: Record<string, number>, show: (node: MathNode) => string) =>
  terms.map((term, i) => `${i ? (term.sign < 0 ? " − " : " + ") : term.sign < 0 ? "−" : ""}${show(term.node)}`).join("");

const listGiven = (given: Record<string, number>) => {
  const parts = Object.entries(given).map(([name, value]) => `${name} = ${formatNumber(value)}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
};

/** "c² = 3² + 4² = 9 + 16 = 25", with repeated links of the chain left out ("25 = 25"). */
const chain = (parts: string[]) => parts.filter((part, i) => part !== parts[i - 1]).join(" = ");

/**
 * The working for solving `target` with the given values, as a teacher writes it: the formula, the values put in, the
 * unknown term on its own ("a² = 13² − 5² = 169 − 25 = 144"), then the root. Generic for a sum of terms on each side;
 * anything else is solved numerically and shown as formula, values and answer.
 */
function stepsFor(formula: Formula, target: string, given: Record<string, number>, answer: number, meaning?: string): { title: string; detail: string }[] {
  const env = given;
  const steps = [
    { title: "Write the formula", detail: formula.text },
    { title: "Put in the values you know", detail: `${printMath(formula.lhs, env)} = ${printMath(formula.rhs, env)}` },
  ];
  const result = `${target} = ${formatNumber(answer)}${meaning ? `, so the ${meaning} is ${formatNumber(answer)}` : ""}`;
  const [targetSide, knownSide] = contains(formula.lhs, target) ? [formula.lhs, formula.rhs] : [formula.rhs, formula.lhs];
  const own = termsOf(targetSide);
  const withTarget = own.filter((term) => contains(term.node, target));
  if (contains(knownSide, target) || withTarget.length !== 1 || withTarget[0].sign < 0) return [...steps, { title: "Solve", detail: result }];
  const targetTerm = withTarget[0].node;
  const moved = own.filter((term) => !contains(term.node, target)).map((term) => ({ sign: -term.sign, node: term.node }));
  const terms = [...termsOf(knownSide), ...moved];
  const value = terms.reduce((sum, term) => sum + term.sign * evaluate(term.node, env), 0);
  const unknown = printMath(targetTerm);
  steps.push({
    title: moved.length ? `Get ${unknown} on its own` : `Work out ${unknown}`,
    detail: chain([unknown, sumText(terms, env, (node) => printMath(node, env)), sumText(terms, env, (node) => formatNumber(evaluate(node, env))), formatNumber(value)]),
  });
  if (targetTerm.k === "bin" && targetTerm.o === "^" && targetTerm.a.k === "var" && targetTerm.b.k === "num") {
    const n = targetTerm.b.v;
    const root = n === 2 ? "√" : n === 3 ? "∛" : `${[...String(n)].map((ch) => SUP[ch]).join("")}√`;
    steps.push({ title: n === 2 ? "Take the square root" : n === 3 ? "Take the cube root" : `Take the ${n}th root`, detail: `${target} = ${root}${formatNumber(value)} = ${result.slice(target.length + 3)}` });
  } else if (targetTerm.k !== "var") {
    steps.push({ title: `Solve for ${target}`, detail: result });
  } else {
    steps[steps.length - 1].detail += meaning ? `, so the ${meaning} is ${formatNumber(answer)}` : "";
  }
  return steps;
}

/** "a = 7, b = 24, c = 25: 7² + 24² = 625 and 25² = 625 ✓" — whether a set of values satisfies the formula, worked out. */
export function checkLine(formula: Formula, env: Record<string, number>): { text: string; holds: boolean } {
  const [l, r] = [evaluate(formula.lhs, env), evaluate(formula.rhs, env)];
  const holds = Math.abs(l - r) < 1e-9;
  const side = (node: MathNode, value: number) => chain([printMath(node, env), formatNumber(value)]);
  return { text: `${listGiven(env)}: ${side(formula.lhs, l)} ${holds ? "and" : "but"} ${side(formula.rhs, r)} ${holds ? "✓" : "✗"}`, holds };
}

const isMultiple = (values: number[], used: number[][]) =>
  used.some((set) => set.length === values.length && values.every((value, i) => value * set[0] === set[i] * values[0]));

/**
 * Worked examples with whole-number answers, each a new set of numbers (no 6-8-10 after 3-4-5): first solving for the
 * letter that stands alone (c in a² + b² = c²), then for the others in turn. Every answer is computed.
 */
export function workedExamples(formula: Formula, count: number, meanings: Record<string, string> = {}): WorkedExample[] {
  const alone = [formula.lhs, formula.rhs].find((side) => side.k === "var" || (side.k === "bin" && side.o === "^" && side.a.k === "var"));
  const first = alone ? varsOf(alone)[0] : formula.vars[formula.vars.length - 1];
  const order = [first, ...formula.vars.filter((name) => name !== first)];
  const used: number[][] = [];
  const out: WorkedExample[] = [];
  for (let round = 0; out.length < count && round < count; round += 1) {
    for (const target of order) {
      if (out.length >= count) break;
      const others = formula.vars.filter((name) => name !== target);
      const max = others.length <= 2 ? 30 : others.length === 3 ? 12 : 8;
      const combos: number[][] = [[]];
      for (let i = 0; i < others.length; i += 1) combos.splice(0, combos.length, ...combos.flatMap((combo) => Array.from({ length: max }, (_, v) => [...combo, v + 1])));
      combos.sort((a, b) => a.reduce((s, v) => s + v, 0) - b.reduce((s, v) => s + v, 0));
      for (const values of combos) {
        if (new Set(values).size < values.length) continue;
        const given = Object.fromEntries(others.map((name, i) => [name, values[i]]));
        const x = solveFor(formula, target, given);
        if (x === null) continue;
        const answer = Math.round(x);
        if (Math.abs(x - answer) > 1e-7 || answer < 1 || answer > 999 || values.includes(answer)) continue;
        const set = [...values, answer].sort((a, b) => a - b);
        if (isMultiple(set, used)) continue;
        used.push(set);
        const meaning = meanings[target];
        out.push({
          target,
          given,
          answer,
          question: `Find ${target}${meaning ? ` (the ${meaning})` : ""} when ${listGiven(given)}.`,
          steps: stepsFor(formula, target, given, answer, meaning),
        });
        break;
      }
    }
  }
  return out;
}

/* ── What the letters stand for ─────────────────────────────────────────── */

const LEAD_WORDS = /^(the|a|an|of|and|or|with|by|to|its|their|two|other|lengths?|length of the|sides? of)\s+/i;
const singular = (word: string) => word.replace(/ies$/, "y").replace(/([^s])s$/, "$1");

/**
 * What each letter means, from the sentences around the formula: "c represents the length of the hypotenuse", "the
 * hypotenuse c", "the sides a, b" (b, listed after a, means the same). Letters the source never names are left out.
 */
export function letterMeanings(context: string, vars: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [index, name] of vars.entries()) {
    const defined = context.match(new RegExp(`\\b${name}\\s+(?:is|represents|denotes|stands for|is the)\\s+(?:the\\s+)?([\\p{L} '-]{3,40}?)(?=[,;.]|\\s+and\\s|$)`, "u"));
    const named = context.match(new RegExp(`\\b(\\p{L}{3,}(?:\\s\\p{L}{3,})?)\\s+${name}(?![\\p{L}\\p{N}²³=])`, "u"));
    let meaning = defined?.[1] ?? named?.[1] ?? "";
    while (LEAD_WORDS.test(meaning)) meaning = meaning.replace(LEAD_WORDS, "");
    if (!meaning && index > 0 && new RegExp(`\\b${vars[index - 1]},\\s*${name}\\b`).test(context)) meaning = out[vars[index - 1]] ?? "";
    if (meaning && !/^(and|or|the|where|with|equation|formula|called)$/i.test(meaning)) out[name] = singular(meaning.trim().toLowerCase());
  }
  return out;
}

/* ── A subject that is a formula ────────────────────────────────────────── */

export type MathKnowledge = {
  /** The subject as the source writes it ("Pythagorean theorem"). */
  name: string;
  formula: Formula;
  /** What each letter stands for, from the source ("c" → "hypotenuse"). */
  meanings: Record<string, string>;
  /** The source's own gloss of a meaning: "hypotenuse" → "the side opposite the right angle". */
  glosses: Record<string, string>;
  /** "The Pythagorean theorem states that …", resolved from "It states that …". */
  statement: KnowledgeItem | null;
  /** Where the formula was found. */
  at: KnowledgeItem;
  /** Proofs in the source, each told in order: its reasoning and its equations. */
  proofs: { title: string; steps: string[]; locator: string; source: string }[];
  converse: KnowledgeItem[];
  uses: { title: string; text: string; locator: string; source: string }[];
  history: KnowledgeItem[];
};

/** Words that announce an equation: the formula is the subject's own only when the text says so. */
const ANNOUNCES = /\b(equation|formula|written as|expressed as|given by|states? that|stated as|law|identity|relation)\b/i;
/** Sentences that lean on a picture the slide does not have. */
const FIGURE_PHRASE = /,?\s*(?:as (?:shown|seen|illustrated|depicted)|shown|see)\s+(?:in|on|by)\s+(?:the\s+)?(?:[\w-]+\s+){0,4}?(?:figure|diagram|animation|image|picture|illustration)s?\b(?:\s+(?:above|below|on the (?:left|right)))?|,?\s*as shown\b|,\s*[^,.;:]*\b(?:in|on|from) the (?:figure|diagram|animation|image|picture)s?\b[^,.;:]*/gi;
const FIGURE = /\b(figures?|diagrams?|animations?|images?|pictures?|illustrations?|shading|shaded|colou?red|blue|green|red|yellow|left side|right side|top half|bottom half|lower part|upper part|rightmost|leftmost)\b/i;
/** Who gave which proof when, and what scholars think of it, is history, not the proof. */
const ASIDE = /\b(history|historians?|speculation|conjecture|commentary|attributed|credited|Euclid|Heath|Elements|century|centuries|BC|BCE|published|Einstein|Garfield|Bhaskara|Leonardo|underlying question|subject of)\b/;
/** A new argument starting inside the same section ends the current one. */
const NEXT_ARGUMENT = /^(a similar|another|in another|a second|alternatively|the (second|third|next)|similarly,)\b/i;
const CONNECTOR = /^(giving|gives|so|thus|hence|therefore|then|and|which gives|this gives|we get|or|that is)[,:]?$/i;
const singularHeading = (heading: string) => headingTitle(heading).replace(/\bproofs\b/i, "proof").replace(/^./, (ch) => ch.toUpperCase());

/** A line that is an equation and nothing else, chains included ("(b + a)² = c² + 4ab/2 = c² + 2ab,"). */
const isEquationLine = (line: string) =>
  line.includes("=") &&
  (line.match(/\p{L}{3,}/gu) ?? []).length <= 1 &&
  line.replace(/[.,;:]+$/, "").split(/[;,]\s*/).every((part) => part.split("=").every((side) => Boolean(tokenize(side)?.length)));
const tidyEquation = (line: string) => line.trim().replace(/[,;:]+$/, "").replace(/\s*,\s*$/, "");

/**
 * A proof told as a teacher writes it on the board: each line of reasoning in the source's order, the equations kept
 * whole, figure references dropped, and stopped where the result is reached or the next argument begins. Rules, not
 * sentence ranking: proofs are the "approach and result" parts of a source that extractive scoring handles badly
 * (Li et al., AAAI 2021).
 */
function proofSteps(text: string, result: string): { steps: string[]; equations: number; concludes: boolean } {
  const steps: { text: string; equation: boolean }[] = [];
  let equations = 0;
  let concludes = false;
  let lead = "";
  const flat = (value: string) => value.replace(/\s+/g, "");
  const CLAIMS_RESULT = /\b(demonstrates|proves|establishes|shows that|the (?:pythagorean )?theorem)\b/i;
  outer: for (const rawLine of text.split(/\n+/).map((line) => line.trim()).filter(Boolean)) {
    if (CONNECTOR.test(rawLine)) {
      lead = "So";
      continue;
    }
    if (isEquationLine(rawLine)) {
      const equation = tidyEquation(rawLine);
      const previous = steps[steps.length - 1];
      // "Summing these two equalities results in" + equation → one step.
      if (lead === "join" && previous) steps[steps.length - 1] = { text: `${previous.text.replace(/[.,:;]+$/, "")}: ${equation}`, equation: true };
      else steps.push({ text: lead === "So" ? `So ${equation}` : equation, equation: true });
      equations += 1;
      // Reached the result: "… = a² + b² = c²", a chain from one side to the other ("c² = … = a² + b²"), or an equation
      // the text itself calls the result ("which … demonstrates the Pythagorean theorem: BC² + AC² = AB²").
      const links = flat(equation).replace(/\.$/, "").split("=");
      const sides = flat(result).split("=");
      const claimed = lead === "join" && previous && CLAIMS_RESULT.test(previous.text);
      lead = "";
      if (claimed || flat(equation).includes(flat(result)) || (sides.includes(links[0]) && sides.includes(links[links.length - 1]) && links[0] !== links[links.length - 1])) {
        concludes = true;
        break;
      }
      continue;
    }
    for (const sentence of splitSentences(rawLine)) {
      const plain = sentence.replace(FIGURE_PHRASE, "").replace(/\s+([,.;:])/g, "$1").trim();
      if (steps.length && NEXT_ARGUMENT.test(plain)) break outer;
      if (FIGURE.test(plain) || ASIDE.test(plain)) {
        if (steps.length && equations) break outer;
        continue;
      }
      const words = wordCount(plain);
      const open = !/[.!?]$/.test(plain);
      const short = compressClean(plain, 30) ?? (words <= 32 ? plain : null);
      if (!short) continue;
      const capped = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
      // A lead-in to an equation ("…the same area as the larger square,") joins the equation when short enough.
      if (open && words <= 20) {
        steps.push({ text: capped(plain.replace(/[,;:]+$/, "")), equation: false });
        lead = "join";
        continue;
      }
      steps.push({ text: short, equation: false });
      lead = "";
      if (equations && flat(short).includes(flat(result))) {
        concludes = true;
        break outer;
      }
    }
    if (steps.length >= 10) break;
  }
  // Six lines fit a slide: the equations and the opening set-up stay, the longest asides go first.
  while (steps.length > 6) {
    const prose = steps.map((step, i) => ({ i, words: step.equation || i === 0 ? -1 : wordCount(step.text) })).sort((a, b) => b.words - a.words)[0];
    if (prose.words < 0) break;
    steps.splice(prose.i, 1);
  }
  return { steps: steps.slice(0, 6).map((step) => step.text), equations, concludes };
}

/**
 * Everything a formula subject needs, read from the source with no AI: the subject's equation (announced as such in the
 * opening of the source), what its letters mean, the statement in words, the proofs, the converse, its uses and its
 * history. Null when the subject is not a formula, so other subjects never get maths slides.
 */
export function mathKnowledge(documents: SourceDocument[], name: string, keywords: string[]): MathKnowledge | null {
  for (const document of documents) {
    const chunks = document.chunks;
    const lines = chunks.slice(0, 3).flatMap((chunk) => chunk.text.split(/\n+/).map((line) => ({ line: line.trim(), chunk })));
    let found: { formula: Formula; context: string; chunk: (typeof chunks)[number] } | null = null;
    const opening: string[] = [];
    for (const [i, { line, chunk }] of lines.entries()) {
      if (opening.length > 14) break;
      const sentences = splitSentences(line);
      opening.push(...sentences);
      for (const sentence of sentences) {
        const equation = findEquation(sentence);
        const formula = equation ? parseFormula(equation) : null;
        if (!formula) continue;
        const context = `${lines[i - 1]?.line ?? ""} ${sentence}`;
        if (ANNOUNCES.test(context) || ANNOUNCES.test(opening.slice(-2).join(" "))) {
          found = { formula, context: opening.join(" "), chunk };
          break;
        }
      }
      if (found) break;
    }
    if (!found) continue;
    const { formula, chunk } = found;
    const context = found.context;
    const meanings = letterMeanings(context, formula.vars);
    const glosses: Record<string, string> = {};
    for (const meaning of Object.values(meanings)) {
      const gloss = context.match(new RegExp(`\\b${meaning}s?\\s*\\(([^)]{6,70})\\)`, "i"));
      if (gloss) glosses[meaning] = gloss[1].trim();
    }
    const subject = new RegExp(`^(it|this|the theorem|the law|the formula|the rule)\\b`, "i");
    const stated = opening.find((sentence) => /\bstates? that\b/i.test(sentence));
    const statementText = stated ? compressClean(stated.replace(subject, `The ${name}`), 40) : null;
    const source = document.filename;
    const statement = statementText ? { text: statementText, locator: chunk.locator, source } : null;

    // Sections, in source order, with their full text (a proof spans paragraphs).
    const sections = new Map<string, { text: string; locator: string }>();
    for (const part of chunks) {
      const heading = sectionOf(part.locator);
      const entry = sections.get(heading);
      sections.set(heading, { text: `${entry ? `${entry.text}\n` : ""}${part.text}`, locator: entry?.locator ?? part.locator });
    }
    const leaf = (heading: string) => heading.split(" › ").pop() ?? heading;
    const proofs = [...sections.entries()]
      .filter(([heading]) => /\bproofs?\b/i.test(leaf(heading)) && !/\b(history|other proofs of the theorem)$/i.test(heading))
      .map(([heading, { text, locator }], order) => ({ heading, locator, order, ...proofSteps(text, formula.text) }))
      .filter((proof) => proof.steps.length >= 3 && proof.equations >= 1)
      // A complete argument with its equations first; then the source's order.
      .sort((a, b) => Number(b.concludes) - Number(a.concludes) || Math.min(b.equations, 3) - Math.min(a.equations, 3) || a.order - b.order)
      .slice(0, 3)
      .map((proof) => ({ title: singularHeading(proof.heading), steps: proof.steps.slice(0, 6), locator: proof.locator, source }));

    // The converse is stated as "if … then …"; sentences about its proof are not the converse.
    const converse = topicPoints([document], { words: /\bconverse\b|\bright angle\b|\bif\b[^.]*\bthen\b|\bif and only if\b/i, section: /^converse\b/i, question: `What does the converse of the ${name} say?` }, keywords, 2, [], 40).filter((item) => !/\bproo(f|ved)\b/i.test(item.text));
    const history = topicPoints([document], { words: /\b(ancient|tablet|babylonian|egyptian|greek|chinese|indian|mesopotamian|known|discovered|centur\w*|\d{3,4} BC)\b/i, section: /^(history|origins?|background)\b/i, question: `Where does the ${name} come from, and who first knew it?` }, keywords, 3);
    const USE_TOP = /^(consequences|applications?|uses|uses and applications|in practice)\b/i;
    // Notation a learner cannot read on a card (‖a × b‖, ∫, bold vectors) and sentences that lean on the one before.
    const HEAVY = /[‖∫∑∏∂∇]|[\u{1D400}-\u{1D7FF}]/u;
    const LEANS = /^(it|this|these|they|such|from (this|that)|it follows|thus|hence|so|then)\b/i;
    const named = (s: string) => keywords.some((keyword) => keyword.length > 3 && s.toLowerCase().includes(keyword));
    const uses = [...sections.entries()]
      .filter(([heading]) => heading.includes(" › ") && USE_TOP.test(heading.split(" › ")[0]))
      .map(([heading, { text, locator }]) => {
        const sentence = splitSentences(text.replace(/\n+/g, " "))
          .filter((s) => !FIGURE.test(s) && !LEANS.test(s) && !HEAVY.test(s))
          .map((s) => compressClean(s, 22))
          .find((s): s is string => Boolean(s));
        const useful = /\b(used|uses?|appl\w+|calculat\w*|distance|find|measur\w*|navigation|engineering|construction)\b/i;
        return { title: headingTitle(heading), text: sentence ?? "", locator, source, score: (sentence && named(sentence) ? 2 : 0) + (sentence && useful.test(sentence) ? 1 : 0) };
      })
      // A use the source ties to the subject by name, not any sentence of the section.
      .filter((use) => use.text && use.score >= 2)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ title, text, locator, source: src }) => ({ title, text, locator, source: src }));

    return { name, formula, meanings, glosses, statement, at: { text: formula.text, locator: chunk.locator, source }, proofs, converse, uses, history };
  }
  return null;
}

