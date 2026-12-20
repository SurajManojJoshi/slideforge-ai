import test from "node:test";
import assert from "node:assert/strict";
import { toSourceDocument } from "../../src/lib/generate/research.ts";
import { buildKnowledge, headingTitle } from "../../src/lib/generate/summarize.ts";
import { topicKeywords } from "../../src/lib/generate/evidence.ts";
import { recapLines } from "../../src/lib/generate/arcs.ts";
import { splitPoint } from "../../src/lib/layout-intelligence.ts";
import { parseBrief, stripRequest } from "../../src/lib/generate/understand.ts";

// Patterns found by reading ten keyless decks side by side (review 2026-12-13); each line here was on a real slide.
const EXTRACT = `Tidal power converts the energy of rising and falling tides into electricity for coastal grids.
The below table that provides a comparison of the approaches.
Some possible tidal power topics include but are not limited to the following.
The focus of Lesson 1 is how tides are formed by the Moon.

== Engineering ==
However, the turbine housing may be tightly folded into cylindrical sheets inside the barrage wall.
Engineers could also seek to reduce the risk of corrosion in seawater.
A major challenge is the high upfront cost of building structures that survive storms.
Sediment build-up is a serious concern for barrages in shallow estuaries.
Overall, this creates a pressure difference across the barrage that drives the turbines.
For example, the Sihwa Lake station in South Korea supplies electricity to many homes.
Salt water is used in the cooling loop of the generators at most stations.`;

test("summaries keep real challenges and examples, and drop pointers to the source's own layout", () => {
  const doc = toSourceDocument({ title: "Tidal power", url: "https://en.wikipedia.org/wiki/Tidal_power", extract: EXTRACT, language: "en", retrievedAt: "2026-12-13T00:00:00.000Z" });
  const k = buildKnowledge([doc], topicKeywords("Tidal power"));
  const all = [k.definition, ...k.keyPoints, ...k.examples, ...k.challenges, ...k.benefits, ...k.steps].filter(Boolean).map((item) => item.text).join(" | ");
  assert.doesNotMatch(all, /below table|not limited to|Lesson 1/);
  const challenges = k.challenges.map((item) => item.text).join(" | ");
  assert.match(challenges, /upfront cost/);
  assert.match(challenges, /Sediment/);
  assert.doesNotMatch(challenges, /tightly folded/); // "However" is a contrast, not a problem
  assert.doesNotMatch(challenges, /could also seek/); // advice is not a challenge
  assert.doesNotMatch(all, /^This creates|\| This creates/); // "Overall, this…" needs the sentence before it
  assert.match(k.examples[0].text, /Sihwa/); // a real example before "X is used in Y"
});

test("takeaways recap each slide's lead statement, never its example or date", () => {
  const slide = (key, bullets) => ({ key, layout: "bullets", title: key, content: { title: key, bullets } });
  const lines = recapLines([
    slide("definition", ["Tidal power converts the rise and fall of tides into electricity.", "It is predictable."]),
    slide("examples", ["For example, the Sihwa Lake station supplies many homes with power."]),
    slide("challenges", ["In 1966, the first large station opened at La Rance in France.", "Barrages can change sediment flows in estuaries."]),
  ]);
  assert.deepEqual(lines, ["Tidal power converts the rise and fall of tides into electricity.", "Barrages can change sediment flows in estuaries."]);
});

test("a point is not split where its sentence carries on", () => {
  assert.equal(splitPoint("Common fractions can be positive or negative, and they can be proper or improper.").detail.startsWith("and"), false);
  assert.deepEqual(splitPoint("Battery swapping: a drained pack is exchanged for a charged one at a station."), { title: "Battery swapping", detail: "a drained pack is exchanged for a charged one at a station.", shortened: false });
});

test("what is typed in the topic box is read as a prompt: the subject is the title, the rest are details", () => {
  const cases = [
    ["i want presentation about the french revolution for my history class with 20 slides", "the french revolution"],
    ["Explain machine learning to beginners", "machine learning"],
    ["help me with presentation on solar system planets", "solar system planets"],
    ["I need a deck for investors about our electric scooter startup in india", "electric scooter startup in india"],
    ["create 20 slides on climate change and its effects on agriculture", "climate change and its effects on agriculture"],
    ["I want to teach my students about fractions, make it fun and simple", "fractions"],
    ["presentation regarding impact of social media on teenagers mental health", "impact of social media on teenagers mental health"],
  ];
  for (const [prompt, subject] of cases) assert.equal(stripRequest(prompt), subject, prompt);
  assert.equal(parseBrief("Explain machine learning to beginners").audience, "Beginners");
  assert.equal(parseBrief("I need a deck for investors about our electric scooter startup in india").audience, "Investors");
  assert.equal(parseBrief("i want presentation about the french revolution for my history class with 20 slides").slides, 20);
  // Subjects that only look like requests stay whole.
  for (const subject of ["Design thinking", "Make in India", "Talk therapy", "Present simple tense", "Teaching methods", "Road to leadership", "Introduction to programming", "Class struggle", "Help desk operations"]) assert.equal(stripRequest(subject), subject);
});
// A 20-slide request gave 8–14 slides: every Wikipedia section was dropped as a "web page" section, and a corrected
// spelling searched with "the" as a keyword (review 2026-12-13).
test("a long article gives one concept per section, each with points of its own", () => {
  const sections = ["Light reactions", "Calvin cycle", "Chloroplasts", "Efficiency", "Evolution", "Factors", "Pigments", "Leaves", "Algae", "Bacteria"];
  const extract = sections.map((name, i) => `== ${name} ==\n${name} are studied as part number ${i + 1} of how plants make sugar from light.\nScientists measured the ${name.toLowerCase()} in many plants across different climates.\nThe ${name.toLowerCase()} also changes with the amount of water in the soil.`).join("\n\n");
  const doc = toSourceDocument({ title: "Photosynthesis", url: "https://en.wikipedia.org/wiki/Photosynthesis", extract: `Photosynthesis is the process by which plants turn light into chemical energy.\n\n${extract}`, language: "en", retrievedAt: "2026-12-13T00:00:00.000Z" });
  const k = buildKnowledge([doc], topicKeywords("Photosynthesis"));
  assert.ok(k.concepts.length >= 9, `only ${k.concepts.length} concepts`);
  assert.ok(k.concepts.every((concept) => (concept.points?.length ?? 0) >= 1));
});

test("section headings read as slide titles", () => {
  assert.equal(headingTitle("Carbon concentrating mechanisms › On land"), "Carbon concentrating mechanisms on land");
  assert.equal(headingTitle("13.6 Implementation 98"), "Implementation");
  assert.equal(headingTitle("CHAPTER 13"), "");
  assert.doesNotMatch(headingTitle("Evolution › Cyanobacteria and the early evolution of oxygenic photosynthesis"), /\b(of|and|the)…$/);
});