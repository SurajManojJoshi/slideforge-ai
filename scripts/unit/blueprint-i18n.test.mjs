import test from "node:test";
import assert from "node:assert/strict";
import { buildBlueprint } from "../../src/lib/generate/blueprint.ts";

const base = { topic: "Quarterly business review for the regional sales team", audience: "Executive leadership team", purpose: "Inform and align a decision", tone: "professional", slideTarget: 10 };

function doc(filename, text) {
  const paragraphs = text.split(/\n\n/);
  return { filename, content: text, numericSeries: [], pageCount: 1, chunks: paragraphs.map((t, i) => ({ id: `c${i}`, text: t, locator: `${filename} · p.${i + 1}`, tokens: t.length })) };
}
const find = (bp, key) => bp.slides.find((s) => s.key === key);
// Facts were extracted when the Sources slide can cite their locators (there are no speaker notes to count them in).
const retained = (bp) => (find(bp, "references")?.content.references ?? []).some((r) => r.label === "Locators cited in this deck" && r.locator);

test("English default keeps the exact original scaffolding strings", () => {
  const bp = buildBlueprint({ ...base, documents: [] });
  assert.equal(find(bp, "agenda").title, "What we will cover");
  assert.equal(find(bp, "agenda").eyebrow, "Agenda");
  assert.equal(find(bp, "qa").title, "Questions & discussion");
  assert.equal(find(bp, "qa").eyebrow, "Q&A");
  assert.equal(find(bp, "qa").content.eyebrow, undefined, "English output is unchanged: the exporter supplies the Q&A fallback");
  assert.ok(!bp.warnings.some((w) => /language/i.test(w)));
});

test("requested language localizes agenda, sources and Q&A titles", () => {
  const hi = buildBlueprint({ ...base, language: "Hindi", documents: [] });
  assert.equal(find(hi, "agenda").title, "हम क्या कवर करेंगे");
  assert.equal(find(hi, "agenda").content.title, "हम क्या कवर करेंगे");
  assert.equal(find(hi, "qa").title, "प्रश्न और चर्चा");
  assert.equal(find(hi, "qa").content.eyebrow, "प्रश्नोत्तर");
  const de = buildBlueprint({ ...base, language: "German", documents: [] });
  assert.equal(find(de, "qa").title, "Fragen und Diskussion");
  assert.notEqual(find(de, "title").content.footnote, find(buildBlueprint({ ...base, documents: [] }), "title").content.footnote, "date follows the language");
});

test("unsupported language falls back to English labels without crashing", () => {
  const bp = buildBlueprint({ ...base, language: "Klingon", documents: [] });
  assert.equal(find(bp, "agenda").title, "What we will cover");
});

const HINDI = "भारत की अर्थव्यवस्था तेजी से बढ़ रही है और यह वृद्धि कृषि और सेवा क्षेत्र में दिखाई देती है। इस वर्ष विकास दर सात प्रतिशत रही। सरकार ने बुनियादी ढांचे पर खर्च बढ़ाने की घोषणा की है।\n\nमहंगाई में गिरावट आई है और ग्रामीण मांग में सुधार हुआ है। निर्यात में भी पिछले वर्ष की तुलना में वृद्धि दर्ज की गई है।";
const CHINESE = "公司第三季度收入同比增长百分之十二，主要来自企业客户续约。客户流失率下降到百分之三。\n\n董事会批准了明年的扩张计划，并要求每季度审查一次进展。新产品线预计将在明年上半年发布。";

test("Hindi sources: facts are extracted and the language is detected when left on auto", () => {
  const bp = buildBlueprint({ ...base, documents: [doc("रिपोर्ट.pdf", HINDI)], autoLanguage: true });
  assert.ok(bp.warnings.some((w) => /Hindi/.test(w)), `warnings: ${bp.warnings}`);
  assert.ok(retained(bp), "Hindi extracts must be retained");
  assert.ok(bp.warnings.some((w) => /different language/.test(w)), "cross-language filtering skip is disclosed");
  assert.equal(find(bp, "qa").title, "प्रश्न और चर्चा");
  assert.equal(find(bp, "references").title, "स्रोत और प्रमाण");
});

test("explicit English choice is respected even with Hindi sources when auto is off", () => {
  const bp = buildBlueprint({ ...base, documents: [doc("रिपोर्ट.pdf", HINDI)], autoLanguage: false });
  assert.equal(find(bp, "qa").title, "Questions & discussion");
});

test("Chinese sources produce retained extracts instead of nothing", () => {
  const bp = buildBlueprint({ ...base, documents: [doc("季度报告.docx", CHINESE)], autoLanguage: true });
  const refs = find(bp, "references");
  assert.ok(refs, "references slide exists for grounded decks");
  assert.equal(refs.title, "资料来源与出处");
  assert.ok(retained(bp), "Chinese extracts must be retained");
});

test("English sources behave as before (extracts retained, no language warning)", () => {
  const english = "Revenue grew twelve percent in the third quarter, driven mainly by enterprise renewals. Churn fell to three percent after the onboarding redesign shipped.\n\nThe board approved the expansion plan for next year and asked for quarterly progress reviews.";
  const bp = buildBlueprint({ ...base, documents: [doc("q3.docx", english)], autoLanguage: true });
  assert.equal(find(bp, "qa").title, "Questions & discussion");
  assert.ok(!bp.warnings.some((w) => /appear to be written in/.test(w)));
  assert.ok(retained(bp), "English extracts must be retained");
});

test("same-language topic and source still use topic relevance gating", () => {
  const chineseTopic = { ...base, topic: "公司第三季度收入增长与客户续约情况" };
  const bp = buildBlueprint({ ...chineseTopic, documents: [doc("季度报告.docx", CHINESE)], autoLanguage: true });
  assert.ok(!bp.warnings.some((w) => /different language/.test(w)), `warnings: ${bp.warnings}`);
  assert.ok(retained(bp), "same-language extracts must be retained");
});

test("golden: English decks are identical to the output of the engine before the multilingual work", async () => {
  const { readFileSync } = await import("node:fs");
  const { cases } = await import("./fixtures/english-cases.mjs");
  const normalise = (text) => text.replace(/\b\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b/g, "<date>");
  const actual = normalise(JSON.stringify(cases.map((c) => buildBlueprint(c)), null, 1));
  const golden = readFileSync(new URL("./fixtures/english-blueprint.golden.json", import.meta.url), "utf8");
  assert.equal(actual.trimEnd(), golden.trimEnd());
});
