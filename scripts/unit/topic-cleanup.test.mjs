import test from "node:test";
import assert from "node:assert/strict";
import { stripRequest } from "../../src/lib/generate/understand.ts";
import { researchTopic } from "../../src/lib/generate/research.ts";

test("chat-style requests are removed from the topic, typos included (seen on a real deck, 2026-12-06)", () => {
  const cases = {
    "Clod computhing on topic giive me": "Clod computhing",
    "give me ppt on photosynthesis": "photosynthesis",
    "Giive me a presentation about machine learning": "machine learning",
    "gimme slides on the water cycle": "the water cycle",
    "Topic: Water cycle": "Water cycle",
    "Cloud computing ppt please": "Cloud computing",
    "Solar energy on this topic please": "Solar energy",
    "Create a 10-slide presentation on climate change": "climate change",
  };
  for (const [typed, subject] of Object.entries(cases)) assert.equal(stripRequest(typed), subject, typed);
});

test("subjects that only look like requests are left alone", () => {
  for (const subject of ["Show business", "Hot topic", "Topic modeling in NLP", "Give and take", "Get Out (film)", "Machine learning"]) {
    assert.equal(stripRequest(subject), subject);
  }
});

test("a misspelt topic is researched under Wikipedia's suggested spelling, and the spelling is reported", async () => {
  const extract = "Cloud computing is the on-demand availability of computer system resources. ".repeat(12);
  const fetchJson = async (url) => {
    const params = new URL(url).searchParams;
    if (params.get("list") === "search") {
      return params.get("srsearch") === "Clod computhing"
        ? { query: { search: [], searchinfo: { suggestion: "cloud computing" } } }
        : { query: { search: [{ title: "Cloud computing" }] } };
    }
    return { query: { pages: [{ title: "Cloud computing", extract, fullurl: "https://en.wikipedia.org/wiki/Cloud_computing" }] } };
  };
  const outcome = await researchTopic({ query: "Clod computhing", keywords: ["clod", "computhing"], fetchJson, fresh: true });
  assert.equal(outcome.result?.title, "Cloud computing");
  assert.equal(outcome.result?.spelling, "cloud computing");
  const exact = await researchTopic({ query: "Cloud computing", keywords: ["cloud", "computing"], fetchJson, fresh: true });
  assert.equal(exact.result?.spelling, undefined, "a correctly spelt topic is not 'corrected'");
});

test("a 'Subject: angle' topic keeps the subject whole in slide titles (seen on a real deck, 2026-12-11)", async () => {
  const { buildBlueprint } = await import("../../src/lib/generate/blueprint.ts");
  const bp = buildBlueprint({ topic: "Solar energy in India: growth, challenges and the road to 2030", audience: "Business", purpose: "Inform", tone: "professional", slideTarget: 10, documents: [] });
  const titles = bp.slides.map((slide) => slide.title).join(" | ");
  assert.ok(/solar energy in India/i.test(titles), titles);
  assert.ok(!/India: growth, challenges(?! and)/i.test(titles), `cut mid-list: ${titles}`);
  const text = JSON.stringify(bp.slides.map((slide) => slide.content));
  for (const filler of ["Now is the time to", "Where we are, what we propose", "Objections are inputs", "Every hand-off has an owner", "Next review: end of phase one"]) assert.ok(!text.includes(filler), filler);
});
