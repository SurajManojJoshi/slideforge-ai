import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { buildPptx } from "../../src/lib/pptx/build.ts";
import { getTheme } from "../../src/lib/themes.ts";
import { convertContentForLayout, isContentCompatible } from "../../src/lib/layout-intelligence.ts";

const source = {
  title: "Why now",
  body: "Leadership is asked to align on one plan.",
  bullets: [
    "Customers are consolidating spend and demanding proof of outcomes.",
    "Margin pressure is shifting the question from growth to profitable growth.",
    "Competitive differentiation is eroding as capabilities become standardised.",
    "The operating model still rewards volume over retention and quality.",
  ],
};

async function slideTexts(buffer, count) {
  const zip = await JSZip.loadAsync(buffer);
  const out = [];
  for (let n = 1; n <= count; n += 1) {
    const xml = await zip.file(`ppt/slides/slide${n}.xml`).async("string");
    out.push([...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(" "));
  }
  return out;
}

const SWITCHABLE = ["timeline", "process", "cards", "table", "two-column", "before-after", "research-findings"];

test("switching a bullets slide to any derivable layout exports real content (regression: used to export blank slides)", async () => {
  const slides = SWITCHABLE.map((layout) => {
    const converted = convertContentForLayout(source, layout, "bullets");
    assert.equal(isContentCompatible(layout, converted.content), true, layout);
    return { layout, title: source.title, content: converted.content, notes: "n" };
  });
  const { buffer } = await buildPptx({ title: "switch", slides, theme: getTheme("minimal-light") });
  const texts = await slideTexts(buffer, slides.length);
  texts.forEach((text, index) => {
    assert.ok(/Customers are consolidating/.test(text), `${SWITCHABLE[index]} slide shows the original point in the exported file`);
  });
});

test("control: the unconverted layout switch really was blank (proves the test can detect the bug)", async () => {
  const slides = ["timeline", "process", "cards"].map((layout) => ({ layout, title: source.title, content: source, notes: "n" }));
  const { buffer } = await buildPptx({ title: "blank", slides, theme: getTheme("minimal-light") });
  const texts = await slideTexts(buffer, slides.length);
  for (const text of texts) assert.ok(!/Customers are consolidating/.test(text), "no body content without conversion");
});
