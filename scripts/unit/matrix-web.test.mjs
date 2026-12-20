import test from "node:test";
import assert from "node:assert/strict";
import { buildPptx } from "../../src/lib/pptx/build.ts";
import { getTheme } from "../../src/lib/themes.ts";
import { buildDeckMatrix } from "../../src/lib/pptx/matrix.ts";
import { extractReadable, parseDuckDuckGo, parseSearxng, researchWebPages, robotsAllows } from "../../src/lib/generate/web-pages.ts";
import { repairCrowding, shorten, verifyAndRepair } from "../../src/lib/pptx/matrix-repair.ts";

const longDetail = "Pilot chargers were installed at council depots, then opened to residents, which showed demand and guided the next phase of the plan";
const crowded = () => ({
  id: "t",
  layout: "timeline",
  title: "Demonstration projects grew into a plan",
  content: {
    timeline: ["2019", "2020", "2021", "2022", "2023"].map((period) => ({ period, title: `Phase ${period}`, detail: longDetail })),
    bullets: ["Usage doubled every year across all public sites", "Fast chargers carried most of the energy delivered", "Residents asked for chargers near flats", "Depots shared sites with the public network"],
  },
});

test("findYear tells a year from a count (regression: '1000 free charging stations' became the year 1000)", async () => {
  const { findYear } = await import("../../src/lib/text.ts");
  assert.equal(findYear("Coulomb Technologies has announced to provide 1000 free public charging stations by 2010")?.year, 2010);
  assert.equal(findYear("Coulomb Technologies has announced to provide 1000 free public charging stations"), null);
  assert.equal(findYear("Over 2000 chargers were built in 2015")?.year, 2015);
  assert.equal(findYear("Park & Charge was founded in 1992 by members")?.year, 1992);
  assert.equal(findYear("2008: Portland General Electric installs 12 stations")?.year, 2008);
  assert.equal(findYear("In 2008 Portland General Electric installed stations")?.year, 2008);
  assert.equal(findYear("The Magna Carta of 1215 limited royal power")?.year, 1215);
  assert.equal(findYear("the 1990s saw rapid growth")?.raw, "1990s");
});

