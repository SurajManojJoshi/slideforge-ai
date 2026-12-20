import test from "node:test";
import assert from "node:assert/strict";
import { buildBlueprint } from "../../src/lib/generate/blueprint.ts";
import { researchTopic, toSourceDocument } from "../../src/lib/generate/research.ts";
import { topicKeywords } from "../../src/lib/generate/evidence.ts";
import { exampleHeadline, namedActor } from "../../src/lib/generate/headline.ts";

// A Wikipedia-style article (plain-text extract with == Section == headings), the shape research returns.
const EXTRACT = `Solar power is the conversion of energy from sunlight into electricity, either directly using photovoltaics or indirectly using concentrated solar power. Solar power is now one of the cheapest sources of new electricity in many countries. Most new solar capacity is installed on rooftops and in large solar farms.

== History ==
In 1954, Bell Labs built the first practical silicon solar cell with an efficiency of about six percent.
In 1958, the Vanguard 1 satellite became the first spacecraft to use solar cells for power in orbit.
In 1982, the Solar One plant opened in the Mojave Desert as the first large concentrated solar power tower.
In 2010, Germany passed one million installed solar systems after years of feed-in tariff support.

== Photovoltaics ==
A photovoltaic cell converts light directly into electricity using the photovoltaic effect in a semiconductor material.
Panels are wired together into arrays that feed an inverter, which converts direct current into alternating current.

== Concentrated solar power ==
Concentrated solar power systems use mirrors to focus sunlight onto a receiver that heats a working fluid.
The heated fluid drives a turbine, and molten salt storage can keep the plant running after sunset.

== Grid integration ==
Grid operators balance solar output with storage, demand response and flexible generation during the evening peak.
Forecasting tools predict cloud cover so that reserves can be scheduled a day ahead.

== Benefits ==
Solar power reduces greenhouse gas emissions because generation produces no carbon dioxide during operation.
Rooftop systems lower household electricity bills and make homes less exposed to rising energy prices.

== Challenges ==
Solar output varies with the weather and falls to zero at night, which creates a need for storage.
Large solar farms require significant land area, which can compete with agriculture and habitats.

== Deployment ==
In 2023, China installed more solar capacity than the rest of the world combined, according to industry figures.
The Bhadla Solar Park in Rajasthan is one of the largest solar parks in the world, with a capacity of over two gigawatts.
The Noor Ouarzazate complex in Morocco combines concentrated solar power with several hours of molten salt storage.
`;

const research = toSourceDocument({ title: "Solar power", url: "https://en.wikipedia.org/wiki/Solar_power", extract: EXTRACT, language: "en", retrievedAt: "2026-01-01T00:00:00Z" });
const base = { audience: "City council", purpose: "Inform and align a decision", tone: "professional", slideTarget: 15 };
const find = (bp, key) => bp.slides.find((slide) => slide.key === key);

test("a long history keeps its whole span on the timeline, not only the earliest events", () => {
  const events = [[1943, "McCulloch and Pitts proposed a model of artificial neurons"], [1950, "Alan Turing published a paper asking whether machines can think"], [1956, "The Dartmouth workshop coined the name of the field"], [1966, "Joseph Weizenbaum released the ELIZA chatbot"], [1972, "Stanford researchers built the MYCIN expert system"], [1980, "Japan launched its Fifth Generation computer project"], [1986, "Rumelhart, Hinton and Williams popularised backpropagation"], [1997, "Deep Blue won a chess match against Garry Kasparov"], [2006, "Hinton introduced deep belief networks"], [2012, "AlexNet won the ImageNet competition by a wide margin"], [2017, "Google researchers proposed the transformer architecture"], [2022, "OpenAI released ChatGPT to the public"]];
  const extract = `Artificial intelligence is the capability of computer systems to perform tasks associated with human intelligence.\n\n== History ==\n${events.map(([year, what]) => `In ${year}, ${what}.`).join("\n")}\n`;
  const doc = toSourceDocument({ title: "Artificial intelligence", url: "https://en.wikipedia.org/wiki/Artificial_intelligence", extract, language: "en", retrievedAt: "2026-01-01T00:00:00Z" });
  const bp = buildBlueprint({ audience: "General audience", purpose: "Inform and engage", tone: "professional", slideTarget: 15, topic: "Artificial intelligence", documents: [doc] });
  const timeline = bp.slides.find((slide) => slide.content.timeline?.length)?.content.timeline ?? [];
  const shown = timeline.map((entry) => Number(entry.period));
  assert.equal(shown[0], 1943, JSON.stringify(bp.slides.filter((s) => s.content.timeline?.length).map((s) => [s.key, s.layout, s.content.timeline.map((e) => e.period)])));
  assert.equal(shown.at(-1), 2022, JSON.stringify(shown));
});

