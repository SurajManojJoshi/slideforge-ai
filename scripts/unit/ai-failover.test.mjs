import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";

// The AI writer tries models and providers in order. These run on a fake network: no real calls, no real keys.
const AI_ENV = ["GEMINI_API_KEYS", "GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY", "GEMINI_MODEL", "GEMINI_FALLBACK_MODELS", "GEMINI_THINKING_LEVEL", "GROQ_API_KEY", "GROQ_MODEL", "OPENROUTER_API_KEY", "AI_COMPAT_BASE_URL", "AI_COMPAT_MODEL", "AI_PROVIDER_ORDER"];
const schema = z.object({ ok: z.boolean() });
const realFetch = globalThis.fetch;

function setup(env, respond) {
  for (const name of AI_ENV) delete process.env[name];
  Object.assign(process.env, env);
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const call = { url: String(url), headers: init.headers, body: JSON.parse(init.body) };
    calls.push(call);
    const [status, payload] = respond(call, calls.length);
    return new Response(typeof payload === "string" ? payload : JSON.stringify(payload), { status });
  };
  return calls;
}
const geminiOk = [200, { candidates: [{ content: { parts: [{ text: '{"ok": true}' }] } }] }];
const modelOf = (call) => call.url.match(/models\/([^:]+):/)?.[1];

test.after(() => {
  globalThis.fetch = realFetch;
  for (const name of AI_ENV) delete process.env[name];
});

const { generateJson } = await import("../../src/lib/ai/gemini.ts");
const options = { system: "s", prompt: "Return JSON", attempts: 1, timeoutMs: 2000 };

test("a rejected key hands over to the next key; the main model gets the thinking level, fallbacks do not", async () => {
  const calls = setup({ GEMINI_API_KEYS: "bad-1, good-1", GEMINI_MODEL: "main", GEMINI_FALLBACK_MODELS: "lite", GEMINI_THINKING_LEVEL: "minimal" }, (call) =>
    call.headers["x-goog-api-key"] === "bad-1" ? [403, '{"error":{"status":"PERMISSION_DENIED"}}'] : geminiOk,
  );
  const result = await generateJson(options, schema);
  assert.deepEqual(result.data, { ok: true });
  assert.equal(result.model, "main");
  assert.deepEqual(calls.map((call) => call.headers["x-goog-api-key"]), ["bad-1", "good-1"]);
  assert.deepEqual(calls[0].body.generationConfig.thinkingConfig, { thinkingLevel: "minimal" });
  // The refused key is not tried again on the next call.
  const again = setup({ GEMINI_API_KEYS: "bad-1, good-1", GEMINI_MODEL: "main" }, () => geminiOk);
  await generateJson(options, schema);
  assert.deepEqual(again.map((call) => call.headers["x-goog-api-key"]), ["good-1"]);
});

test("a retired or busy model hands over to the fallback model, without a thinking level", async () => {
  const calls = setup({ GEMINI_API_KEYS: "k-2", GEMINI_MODEL: "retired", GEMINI_FALLBACK_MODELS: "lite" }, (call) =>
    modelOf(call) === "retired" ? [404, '{"error":{"status":"NOT_FOUND"}}'] : geminiOk,
  );
  const result = await generateJson(options, schema);
  assert.equal(result.model, "lite");
  assert.deepEqual(calls.map(modelOf), ["retired", "lite"]);
  assert.equal(calls[1].body.generationConfig.thinkingConfig, undefined);
});