test("pitch quality: deck type is not the subject, markdown keeps prose by heading, template text is flagged", async () => {
  const { understandTopic } = await import("../../src/lib/generate/understand.ts");
  assert.equal(understandTopic({ topic: "SlideForge AI investor pitch", audience: "Seed investors" }).subject, "SlideForge AI");
  assert.equal(understandTopic({ topic: "Acme pitch deck" }).subject, "Acme");
  assert.match(understandTopic({ topic: "How to make a pitch deck" }).subject, /pitch deck/, "a pitch deck as the subject stays");

  const { extractDocument } = await import("../../src/lib/documents/extract.ts");
  const md = "# Acme\n\nAcme turns invoices into paid cash within days for small firms everywhere.\n\n---\n\n## How it works\n\n- First the invoice is uploaded by the customer in one click.\n\n| Key | Value |\n| --- | --- |\n| A | B |\n\n```sh\nnpm run dev\n```\n\nSee [the docs](https://example.org/docs) for every detail of the setup.\n";
  const doc = await extractDocument({ filename: "README.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
  const all = doc.chunks.map((chunk) => chunk.text).join(" ");
  assert.doesNotMatch(all, /---|\||npm run|https:/, "rules, tables, code and link targets are gone");
  assert.ok(doc.chunks.some((chunk) => chunk.locator === "README.md § How it works" && /First the invoice/.test(chunk.text)), JSON.stringify(doc.chunks.map((c) => c.locator)));

  const { truncate } = await import("../../src/lib/text.ts");
  assert.equal(truncate("Acme turns a topic into a deck, checks the layout, repairs what fails, then exports a genuine editable file", 80), "Acme turns a topic into a deck, checks the layout, repairs what fails…");

  const { TO_FILL } = await import("../../src/lib/generate/arcs.ts");
  const slides = [{ id: "g", layout: "cards", title: "Business model", content: { cards: [{ title: "Who pays", body: "The buyer." }, { title: "Pricing", body: "The price." }], footnote: TO_FILL } }];
  const { buffer } = await buildPptx({ title: "facts", slides, theme: getTheme("minimal-light") });
  const facts = (await buildDeckMatrix(buffer, slides, [])).rows[0].checks.find((check) => check.id === "facts");
  assert.equal(facts.pass, false, "template guidance is flagged even where the layout draws no footnote");

  // Both passed as 100 on 2026-12-11: a process slide with no steps, and the bullets layout's note printed as text.
  const blank = [
    { id: "p", layout: "process", title: "How AI works", content: { title: "How AI works" } },
    { id: "b", layout: "bullets", title: "Machine learning", content: { body: "Land three sharp points with context", bullets: ["Models learn from examples"] } },
    { id: "ok", layout: "bullets", title: "Deep learning", content: { bullets: ["Many layers learn features"] } },
    // A hub draws its spokes from bullets: filled, though its own fields (cards, kicker) are empty.
    { id: "hub", layout: "hub", title: "AI in healthcare", content: { bullets: ["Reads scans", "Flags sepsis early", "Drafts notes"] } },
  ];
  const built = await buildPptx({ title: "blank", slides: blank, theme: getTheme("minimal-light") });
  const content = (await buildDeckMatrix(built.buffer, blank, [])).rows.map((row) => row.checks.find((check) => check.id === "content").pass);
  assert.deepEqual(content, [false, false, true, true]);
});

test("an ellipsis cut never ends on a little word", () => {
  assert.equal(shorten("Park and Charge was founded in 1992 by members of the Swiss electric vehicle association", 11), "Park and Charge was founded in 1992 by members…");
});

test("shorten cuts at a sentence or clause before falling back to an ellipsis", () => {
  assert.equal(shorten("Short line.", 10), "Short line.");
  assert.equal(shorten("Chargers went in first. Then residents used them every single day of the week.", 6), "Chargers went in first.");
  assert.equal(shorten("Pilot chargers were installed at depots, then opened to residents, which showed demand", 10), "Pilot chargers were installed at depots, then opened to residents");
  assert.match(shorten("one two three four five six seven eight nine ten eleven twelve", 5), /^one two three four five…$/);
});

test("crowding repair removes side points competing with the visual first, and says so", () => {
  const { content, actions } = repairCrowding(crowded().content, 30);
  assert.equal(content.bullets, undefined);
  assert.equal(content.timeline.length, 5, "the visual itself is kept whole");
  assert.match(actions[0], /Removed 4 side point\(s\) competing with the timeline/);
});

test("verify-and-repair: a crowded slide is fixed and re-measured; locked slides and plain exports are untouched", async () => {
  const build = (list) => buildPptx({ title: "repair", slides: list, theme: getTheme("minimal-light") });
  const review = () => [];
  const before = await verifyAndRepair({ slides: [crowded()], review, build, passes: 0 });
  assert.equal(before.matrix.rows[0].checks.find((c) => c.id === "crowding").pass, false, `crowded to start (${before.matrix.rows[0].words} words)`);
  assert.equal(before.changed.length, 0, "measure-only never changes a slide");

  const after = await verifyAndRepair({ slides: [crowded()], review, build, passes: 2 });
  assert.equal(after.matrix.rows[0].checks.find((c) => c.id === "crowding").pass, true, `fixed (${after.matrix.rows[0].words} words)`);
  assert.equal(after.changed.length, 1);
  assert.ok(after.matrix.rows[0].fixed?.length, "the fix is listed on the matrix row");

  const locked = await verifyAndRepair({ slides: [{ ...crowded(), locked: true }], review, build, passes: 2 });
  assert.equal(locked.changed.length, 0, "a locked slide is never changed");
});

test("deck matrix reads the built file: headline, placement, content type, visual, fonts, checks", async () => {
  const slides = [
    { id: "a", layout: "cards", title: "It never invents a number", content: { cards: [{ title: "Charts from files", body: "Drawn only from uploaded series." }, { title: "Gaps stay visible", body: "Missing figures become slots." }, { title: "Words only", body: "The model never sets numbers." }] }, notes: "n" },
    { id: "b", layout: "table", title: "Level on the core", content: { table: { headers: ["Capability", "Status"], rows: [["Export", "Shipped"], ["Sharing", "Not yet"]] } }, notes: "n" },
  ];
  const { buffer } = await buildPptx({ title: "matrix", slides, theme: getTheme("minimal-light") });
  const matrix = await buildDeckMatrix(buffer, slides, [{ slideId: "b", code: "x", severity: "major", message: "Broken table" }]);
  assert.equal(matrix.rows.length, 2);
  assert.equal(matrix.rows[0].headline, "It never invents a number");
  assert.match(matrix.rows[0].headlinePlacement, /^Top/);
  assert.match(matrix.rows[0].contentType, /Cards \(3\)/);
  assert.match(matrix.rows[1].visual, /Table/);
  assert.ok(matrix.fonts.length >= 1, "fonts read from the file");
  assert.ok(matrix.rows[0].positions.length >= 4, "every text frame has a position");
  assert.equal(matrix.rows[0].pass, true, JSON.stringify(matrix.rows[0].checks.filter((c) => !c.pass)));
  assert.equal(matrix.rows[1].checks.find((c) => c.id === "review").pass, false, "an open major issue fails that slide");
  assert.equal(matrix.verdict, "attention");
});

test("robots.txt: longest rule wins, Allow wins a tie, other agents' rules ignored", () => {
  const robots = "User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /private/\nAllow: /private/open\nDisallow: /*.json$\n";
  assert.equal(robotsAllows(robots, "/news/story"), true);
  assert.equal(robotsAllows(robots, "/private/x"), false);
  assert.equal(robotsAllows(robots, "/private/open/page"), true);
  assert.equal(robotsAllows(robots, "/data.json"), false);
  assert.equal(robotsAllows("User-agent: *\nDisallow: /", "/anything"), false);
  assert.equal(robotsAllows("", "/anything"), true);
});

test("DuckDuckGo results: real links decoded, ads skipped", () => {
  const html = `<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fsolar&amp;rut=1">Solar</a>
    <a class="result__a" href="https://duckduckgo.com/y.js?ad_domain=ads.com">Ad</a>`;
  assert.deepEqual(parseDuckDuckGo(html), ["https://example.org/solar"]);
});

test("SearXNG: its results are searched first, DuckDuckGo only when it has none", async () => {
  assert.deepEqual(parseSearxng('{"results":[{"url":"https://good.org/solar","title":"t"},{"title":"no url"}]}'), ["https://good.org/solar"]);
  assert.deepEqual(parseSearxng("<html>403 Forbidden</html>"), []);
  const paragraph = "Solar power converts sunlight into electricity with photovoltaic panels on roofs and in large solar farms. ";
  const page = `<title>Solar power explained</title><article>${`<p>${paragraph.repeat(2)}</p>`.repeat(5)}</article>`;
  const requested = [];
  const fetcher = async (url) => (requested.push(url), url === "https://good.org/solar" || url === "https://other.org/solar" ? { body: page, finalUrl: url } : null);
  const searched = [];
  const previous = process.env.SLIDEFORGE_SEARXNG_URL;
  process.env.SLIDEFORGE_SEARXNG_URL = "http://localhost:8080";
  try {
    const found = await researchWebPages({ query: "solar power", keywords: ["solar", "power"], fetcher, searchFetcher: async (url) => (searched.push(url), '{"results":[{"url":"https://good.org/solar"}]}') });
    assert.equal(searched[0], "http://localhost:8080/search?q=solar+power&format=json&language=en");
    assert.deepEqual(found.documents.map((document) => document.meta.url), ["https://good.org/solar"]);
    assert.ok(!requested.some((url) => url.includes("duckduckgo")), "DuckDuckGo is not asked when SearXNG answered");
    const ddg = "https://html.duckduckgo.com/html/?q=solar%20power";
    const fallback = await researchWebPages({ query: "solar power", keywords: ["solar", "power"], fetcher: async (url) => (url === ddg ? { body: `<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fother.org%2Fsolar">a</a>`, finalUrl: url } : fetcher(url)), searchFetcher: async () => null });
    assert.deepEqual(fallback.documents.map((document) => document.meta.url), ["https://other.org/solar"]);
  } finally {
    if (previous === undefined) delete process.env.SLIDEFORGE_SEARXNG_URL;
    else process.env.SLIDEFORGE_SEARXNG_URL = previous;
  }
});

test("readable text keeps headings and paragraphs, drops scripts, nav and cookie banners", () => {
  const html = `<html><head><title>Solar power | Energy Site</title><script>var x = "<p>hidden script text that is long enough to count as a paragraph</p>";</script></head>
    <body><nav><p>Home About Contact and many other navigation links that should never appear</p></nav>
    <article><h2>How panels work</h2><p>Photovoltaic panels turn sunlight into electricity using layers of silicon cells.</p>
    <p>We use cookies to improve your experience on this website, please accept them all.</p></article></body></html>`;
  const { title, text } = extractReadable(html);
  assert.equal(title, "Solar power", "the site-name suffix is dropped");
  assert.match(text, /== How panels work ==/);
  assert.match(text, /Photovoltaic panels/);
  assert.doesNotMatch(text, /hidden script|navigation links|cookies/);
});

test("web research: robots-blocked and off-topic pages are dropped, on-topic page becomes an attributed source", async () => {
  const paragraph = "Solar power converts sunlight into electricity with photovoltaic panels on roofs and in large solar farms. ";
  const pages = {
    "https://html.duckduckgo.com/html/?q=solar%20power": `<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fgood.org%2Fsolar">a</a><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fblocked.org%2Fsolar">b</a><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fofftopic.org%2Fcats">c</a>`,
    "https://blocked.org/robots.txt": "User-agent: *\nDisallow: /",
    "https://good.org/solar": `<title>Solar power explained</title><article>${`<p>${paragraph.repeat(2)}</p>`.repeat(5)}</article>`,
    "https://blocked.org/solar": `<title>Solar</title><article>${`<p>${paragraph.repeat(2)}</p>`.repeat(5)}</article>`,
    "https://offtopic.org/cats": `<title>Cats</title><article>${"<p>Cats sleep for most of the day and enjoy warm windowsills in the afternoon sun.</p>".repeat(12)}</article>`,
  };
  const requested = [];
  const fetcher = async (url) => {
    requested.push(url);
    return url in pages ? { body: pages[url], finalUrl: url } : null;
  };
  // A page that mentions the topic but is titled for something else is not read (2026-12-13).
  pages["https://html.duckduckgo.com/html/?q=solar%20power"] += `<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Felsewhere.org%2Froofs">d</a>`;
  pages["https://elsewhere.org/roofs"] = `<title>Choosing a roof for an old house</title><article>${`<p>${paragraph.repeat(2)}</p>`.repeat(5)}</article>`;
  const { documents } = await researchWebPages({ query: "solar power", keywords: ["solar", "power"], fetcher });
  assert.equal(documents.length, 1);
  assert.equal(documents[0].meta.url, "https://good.org/solar");
  assert.equal(documents[0].meta.provider, "web");
  assert.match(documents[0].chunks[0].locator, /^good\.org: Solar power explained/);
  assert.equal(documents[0].numericSeries.length, 0, "web text never becomes chart data");
  assert.ok(!requested.includes("https://blocked.org/solar"), "a page robots.txt forbids is never fetched");
});