test("researched decks lead with slides built from the article's own material", () => {
  const bp = buildBlueprint({ ...base, topic: "Solar power programme for a city council", documents: [research] });
  const definition = find(bp, "definition");
  assert.ok(definition, "definition slide present");
  assert.equal(definition.title, "What solar power is");
  assert.match(definition.content.body, /^Solar power is the conversion of energy from sunlight/);
  assert.match(definition.content.footnote, /Wikipedia — Solar power \(CC BY-SA\)/);

  const history = find(bp, "history");
  assert.ok(history, "history slide present");
  const years = history.content.timeline.map((entry) => Number(entry.period));
  assert.deepEqual(years, [...years].sort((a, b) => a - b), "milestones in date order");
  assert.ok(years.includes(1954) && years.includes(1982));
  assert.ok(!history.content.timeline.some((entry) => /phase/i.test(entry.period)), "real dates, never Phase 1");
  assert.ok(history.content.timeline.some((entry) => entry.title === "Bell Labs"), "milestone titled by its actor");

  const parts = find(bp, "parts");
  assert.ok(parts, "key-areas slide present");
  const titles = parts.content.cards.map((card) => card.title);
  assert.ok(titles.includes("Photovoltaics") && titles.includes("Concentrated solar power"));
  assert.ok(!titles.some((title) => /^(benefits|history|concept)$/i.test(title)), "article bookkeeping sections are not areas");

  const prosCons = find(bp, "pros-cons");
  assert.ok(prosCons, "benefits-and-challenges slide present");
  const [benefits, challenges] = prosCons.content.columns;
  assert.equal(benefits.title, "Benefits");
  assert.ok(benefits.points.some((point) => /greenhouse gas emissions/.test(point)));
  assert.ok(challenges.points.some((point) => /storage|land area/.test(point)));
  for (const point of [...benefits.points, ...challenges.points]) assert.ok(point.split(/\s+/).length <= 17, `short point: ${point}`);

  // Research slides open the deck (after title/agenda). With three of them, the generic "Why … is on the agenda now"
  // template slide ("Users adopt {topic} in fragments…") steps aside instead of passing its lines off as facts.
  const keys = bp.slides.map((slide) => slide.key);
  assert.equal(keys[2], "definition");
  assert.ok(keys.includes("history"));
  assert.ok(!keys.includes("context"));
  // The history slide does the findings slide's job, so the deck does not show both.
  assert.ok(!keys.includes("findings"));
});

test("examples are named real cases, not sentence fragments", () => {
  const bp = buildBlueprint({ ...base, topic: "Solar power programme for a city council", documents: [research] });
  const examples = find(bp, "examples");
  if (examples) {
    for (const card of examples.content.cards) {
      assert.ok(!/^Example \d/.test(card.title));
      assert.ok(namedActor(card.body), `card names an actor: ${card.body}`);
    }
  }
  assert.equal(namedActor("Scalability: Since microservices are deployed independently"), null);
  assert.equal(namedActor("It is common to run OS-level containers"), null);
  assert.equal(exampleHeadline("In 2009, Zain launched their own mobile money business.", "x"), "Zain");
  // Seen on a real Photosynthesis deck: card titles were "Although all cells" and "In green plants".
  assert.equal(exampleHeadline("Although all cells in the green parts of a plant have chloroplasts, the majority of those are found in specially adapted structures called leaves.", "x"), "Leaves");
  assert.equal(exampleHeadline("For example, in green plants, the action spectrum resembles the absorption spectrum for chlorophylls and carotenoids.", "x"), "Action spectrum");
});

test("a definition of some other term does not become a definition slide", () => {
  const other = toSourceDocument({ title: "Report", url: "https://example.org", extract: `A microservice architecture is a collection of loosely coupled services. ${EXTRACT.split("\n\n").slice(1).join("\n\n")}`, language: "en", retrievedAt: "2026-01-01T00:00:00Z" });
  const bp = buildBlueprint({ ...base, topic: "Quarterly revenue and churn review", documents: [other] });
  assert.equal(find(bp, "definition"), undefined);
});

test("decks without research keep the built-in storyline unchanged", () => {
  const bp = buildBlueprint({ ...base, topic: "Solar power programme for a city council", documents: [] });
  const keys = bp.slides.map((slide) => slide.key);
  for (const key of ["definition", "history", "parts", "how-it-works", "pros-cons"]) assert.ok(!keys.includes(key), `${key} needs research`);
  assert.equal(keys[2], "context");
});

