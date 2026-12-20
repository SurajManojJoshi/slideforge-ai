import test from "node:test";
import assert from "node:assert/strict";
import { paperDeck, readPaper } from "../../src/lib/generate/paper.ts";
import { buildBlueprint } from "../../src/lib/generate/blueprint.ts";
import { ENGLISH_LABELS } from "../../src/lib/i18n/languages.ts";

// A two-column paper as a PDF extracts it: wrapped and hyphenated lines, a watermark opening each page, a table whose cells
// name topics, a figure caption and a footnote.
const PAGE_1 = [
  "Preprint",
  "Learning to Route Parcels",
  "With Graph Networks",
  "Asha Rao, 1 Ben Cole 2",
  "1 Northfield University",
  "2 Parcel Research Lab",
  "Abstract",
  "Parcel routing decides the path of each parcel through a",
  "depot network. In this paper, we propose a graph network",
  "that learns routing from past deliveries.",
  "Introduction",
  "Routing parcels by hand is a time-consuming task for depot",
  "planners. The problem grows with every new depot in the",
  "network. To summarize, our contributions include:",
  "• We build the first public dataset of depot routes.",
  "• We design a graph network that routes parcels end to end.",
  "1code will be released soon",
  "Copyright © 2026, Example Press. All rights reserved.",
  "Related Work",
  "Previous routing systems rely on hand-written rules (Lee et al. 2019).",
  "Existing learned approaches treat each depot as an isola-",
  "ted problem without sharing knowledge.",
].join("\n");
const PAGE_2 = [
  "Preprint",
  "Approach",
  "Our model is based on a message-passing encoder over the",
  "depot graph. We train the encoder with a ranking loss that",
  "compares candidate routes.",
  "Experiments",
  "Dataset",
  "The dataset contains 12,000 routes collected from 40 depots",
  "over two years. Each route was annotated with its delivery time.",
  "Topic",
  "Approach",
  "Dataset",
  "0.81",
  "Table 1: Routes per topic.",
  "Baselines",
  "We compare with a shortest-path baseline and a rule-based",
  "baseline used by planners today. Both baselines are compared",
  "against our model on the same test set of 2,000 routes.",
  "Results",
  "Our model outperforms both baselines and reduces delivery",
  "time by 14% on average. Results show the largest improvement",
  "at the busiest depots. Figure 2: Delivery time by depot size.",
  "Conclusion",
  "In this paper, we presented a graph network for parcel rout-",
  "ing. Experiment results show that it outperforms rule-based",
  "routing. In the future, we plan to extend the model to live",
  "traffic data.",
  "References",
  "Lee, J. 2019. Rules for routing. Journal of Depots.",
].join("\n");
const PAGE_3 = ["Preprint", "Appendix", "Extra tables."].join("\n");
const CONTENT = [PAGE_1, PAGE_2, PAGE_3].join("\n\n");
const doc = { filename: "routing.pdf", content: CONTENT, chunks: [{ id: "c1", text: CONTENT, locator: "routing.pdf p.1", tokens: 10 }], numericSeries: [] };

test("paper: reads title, authors and sections; drops the watermark, footnotes, copyright and table cells", () => {
  const paper = readPaper(CONTENT);
  assert.ok(paper);
  assert.equal(paper.title, "Learning to Route Parcels With Graph Networks");
  assert.equal(paper.authors, "Asha Rao, Ben Cole");
  assert.equal(paper.affiliations, "Northfield University · Parcel Research Lab");
  assert.deepEqual(
    paper.sections.map((section) => section.heading),
    ["Abstract", "Introduction", "Related Work", "Approach", "Experiments", "Dataset", "Baselines", "Results", "Conclusion"],
  );
  const text = paper.sections.map((section) => section.body).join(" ");
  assert.doesNotMatch(text, /Preprint|1code|Copyright|0\.81|Figure 2/);
  assert.match(text, /isolated problem/); // a hyphenated line break is one word again
  assert.match(text, /rule-based baseline/); // a compound keeps its hyphen
});

test("paper: text that is not a paper is left to the other storylines", () => {
  assert.equal(readPaper("Garden plan\nWhy the garden matters\nFresh vegetables for 120 families."), null);
});

