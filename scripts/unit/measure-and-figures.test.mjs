import test from "node:test";
import assert from "node:assert/strict";
import { estimateTextHeight, wordWidthEm } from "../../src/lib/text.ts";
import { fitFontSize } from "../../src/lib/design/scene.ts";
import { proseSeries } from "../../src/lib/generate/evidence.ts";

test("text is measured in the theme font: narrow faces keep their size, wide faces wrap sooner, words never split", () => {
  // Measured advances (FreeType): Calibri runs narrower than the old flat 0.51 em, bold Verdana wider.
  assert.ok(wordWidthEm("telecommuting", "Calibri") < 13 * 0.51);
  assert.ok(wordWidthEm("telecommuting", "Verdana, Geneva, sans-serif", true) > 13 * 0.51);
  assert.equal(wordWidthEm("word", "Some Custom Font"), null, "unknown fonts fall back to the flat estimate");
  const line = "Remote work is the practice of working at or from one's home";
  const calibri = estimateTextHeight(line, { widthInches: 4, fontSizePt: 16, font: "Calibri" });
  const verdana = estimateTextHeight(line, { widthInches: 4, fontSizePt: 16, font: "Verdana", bold: true });
  assert.ok(verdana > calibri, "the wider face needs more lines");
  // A bold timeline title in a 124 pt column: the size must leave "telecommuting" whole on one line.
  const fit = fitFontSize({ text: "The terms telecommuting and telework were coined by Jack Nilles in 1973.", width: 124, height: 60, size: 14, font: "Verdana", bold: true });
  assert.ok(wordWidthEm("telecommuting", "Verdana", true) * fit.size <= 124, `split a word at ${fit.size} pt`);
  // A URL wraps after its hyphens, so it does not drag a reference list down to the minimum size.
  const url = fitFontSize({ text: "https://newatlas.com/peugeots-incredibly-frugal-electric-e-vivacity-scooter/13967/", width: 300, height: 40, size: 10, font: "Arial" });
  assert.equal(url.size, 10);
});

const doc = (text, locator = "Wikipedia: Climate change § Greenhouse gases") => ({ filename: "Wikipedia — Climate change", content: text, chunks: [{ id: "c", text, locator, tokens: 0 }], numericSeries: [] });

test("shares stated in a sentence become a chartable series; mixed or comparative figures do not", () => {
  const [gases] = proseSeries(doc("Of these emissions, 75% was CO2, 18% was methane, 4% was nitrous oxide, and 2% was fluorinated gases."), ["emissions"]);
  assert.deepEqual(gases.labels, ["CO2", "Methane", "Nitrous oxide", "Fluorinated gases"]);
  assert.deepEqual(gases.values, [75, 18, 4, 2]);
  assert.equal(gases.unit, "%");
  assert.equal(gases.name, "Greenhouse gases");
  const [countries] = proseSeries(doc("By country, the percentage of workers that worked from home was highest in Finland (25.1%), Luxembourg (23.1%), Ireland (21.5%), Austria (18.1%), and the Netherlands (17.8%).", "Wikipedia: Remote work § Statistics"));
  assert.deepEqual(countries.labels, ["Finland", "Luxembourg", "Ireland", "Austria", "Netherlands"]);
  assert.equal(countries.name, "", "a generic heading leaves the name to the deck topic");
  const [us] = proseSeries(doc("Gallup found in February 2023 that, among remote-capable employees in the U.S., 20% worked on-site, 28% exclusively remote and 52% hybrid.", "Wikipedia: Remote work § Statistics › United States"));
  assert.deepEqual(us.labels, ["On-site", "Exclusively remote", "Hybrid"]);
  assert.equal(us.name, "Remote work: United States", "a place alone does not say what was counted");
  // A rise over time and figures of different things are not categories of one whole.
  assert.equal(proseSeries(doc("Between 1789 and 1793, the annual deficit increased from 10% to 64% of gross national product, while annual inflation reached 3,500% after a poor harvest.")).length, 0);
  assert.equal(proseSeries(doc('The ocean holds "97% of the total water on the planet; 78% of global precipitation occurs over the ocean, and it is the source of 86% of global evaporation".')).length, 0);
});
