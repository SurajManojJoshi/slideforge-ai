import test from "node:test";
import assert from "node:assert/strict";
import { isEventSubject, naturalPhrase, parseBrief, recaseFromTitle, researchFallbacks, researchSubjects, respellFromTitle, stripRequest, subjectFocus, understandTopic } from "../../src/lib/generate/understand.ts";

// What people type in the topic box → only the subject may become the headline; the rest are details.
const cases = [
  ["AI in healthcare for hospital managers, focus on cost savings, 10 slides", { subject: "AI in healthcare", audience: "Hospital managers", purpose: "Focus on cost savings", slides: 10 }],
  ["Photosynthesis for high school students in 8 slides", { subject: "Photosynthesis", audience: "High school students", slides: 8 }],
  ["Climate change - formal tone - for the board", { subject: "Climate change", tone: "professional", audience: "The board" }],
  ["Q3 results. Audience: board of directors. Keep it under 12 slides", { subject: "Q3 results", audience: "Board of directors", slides: 12 }],
  ["Volcanoes, keep it short, with examples", { subject: "Volcanoes", purpose: "With examples" }],
  ["Pitch for a recycling app for investors", { subject: "Pitch for a recycling app", audience: "Investors" }],
  ["Mughal architecture\nfor class 7\nto explain the main buildings", { subject: "Mughal architecture", audience: "Class 7", purpose: "To explain the main buildings" }],
  ["Introduction to Photosynthesis for High School", { subject: "Introduction to Photosynthesis", audience: "High School" }],
];

for (const [typed, expected] of cases) {
  test(`brief: ${JSON.stringify(typed)}`, () => {
    const brief = parseBrief(typed);
    for (const [key, value] of Object.entries(expected)) assert.equal(brief[key], value, `${key} of ${JSON.stringify(typed)}`);
  });
}

// Must stay whole: no audience in them, or the "details" are part of the subject.
for (const typed of ["The water cycle", "Software for hospitals", "Lions, tigers and bears", "Marketing plan for a bakery", "Pitch deck for investors", "COVID-19 vaccines in India", "U.S. economy after 2008"]) {
  test(`brief keeps the subject whole: ${JSON.stringify(typed)}`, () => {
    const brief = parseBrief(typed);
    assert.equal(brief.subject, typed);
    assert.equal(brief.slides, undefined);
    assert.equal(brief.tone, undefined);
  });
}

test("focus: the angle asked for is read, and the subject is what is left", () => {
  assert.deepEqual(subjectFocus("How vaccines work"), { focus: "how", core: "vaccines" });
  assert.deepEqual(subjectFocus("Types of machine learning"), { focus: "types", core: "machine learning" });
  assert.deepEqual(subjectFocus("Causes of World War I"), { focus: "causes", core: "World War I" });
  assert.deepEqual(subjectFocus("Agile vs waterfall"), { focus: "compare", core: "Agile vs waterfall", sides: ["Agile", "waterfall"] });
  assert.equal(subjectFocus("Photosynthesis").focus, null);
  assert.deepEqual(researchSubjects("How vaccines work"), ["vaccines"]);
  assert.deepEqual(researchSubjects("Causes of World War I"), ["Causes of World War I"]);
  assert.deepEqual(researchSubjects("Mitosis versus meiosis"), ["Mitosis", "meiosis"]);
  assert.deepEqual(subjectFocus("Artificial intelligence and its impact on the future"), { focus: "effects", core: "Artificial intelligence" });
  assert.deepEqual(researchSubjects("Artificial intelligence and its impact on the future"), ["Artificial intelligence"]);
});

test("events are told in time; casing comes from the researched article", () => {
  assert.ok(isEventSubject("the French Revolution") && isEventSubject("World War I") && !isEventSubject("photosynthesis"));
  assert.ok(isEventSubject("Partition of Bengal") && isEventSubject("Something", ["Background", "Aftermath", "Legacy"]));
  assert.equal(recaseFromTitle("causes of World war i", "Causes of World War I"), "causes of World War I");
  assert.equal(recaseFromTitle("photosynthesis", "Photosynthesis"), "photosynthesis");
  assert.equal(naturalPhrase("Causes of World War I"), "causes of World war I");
});

test("a bare subject is explained, a plan is argued; long business subjects still find research", () => {
  assert.equal(understandTopic({ topic: "Cloud computing" }).kind, "explainer");
  assert.equal(understandTopic({ topic: "AI in modern healthcare", audience: "Hospital leadership team" }).kind, "explainer");
  assert.equal(understandTopic({ topic: "Cloud migration for retail banks", audience: "Bank leadership team" }).kind, "decision");
  assert.deepEqual(researchFallbacks("Cloud migration for retail banks"), ["Cloud migration"]);
  assert.deepEqual(researchFallbacks("Enterprise server infrastructure strategy"), ["Enterprise server infrastructure"]);
  assert.deepEqual(researchFallbacks("Photosynthesis"), []);
});

test("typos take the article's spelling; vague topics are not looked up; engineers get a bare subject explained", async () => {
  assert.equal(respellFromTitle("Cloud Computhing", "Cloud computing"), "Cloud Computing");
  assert.equal(respellFromTitle("How vaccines work", "Vaccine"), "How vaccines work");
  assert.equal(understandTopic({ topic: "Cloud computing", audience: "Engineering team" }).kind, "explainer");
  assert.equal(understandTopic({ topic: "Kubernetes platform architecture", audience: "Engineering team" }).kind, "technical");
  const { researchTopic } = await import("../../src/lib/generate/research.ts");
  let calls = 0;
  const outcome = await researchTopic({ query: "18 things", keywords: ["18", "things"], fresh: true, fetchJson: async () => { calls++; return {}; } });
  assert.equal(outcome.result, null);
  assert.equal(calls, 0, "a vague topic must not be searched (it found “Stranger Things” for “18 things”)");
});

test("the cover title never carries the details typed around the subject", () => {
  const u = understandTopic({ topic: "AI in healthcare for hospital managers, focus on cost savings, 10 slides" });
  assert.equal(u.title, "AI in Healthcare");
  assert.equal(stripRequest("Create a 10 slide presentation on photosynthesis for class 8 students, simple tone"), "photosynthesis");
});