test("paper: one slide per topic, in talk order, from anywhere in the paper", () => {
  const deck = paperDeck({ documents: [doc], topic: "", target: 14, labels: ENGLISH_LABELS });
  assert.ok(deck);
  const titles = deck.slides.map((slide) => slide.title);
  assert.equal(titles[0], "Learning to Route Parcels With Graph Networks");
  assert.equal(deck.slides[0].content.subtitle, "Asha Rao, Ben Cole");
  const bullets = (title) => deck.slides.find((slide) => slide.title === title)?.content.bullets ?? [];
  // The paper's own list of contributions, not any sentence that mentions the word.
  assert.deepEqual(bullets("Contributions"), ["We build the first public dataset of depot routes.", "We design a graph network that routes parcels end to end."]);
  assert.ok(bullets("Dataset").some((point) => /12,000 routes/.test(point)));
  assert.ok(bullets("Results").some((point) => /reduces delivery time by 14%/.test(point)));
  // A single future-work sentence closes the conclusion instead of padding a slide of its own.
  assert.ok(titles.includes("Conclusion and future work"));
  assert.ok(bullets("Conclusion and future work").some((point) => /^In the future, we plan to extend the model to live traffic data\.$/.test(point)));
  // Talk order, whatever order the topics were selected in.
  assert.ok(titles.indexOf("Background") < titles.indexOf("Contributions") && titles.indexOf("Approach") < titles.indexOf("Results"));
  // No sentence is used twice, and every point credits the section it came from.
  const all = deck.slides.flatMap((slide) => slide.content.bullets ?? []);
  assert.equal(new Set(all).size, all.length);
  assert.ok(deck.slides.filter((slide) => slide.layout === "bullets").every((slide) => slide.sources.every((source) => / § /.test(source.locator))));
});

test("paper: a tight budget drops the least common topics first (Table 1 popularity × coverage)", () => {
  const deck = paperDeck({ documents: [doc], topic: "", target: 5, labels: ENGLISH_LABELS });
  assert.ok(deck);
  assert.ok(deck.slides.length <= 5);
  assert.ok(deck.dropped.includes("Conclusion and future work"));
  assert.ok(!deck.dropped.includes("Baselines"));
});

test("paper: the blueprint uses the paper storyline, even for a PDF-to-PPT rebuild", () => {
  for (const rebuild of [false, true]) {
    const blueprint = buildBlueprint({ topic: "Parcel routing", audience: "Researchers", purpose: "Present the paper", tone: "Academic", slideTarget: 12, documents: [doc], rebuild });
    assert.equal(blueprint.arc, "paper");
    assert.equal(blueprint.slides[0].title, "Learning to Route Parcels With Graph Networks");
  }
});

test("paper: its figures go on the slides they show, and a small results table becomes a chart", async () => {
  const { readTable } = await import("../../src/lib/documents/figures.ts");
  // Table cells as the PDF text layer gives them: close header words joined, a label joined to its first number.
  const line = (text, x0, y) => ({ text, x0, x1: x0 + text.length * 5, y, size: 10 });
  const table = readTable(
    [line("Features acc p", 60, 200), line("Ours 0.71", 60, 186), line("0.70", 140, 186), line("Rules 0.52", 60, 172), line("0.50", 140, 172), line("Random 0.10", 60, 158), line("0.11", 140, 158)],
    { x0: 50, x1: 300, top: 210, bottom: 150 },
  );
  assert.deepEqual(table, { headers: ["Features", "acc", "p"], rows: [["Ours", "0.71", "0.70"], ["Rules", "0.52", "0.50"], ["Random", "0.10", "0.11"]] });

  const figure = (label, caption, width, height, extra = {}) => ({ label, caption: `${label}: ${caption}`, page: 2, dataUrl: "data:image/png;base64,AA==", width, height, ...extra });
  const figures = [figure("Figure 1", "Overview of our routing approach.", 1100, 240), figure("Table 2", "Results on all depots.", 600, 400), figure("Table 3", "Accuracy of each method on held-out depots.", 500, 200, { table })];
  const deck = paperDeck({ documents: [{ ...doc, figures }], topic: "", target: 14, labels: ENGLISH_LABELS });
  const slide = (title) => deck.slides.find((entry) => entry.title === title);
  assert.equal(slide("Approach").content.image.caption, "Figure 1: Overview of our routing approach.");
  // A slide-wide figure leaves room for two points under it.
  assert.ok(slide("Approach").content.bullets.length <= 2);
  assert.equal(slide("Results").content.image.caption, "Table 2: Results on all depots.");
  const chart = deck.slides.find((entry) => entry.layout === "chart");
  assert.equal(chart.title, "Accuracy of each method");
  assert.deepEqual(chart.content.chart.data, [{ label: "Ours", value: 0.71 }, { label: "Rules", value: 0.52 }, { label: "Random", value: 0.1 }]);
  assert.equal(deck.slides.indexOf(chart), deck.slides.indexOf(slide("Results")) + 1);
});