test("research falls back to the specific subject words when the full request finds nothing", async () => {
  const searches = [];
  const fetchJson = async (url) => {
    const params = new URL(url).searchParams;
    if (params.get("list") === "search") {
      const text = params.get("srsearch");
      searches.push(text);
      return { query: { search: text === "microservice" ? [{ title: "Microservices" }] : [{ title: "Code review" }, { title: "Graphic design" }] } };
    }
    const title = params.get("titles");
    return { query: { pages: [{ title, extract: `${"In software engineering, a microservice architecture organizes an application into loosely coupled services. ".repeat(8)}`, fullurl: `https://en.wikipedia.org/wiki/${title}` }] } };
  };
  const previous = process.env.SLIDEFORGE_DISABLE_WEB_RESEARCH;
  delete process.env.SLIDEFORGE_DISABLE_WEB_RESEARCH;
  try {
    const topic = "Engineering design review of a microservice platform";
    const { result } = await researchTopic({ query: topic, keywords: topicKeywords(topic), fetchJson, fresh: true });
    assert.equal(result?.title, "Microservices");
    assert.equal(searches.at(-1), "microservice", "last search uses only the specific word");
  } finally {
    if (previous !== undefined) process.env.SLIDEFORGE_DISABLE_WEB_RESEARCH = previous;
  }
});

test("the definition is a sentence whose subject is the topic, not one that merely mentions a topic word", async () => {
  const { buildKnowledge } = await import("../../src/lib/generate/summarize.ts");
  // Seen on a real deck (2026-12-11): a solar park "is the third largest" opened "Solar energy in India" as its definition.
  const doc = toSourceDocument({
    title: "Solar power in India",
    url: "https://example.org/solar-india",
    extract: "The Bhadla Solar Park in Rajasthan, with a capacity of 2.2 GW, is the third largest solar park worldwide. Solar energy in India is a fast-growing industry that supplies a growing share of the country's electricity.",
    language: "en",
    retrievedAt: "2026-12-11T00:00:00.000Z",
  });
  const knowledge = buildKnowledge([doc], topicKeywords("Solar energy in India"));
  assert.match(knowledge.definition?.text ?? "", /^Solar energy in India is/);
});

test("a slide nobody wrote gets the source sentences that name its own subject, none said elsewhere", async () => {
  const { pointsFor } = await import("../../src/lib/generate/summarize.ts");
  // Seen on a no-key deck (2026-12-11): eight renamed or added slides ("AI in healthcare", "Deep learning") were a bare title.
  const doc = toSourceDocument({ title: "Solar power", url: "https://example.org/solar", extract: EXTRACT, language: "en", retrievedAt: "2026-12-11T00:00:00.000Z" });
  const grid = pointsFor([doc], "Solar and the grid", "Solar power", []);
  assert.ok(grid.length >= 2, JSON.stringify(grid));
  assert.ok(grid.every((point) => /grid|forecast|operator/i.test(point.text) || /Grid/.test(point.locator)), JSON.stringify(grid));
  const said = pointsFor([doc], "Solar and the grid", "Solar power", grid.map((point) => point.text));
  assert.ok(said.every((point) => !grid.some((g) => g.text === point.text)));
  assert.deepEqual(pointsFor([doc], "Volcanoes", "Solar power", []), []);
});

test("shortening never cuts a list before its last item", async () => {
  const { compressClean } = await import("../../src/lib/generate/summarize.ts");
  const out = compressClean("Artificial intelligence projects can be guided by ethical considerations during the design, development, and implementation of an AI system to ensure fairness, accountability and transparency for everyone affected.", 20);
  assert.ok(out === null || !/design, development\.?$/.test(out), out);
});

test("a clause break never ends on a lead-in or inside a list", async () => {
  const { shortenAtBreak } = await import("../../src/lib/text.ts");
  assert.equal(shortenAtBreak("Measures can involve tradeoffs, for example, transitioning from coal to bioenergy reduces the carbon footprint but uses more land.", 8), "Measures can involve tradeoffs.");
  assert.equal(shortenAtBreak("Projects can be guided by ethical considerations during the design, development, and implementation of an AI system.", 14), null);
  assert.equal(shortenAtBreak("Prices fell sharply in 2023, and demand recovered within a year across most markets.", 6), "Prices fell sharply in 2023.");
  // A side clause or an aside is never kept without the sentence's main clause (2026-12-13).
  assert.equal(shortenAtBreak("When needing to use this stored energy, an organism's cells then metabolize the organic compounds through respiration.", 12), null);
  assert.equal(shortenAtBreak("If the input is an iterator, then fully consuming the islice advances the input iterator by the given steps.", 10), null);
  assert.equal(shortenAtBreak("Climate change, along with habitat destruction and pollution, is projected to drive many species to extinction this century.", 10), null);
});
