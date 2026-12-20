import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { applyLanguageTag, exportLanguageTag, deckSampleText } from "../../src/lib/pptx/enhance.ts";
import { buildPptx } from "../../src/lib/pptx/build.ts";
import { validatePptxArchive } from "../../src/lib/pptx/validate.ts";
import { buildBlueprint } from "../../src/lib/generate/blueprint.ts";
import { getTheme } from "../../src/lib/themes.ts";

const hindiText = "यह प्रस्तुति तिमाही बिक्री समीक्षा के बारे में है। हम ग्राहकों की जरूरतों और बाजार के रुझानों पर चर्चा करेंगे और अगले कदम तय करेंगे।";

async function sampleDeck() {
  const bp = buildBlueprint({ topic: "Quarterly sales review", audience: "Leadership", purpose: "Inform", tone: "professional", slideTarget: 8, documents: [] });
  const slides = bp.slides.map((s) => ({ layout: s.layout, title: s.title, content: s.content, notes: s.notes, eyebrow: s.eyebrow, sources: s.sources }));
  const built = await buildPptx({ title: "Lang test", slides, theme: getTheme("minimal-light") });
  return { built, count: slides.length };
}
const parts = async (buf) => {
  const zip = await JSZip.loadAsync(buf);
  const out = {};
  for (const name of Object.keys(zip.files)) if (/^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/.test(name)) out[name] = await zip.file(name).async("string");
  return { zip, out };
};

test("exportLanguageTag: explicit choice wins, detection needs confident non-English text, English stays null", () => {
  assert.equal(exportLanguageTag("Hindi", ""), "hi-IN");
  assert.equal(exportLanguageTag("Chinese", ""), "zh-CN");
  assert.equal(exportLanguageTag("English", "Quarterly review of sales"), null);
  assert.equal(exportLanguageTag(undefined, "A plain English paragraph about quarterly sales results and what to do next."), null);
  assert.equal(exportLanguageTag(undefined, hindiText), "hi-IN", "detected from the slide text when no language was chosen");
  assert.equal(exportLanguageTag(undefined, "ok"), null, "too little text to judge");
  assert.equal(exportLanguageTag("not-a-language", ""), null);
});

test("English (default) decks are returned untouched — same buffer instance", async () => {
  const { built } = await sampleDeck();
  for (const tag of [null, undefined, "en-US", "", "bad tag!"]) {
    const result = await applyLanguageTag(built.buffer, tag);
    assert.equal(result.buffer, built.buffer, `tag=${String(tag)}`);
    assert.equal(result.changedRuns, 0);
  }
});

test("a Latin-script language (Spanish) is tagged across the whole deck: every en-US run replaced, nothing else changed", async () => {
  const { built, count } = await sampleDeck();
  const before = await parts(built.buffer);
  const totalBefore = Object.values(before.out).reduce((n, xml) => n + (xml.match(/lang="en-US"/g) ?? []).length, 0);
  assert.ok(totalBefore > 100, `baseline has many en-US runs (${totalBefore})`);

  const result = await applyLanguageTag(built.buffer, "es-ES");
  assert.equal(result.changedRuns, totalBefore);
  const after = await parts(result.buffer);
  for (const [name, xml] of Object.entries(after.out)) {
    assert.equal((xml.match(/lang="en-US"/g) ?? []).length, 0, `${name} has no en-US left`);
    assert.equal(xml.replace(/lang="es-ES"/g, 'lang="en-US"'), before.out[name], `${name}: only lang attributes differ`);
  }
  // Untouched parts are byte-identical and the package order is preserved.
  assert.deepEqual(Object.keys(after.zip.files), Object.keys(before.zip.files));
  assert.ok(after.zip.file("[Content_Types].xml"), "content-types part still present");
  assert.equal(Object.keys(after.zip.files)[0], Object.keys(before.zip.files)[0], "first entry unchanged");
  const integrity = await validatePptxArchive(result.buffer, count);
  assert.equal(integrity.ok, true, JSON.stringify(integrity.problems));
});

test("deckSampleText gathers titles and body text for detection", () => {
  const text = deckSampleText([{ title: "T1", content: { body: "B1", bullets: ["x", "y"] } }, { title: "T2", content: {} }]);
  assert.match(text, /T1 B1 x y/);
  assert.match(text, /T2/);
});

test("a non-Latin language (Hindi) is tagged per run: Devanagari runs become hi-IN, English runs stay en-US", async () => {
  const bp = buildBlueprint({ topic: "तिमाही बिक्री समीक्षा", audience: "नेतृत्व टीम", purpose: "सूचित करना", tone: "professional", slideTarget: 8, documents: [], language: "Hindi" });
  const slides = bp.slides.map((s) => ({ layout: s.layout, title: s.title, content: s.content, notes: s.notes, eyebrow: s.eyebrow, sources: s.sources }));
  const built = await buildPptx({ title: "hi", slides, theme: getTheme("minimal-light") });
  const before = await parts(built.buffer);
  const result = await applyLanguageTag(built.buffer, "hi-IN");
  const after = await parts(result.buffer);
  let hindiRuns = 0;
  let englishRuns = 0;
  for (const [name, xml] of Object.entries(after.out)) {
    for (const run of xml.match(/<a:r>[\s\S]*?<\/a:r>/g) ?? []) {
      const text = run.match(/<a:t>([\s\S]*?)<\/a:t>/)?.[1] ?? "";
      const hasDevanagari = /\p{Script=Devanagari}/u.test(text);
      if (hasDevanagari) {
        hindiRuns += 1;
        assert.match(run, /lang="hi-IN"/, `Hindi run tagged in ${name}: ${text.slice(0, 30)}`);
      } else if (/lang="/.test(run)) {
        englishRuns += 1;
        assert.match(run, /lang="en-US"/, `non-Hindi run keeps en-US in ${name}: ${text.slice(0, 30)}`);
      }
    }
    assert.equal(xml.replace(/lang="hi-IN"/g, 'lang="en-US"'), before.out[name], `${name}: only lang attributes differ`);
  }
  assert.ok(hindiRuns > 10, `some Hindi runs found (${hindiRuns})`);
  assert.ok(englishRuns > 10, `English narrative runs preserved (${englishRuns})`);
  assert.ok(result.changedRuns >= hindiRuns, "every Hindi run changed");
});
