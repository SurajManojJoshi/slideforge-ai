import test from "node:test";
import assert from "node:assert/strict";
import { suggestTitle } from "../../src/lib/documents/title.ts";

test("title of a rebuilt deck: first slide's first line (PowerPoint)", () => {
  assert.equal(
    suggestTitle({ sections: ["Riverbend Community Garden Plan\nPrepared for the council"], content: "Slide 1: Riverbend Community Garden Plan", filename: "riverbend-garden.pptx" }),
    "Riverbend Community Garden Plan",
  );
});

test("title: first real line of the text, skipping 'Slide 1:' / page labels and numbers", () => {
  assert.equal(suggestTitle({ content: "Slide 1: Night Market Food Safety Briefing\nWhy this briefing", filename: "x.docx" }), "Night Market Food Safety Briefing");
  assert.equal(suggestTitle({ sections: ["12\nPage 3\nSolar Lantern Library Handbook"], filename: "x.pdf" }), "Solar Lantern Library Handbook");
  assert.equal(suggestTitle({ content: "Quarterly results:\nmore", filename: "x.txt" }), "Quarterly results");
});

test("title: long first lines are shortened at a word; empty files fall back to a tidy file name", () => {
  const long = "A very long opening sentence that keeps going well past what anyone would use as the title of a presentation deck";
  const title = suggestTitle({ content: long, filename: "x.pdf" });
  assert.ok(title.length <= 91 && title.endsWith("…") && !title.includes("  "), title);
  assert.equal(suggestTitle({ content: "", filename: "night-market_briefing.docx" }), "Night market briefing");
  assert.equal(suggestTitle({ filename: ".pptx" }), "Your presentation");
});