test("a quota limit never switches keys: the next model, then another provider, takes over", async () => {
  const calls = setup(
    { GEMINI_API_KEYS: "k-3a,k-3b", GEMINI_MODEL: "main", GEMINI_FALLBACK_MODELS: "lite", GROQ_API_KEY: "groq-key", AI_PROVIDER_ORDER: "gemini,groq" },
    (call) => (call.url.includes("googleapis") ? [429, '{"error":{"status":"RESOURCE_EXHAUSTED"}}'] : [200, { choices: [{ message: { content: '{"ok": true}' } }] }]),
  );
  const result = await generateJson(options, schema);
  assert.equal(result.model, "groq/openai/gpt-oss-120b");
  assert.deepEqual(calls.slice(0, 2).map(modelOf), ["main", "lite"], "each Gemini model tried once");
  assert.ok(calls.slice(0, 2).every((call) => call.headers["x-goog-api-key"] === "k-3a"), "the second key is never used for a quota limit");
  assert.equal(calls.length, 3);
  calls.splice(0, 2);
  assert.equal(calls[0].url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(calls[0].headers.Authorization, "Bearer groq-key");
  assert.deepEqual(calls[0].body.response_format, { type: "json_object" });
  assert.equal(calls[0].body.messages[0].role, "system");
});

test("Groq goes first by default when its key is set; with no key at all the built-in engine is used", async () => {
  const calls = setup({ GEMINI_API_KEYS: "k-4", GROQ_API_KEY: "groq-key" }, () => [200, { choices: [{ message: { content: '{"ok": true}' } }] }]);
  await generateJson(options, schema);
  assert.match(calls[0].url, /api\.groq\.com/);
  setup({}, () => geminiOk);
  await assert.rejects(generateJson(options, schema), (error) => error.code === "missing_key");
});

test("an answer that is not the requested JSON moves on instead of being used", async () => {
  const calls = setup({ GEMINI_API_KEYS: "k-5", GEMINI_MODEL: "main", GEMINI_FALLBACK_MODELS: "lite" }, (call) =>
    modelOf(call) === "main" ? [200, { candidates: [{ content: { parts: [{ text: '{"wrong": 1}' }] } }] }] : geminiOk,
  );
  const result = await generateJson(options, schema);
  assert.equal(result.model, "lite");
  assert.equal(calls.length, 2);
});

test("a slide added in the outline review gets its layout's fields from the writer, and no layout note as text", async () => {
  const { writeDeckCopy } = await import("../../src/lib/ai/deck-writer.ts");
  const { applyApprovedOutline } = await import("../../src/lib/generate/outline.ts");
  const planned = [
    { key: "deeper-1", layout: "bullets", title: "Planning and decision-making", content: { body: "An agent is any entity that perceives and acts.", bullets: ["Agents plan"] } },
    { key: "challenges", layout: "bullets", title: "Challenges and limitations", content: { body: "Bias is hard to remove.", bullets: ["Bias"] } },
    { key: "milestones", layout: "timeline", title: "The evolution of AI", content: { timeline: [{ period: "1956", title: "Dartmouth workshop" }, { period: "2022", title: "ChatGPT released" }] } },
  ];
  const applied = applyApprovedOutline({ title: "AI", slides: planned }, [
    { key: "how", layout: "process", title: "How AI works", purpose: "Show the stages" },
    { key: "ml", layout: "bullets", title: "Machine learning", purpose: "Land three sharp points with context" },
    { key: "deeper-1", layout: "bullets", title: "AI in healthcare", purpose: "" },
    { key: "challenges", layout: "bullets", title: "Challenges and the future", purpose: "" },
    { key: "milestones", layout: "timeline", title: "The evolution of AI", purpose: "" },
  ]);
  assert.equal(applied.slides[1].content.body, undefined, "the layout's purpose is never slide text");
  assert.equal(applied.slides[2].content.body, undefined, "retitled to another subject: the old statement goes");
  assert.equal(applied.slides[3].content.body, "Bias is hard to remove.", "retitled within its subject: kept");
  const steps = [{ title: "Collect data" }, { title: "Train a model" }, { title: "Predict" }];
  const answer = { deckTitle: "AI", slides: [
    { index: 0, title: "AI learns patterns from data", steps },
    { index: 1, bullets: ["Models learn from examples"] }, // no title: kept, not a rejected deck
    { index: 2, title: "AI streamlines operational workflows", bullets: ["Models read X-rays"] }, // "AI" alone is the deck's subject
    { index: 3, title: "Bias, privacy and job losses are the risks, so rules and testing must keep pace with deployment", bullets: ["Bias"] },
    { index: 4, title: "The evolution of AI", timeline: [{ period: "1943", title: "Artificial neurons" }, { period: "2000", title: "Wide use" }] }, // ends before research does
  ] };
  const calls = setup({ GEMINI_API_KEYS: "k-6", GEMINI_MODEL: "main" }, () => [200, { candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }]);
  const written = await writeDeckCopy({ blueprint: { title: "Artificial Intelligence and Its Impact on the Future", domain: "Technology", slides: applied.slides }, evidence: { facts: [...Array.from({ length: 14 }, (_, i) => ({ text: `General fact number ${i} about computing systems`, locator: "Wikipedia § Overview" })), { text: "AI reads medical scans in healthcare settings", locator: "Wikipedia § Health" }], series: [], references: [], conflicts: [], documents: [], headings: [] }, audience: "General", purpose: "Inform", tone: "plain" });
  assert.match(calls[0].body.contents[0].parts[0].text, /"steps": \[\]/, "the writer is shown the empty steps to fill");
  assert.deepEqual(written.slides[0].content.steps, steps);
  assert.equal(written.slides[1].content.body, undefined);
  assert.equal(written.slides[1].title, "Machine learning");
  assert.deepEqual(written.slides[1].content.bullets, ["Models learn from examples"]);
  assert.equal(written.slides[0].title, "How AI works: AI learns patterns from data", "only the subject word in common: the section name leads");
  assert.equal(written.slides[2].title, "AI in healthcare: AI streamlines operational workflows", "the person's section name stays");
  assert.equal(written.slides[3].title, "Challenges and the future: Bias, privacy and job losses are the risks", "cut at a break, never with an ellipsis");
  assert.match(calls[0].body.contents[0].parts[0].text, /\[for slide 2\] \(Wikipedia § Health\) AI reads medical scans/, "the healthcare slide gets the healthcare fact");
  assert.equal(written.slides[4].content.timeline.at(-1).period, "2022", "a rewrite that cuts history short keeps the researched timeline");
});

test("a writer request that found every model busy (503) is asked once more", async () => {
  const { writeDeckCopy } = await import("../../src/lib/ai/deck-writer.ts");
  const answer = { slides: [{ index: 0, title: "Models learn from data", bullets: ["Models learn from examples"] }] };
  const calls = setup({ GEMINI_API_KEYS: "k-7", GEMINI_MODEL: "main" }, (call, n) =>
    n === 1 ? [503, '{"error":{"status":"UNAVAILABLE"}}'] : [200, { candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }],
  );
  const slides = [{ key: "ml", layout: "bullets", title: "Machine learning", content: { bullets: ["Draft"] } }];
  const written = await writeDeckCopy({ blueprint: { title: "AI", domain: "Technology", slides }, evidence: { facts: [], series: [], references: [], conflicts: [], documents: [], headings: [] }, audience: "General", purpose: "Inform", tone: "plain" });
  assert.equal(calls.length, 2);
  assert.deepEqual(written.slides[0].content.bullets, ["Models learn from examples"]);
});

test("a fact repeated on a later slide is caught; a shared key term is not", async () => {
  const { repeatedSlides } = await import("../../src/lib/ai/deck-writer.ts");
  const layouts = { 1: "cards", 2: "cards", 3: "bullets", 4: "conclusion" };
  const layoutOf = (index) => layouts[index];
  // Seen on real decks (2026-12-06): "Cloud bursting" on two slides; calcium oxalate on examples and challenges.
  assert.deepEqual(
    repeatedSlides(
      [
        { index: 1, title: "t", cards: [{ title: "Cloud Bursting", body: "Apps run in private data centers and burst to public clouds." }] },
        { index: 2, title: "t", cards: [{ title: "Cloud bursting", body: "Workloads move to a public cloud when demand spikes." }] },
      ],
      layoutOf,
    ),
    [2],
  );
  assert.deepEqual(
    repeatedSlides(
      [
        { index: 2, title: "t", cards: [{ title: "Calcium oxalate", body: "Crystals in some species act as carbon pools when stomata are closed." }] },
        { index: 3, title: "t", bullets: ["Some plants use calcium oxalate crystals as dynamic internal carbon pools."] },
      ],
      layoutOf,
    ),
    [3],
  );
  assert.deepEqual(
    repeatedSlides(
      [
        { index: 1, title: "t", bullets: ["Chlorophyll absorbs red and blue light and reflects green."] },
        { index: 3, title: "t", bullets: ["Without chlorophyll, leaves cannot turn sunlight into sugar."] },
        { index: 4, title: "t", bullets: ["Chlorophyll absorbs red and blue light and reflects green."] },
      ],
      layoutOf,
    ),
    [],
    "a shared key term is fine, and takeaways may restate",
  );
});

test("a figure repeated across slides or twice on one slide is caught; years and restating slides are not", async () => {
  const { repeatedSlides, figuresIn } = await import("../../src/lib/ai/deck-writer.ts");
  assert.deepEqual(figuresIn("From 2.8 GW in 2014 to 90 GW, 45 per cent of 1,200 sites, by 2030"), ["2.8gw", "90gw", "45%", "1200"]);
  const layouts = { 2: "statement", 3: "timeline", 4: "bullets", 9: "conclusion" };
  const layoutOf = (index) => layouts[index];
  // Seen on a real deck (2026-12-11): "280 GW by 2030" on slides 3, 4 and 10, and twice on slide 3 in other words.
  assert.deepEqual(
    repeatedSlides(
      [
        { index: 2, title: "t", bullets: ["India's long-term goal is 280 GW of solar by 2030.", "By 2030, India aims to reach 280 GW of solar power."] },
        { index: 3, title: "t", timeline: [{ period: "2014", title: "Start", detail: "Capacity was 2.8 GW." }] },
        { index: 4, title: "t", bullets: ["Capacity rose from 2.8 GW in 2014 to 90 GW in 2024."] },
        { index: 9, title: "t", bullets: ["Reach 280 GW by 2030."] },
      ],
      layoutOf,
    ),
    [2, 4],
  );
  assert.deepEqual(
    repeatedSlides([{ index: 3, title: "t", timeline: [{ period: "2019", title: "Rules", detail: "Module list in 2019." }] }, { index: 4, title: "t", bullets: ["Auctions began in 2019."] }], layoutOf),
    [],
    "a year shared by two slides is not a repeated figure",
  );
});
