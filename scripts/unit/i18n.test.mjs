import test from "node:test";
import assert from "node:assert/strict";
import { wordCount, normalizeForCompare, sentenceSplit, splitSentences, similarity, safeFilename, slugify, slugifyId, isMeaningfulToken } from "../../src/lib/text.ts";
import { detectLanguage, resolveLanguage, labelsFor, ENGLISH_LABELS, LANGUAGES, STOPWORDS } from "../../src/lib/i18n/languages.ts";

/* Reference copies of the pre-change English behaviour: new code must match them on English input. */
const legacyNormalize = (v) => v.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
// Plus one deliberate change: no split after a title ("Dr. Smith" lost "Dr.", 2026-12-18).
const legacySentences = (v) => v.replace(/\s+/g, " ").split(/(?<=[.!?])(?<!\b(?:Dr|Mr|Mrs|Ms|Prof)\.)\s+(?=[A-Z0-9"“(])/).map((s) => s.trim()).filter((s) => s.length > 30);
const legacySafe = (v) => { const base = v.split(/[\\/]/).pop() ?? "document"; const c = base.replace(/[^\w.\- ]+/g, "_").replace(/\.{2,}/g, ".").trim(); return (c || "document").slice(0, 120); };

const ENGLISH = [
  "Revenue grew 12.5% in Q3, driven by enterprise renewals. Churn fell to 3.1% after the onboarding redesign. The board asked for a plan.",
  "Dr. Smith presented the findings (see Table 2). However, the sample was small! Was that enough? We think so, given the effect size observed in both cohorts.",
  "A short one. Another short one.",
  "Line one of the memo explains the problem in detail.\nLine two proposes a fix that costs 4,000 USD per quarter in licensing.",
  "R&D spend: $1.2M (up 8%); headcount 45 -> 52; 'quoted' text — with dashes_and_underscores.",
];

test("sentences do not end at an abbreviation (Rs., Sect., Fig.)", () => {
  assert.deepEqual(splitSentences("In India, the running cost is at Rs. 0.25 per km. It is cheap."), ["In India, the running cost is at Rs. 0.25 per km.", "It is cheap."]);
  assert.deepEqual(splitSentences("The budget is shown in Sect. 2 below. Fig. 3 plots it."), ["The budget is shown in Sect. 2 below.", "Fig. 3 plots it."]);
  assert.deepEqual(splitSentences("Dr. Smith wrote it. The U.S. Army used it, e.g. Fort Knox. It ended."), ["Dr. Smith wrote it.", "The U.S. Army used it, e.g. Fort Knox.", "It ended."]);
});

test("English behaviour is unchanged", () => {
  for (const text of ENGLISH) {
    assert.equal(normalizeForCompare(text), legacyNormalize(text));
    assert.deepEqual(sentenceSplit(text), legacySentences(text));
  }
  for (const name of ["report final.pdf", "../../etc/passwd", "a\\b\\c.docx", "Q3 results (v2).xlsx", "weird..name.txt", ""]) {
    assert.equal(safeFilename(name), legacySafe(name));
  }
  assert.equal(slugify("Hello World 2026"), "hello-world-2026");
  assert.ok(similarity("the quarterly revenue plan", "the quarterly revenue plan") === 1);
});

test("accented Latin words stay whole", () => {
  assert.equal(normalizeForCompare("Planificación económica de España"), "planificación económica de españa");
  assert.equal(normalizeForCompare("e\u0301conomie"), normalizeForCompare("économie"));
});

test("non-Latin text is no longer erased", () => {
  const samples = {
    hindi: "भारत की अर्थव्यवस्था तेजी से बढ़ रही है",
    marathi: "महाराष्ट्रातील शेती आणि पाणी व्यवस्थापन",
    arabic: "نمو الاقتصاد في المنطقة",
    russian: "Рост экономики в регионе",
    chinese: "公司收入同比增长百分之十二",
    japanese: "売上は前年より十二パーセント増加しました",
  };
  for (const [name, text] of Object.entries(samples)) {
    const normalized = normalizeForCompare(text);
    assert.ok(normalized.length > 5, `${name} normalized to "${normalized}"`);
  }
  assert.equal(normalizeForCompare("भारत की"), "भारत की", "combining vowel signs must survive");
});

test("duplicate detection works for non-Latin text", () => {
  assert.ok(similarity("भारत की अर्थव्यवस्था तेजी से बढ़ रही है", "भारत की अर्थव्यवस्था तेजी से बढ़ रही है") === 1);
  assert.ok(similarity("भारत की अर्थव्यवस्था तेजी से बढ़ रही है", "जल प्रबंधन और कृषि नीति पर रिपोर्ट") < 0.3);
  assert.ok(similarity("公司收入同比增长百分之十二", "公司收入同比增长百分之十二") === 1);
  assert.ok(similarity("公司收入同比增长百分之十二", "客户满意度调查结果显示明显改善") < 0.5);
  assert.equal(similarity("", ""), 0);
});

test("CJK text is segmented into words", () => {
  const words = normalizeForCompare("公司收入同比增长").split(" ");
  assert.ok(words.length >= 2, `got ${JSON.stringify(words)}`);
  assert.ok(words.every((w) => isMeaningfulToken(w, 2) || w.length < 2));
});

test("sentence splitting for other scripts", () => {
  assert.equal(splitSentences("公司收入增长了。客户满意度提高了！明年计划扩张？").length, 3);
  assert.equal(splitSentences("भारत की अर्थव्यवस्था बढ़ रही है। यह वृद्धि कृषि और सेवा क्षेत्र से आई है।").length, 2);
  assert.equal(splitSentences("Рост экономики составил пять процентов. Инфляция снизилась до четырёх процентов.").length, 2);
  assert.equal(splitSentences("نمو الاقتصاد كان قويا هذا العام؟ نعم، بحسب التقرير الأخير.").length, 2);
  assert.ok(sentenceSplit("公司收入同比增长了百分之十二。客户满意度也明显提高了很多。").length === 2, "short CJK sentences must survive the length filter");
});

test("file names keep their script but stay safe", () => {
  assert.equal(safeFilename("报告 2026.pdf"), "报告 2026.pdf");
  assert.equal(safeFilename("रिपोर्ट.docx"), "रिपोर्ट.docx");
  assert.equal(safeFilename("../../रिपोर्ट.docx"), "रिपोर्ट.docx");
  assert.ok(!safeFilename("evil\u202Efdp.exe").includes("\u202E"));
  assert.ok(!/[\\/\0]/.test(safeFilename("a/b\0c")));
});

test("ids never collide for non-Latin names", () => {
  assert.notEqual(slugifyId("报告.pdf"), slugifyId("रिपोर्ट.docx"));
  assert.equal(slugifyId("Résumé Final"), "resume-final");
  assert.equal(slugify("报告"), "presentation", "export file names keep the ASCII-safe fallback");
});

test("language detection", () => {
  const cases = [
    ["The company reported strong growth in the third quarter and the board approved the plan for next year.", "en"],
    ["La empresa informó un fuerte crecimiento en el tercer trimestre y la junta aprobó el plan para el próximo año.", "es"],
    ["L'entreprise a annoncé une forte croissance au troisième trimestre et le conseil a approuvé le plan pour l'année prochaine.", "fr"],
    ["Das Unternehmen meldete im dritten Quartal ein starkes Wachstum und der Vorstand genehmigte den Plan für das nächste Jahr.", "de"],
    ["A empresa relatou um forte crescimento no terceiro trimestre e o conselho aprovou o plano para o próximo ano.", "pt"],
    ["भारत की अर्थव्यवस्था तेजी से बढ़ रही है और यह वृद्धि कृषि और सेवा क्षेत्र में दिखाई देती है।", "hi"],
    ["महाराष्ट्रातील शेती आणि पाणी व्यवस्थापन हे आपल्या राज्यासाठी महत्त्वाचे आहे आणि त्यात सुधारणा आवश्यक आहे.", "mr"],
    ["نمو الاقتصاد في المنطقة كان قويا هذا العام وفقا للتقرير الأخير", "ar"],
    ["Рост экономики в регионе был значительным в этом году, как показывает последний отчёт.", "ru"],
    ["公司第三季度收入同比增长百分之十二，董事会批准了明年的计划。", "zh"],
    ["売上は第三四半期に前年より増加し、取締役会は来年の計画を承認しました。", "ja"],
    ["회사는 3분기에 강력한 성장을 보고했으며 이사회는 내년 계획을 승인했습니다.", "ko"],
  ];
  for (const [text, expected] of cases) assert.equal(detectLanguage(text).code, expected, text.slice(0, 40));
  assert.equal(detectLanguage("").confidence, 0);
  assert.equal(detectLanguage("12345 67890 !!!").code, "en");
  assert.equal(detectLanguage("Q3 ROI KPI OKR").code, "en", "ambiguous Latin text falls back to English");
});

test("registry: resolving names, labels and directions", () => {
  assert.equal(resolveLanguage("Hindi").code, "hi");
  assert.equal(resolveLanguage("हिंदी").code, "hi");
  assert.equal(resolveLanguage("  DEUTSCH ").code, "de");
  assert.equal(resolveLanguage("मराठी").code, "mr");
  assert.equal(resolveLanguage("Klingon"), null);
  assert.equal(resolveLanguage(""), null);
  assert.equal(resolveLanguage("Arabic").dir, "rtl");
  assert.deepEqual(labelsFor("en"), ENGLISH_LABELS);
  assert.deepEqual(labelsFor("th"), ENGLISH_LABELS, "languages without a label pack fall back to English");
  const codes = LANGUAGES.map((l) => l.code);
  assert.equal(new Set(codes).size, codes.length, "language codes are unique");
  for (const lang of LANGUAGES) if (lang.labels) for (const v of Object.values(lang.labels)) assert.ok(v.trim().length > 0, lang.code);
  assert.ok(Object.keys(STOPWORDS).every((c) => codes.includes(c)));
});

test("wordCount counts words in unspaced scripts and is unchanged for English", () => {
  assert.equal(wordCount("one two  three\nfour"), 4);
  assert.equal(wordCount(""), 0);
  assert.ok(wordCount("公司第三季度收入同比增长百分之十二，董事会批准了明年的计划。") >= 8);
  assert.ok(wordCount("売上は第三四半期に前年より増加しました") >= 4);
});
