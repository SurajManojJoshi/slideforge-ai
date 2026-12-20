// Regenerates fixtures/english-blueprint.golden.json after an INTENDED change to English deck output.
// Run: node --import ./scripts/unit/register.mjs scripts/unit/regenerate-golden.mjs   (then review the diff before committing)
import { writeFileSync } from "node:fs";
import { buildBlueprint } from "../../src/lib/generate/blueprint.ts";
import { cases } from "./fixtures/english-cases.mjs";

const normalise = (text) => text.replace(/\b\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b/g, "<date>");
const actual = normalise(JSON.stringify(cases.map((c) => buildBlueprint(c)), null, 1));
writeFileSync(new URL("./fixtures/english-blueprint.golden.json", import.meta.url), `${actual}\n`, "utf8");
console.log(`golden rewritten: ${cases.length} decks, ${actual.length.toLocaleString()} characters`);
