import test from "node:test";
import assert from "node:assert/strict";
import {
  isContentCompatible,
  convertContentForLayout,
  recommendLayouts,
  splitPoint,
  describeLayoutGap,
} from "../../src/lib/layout-intelligence.ts";

const bullets = {
  title: "Why now",
  body: "Leadership is asked to align on one plan.",
  bullets: [
    "Customers are consolidating spend and demanding proof of outcomes.",
    "Margin pressure is shifting the question from growth to profitable growth.",
    "Competitive differentiation is eroding as capabilities become standardised.",
    "The operating model still rewards volume over retention and quality.",
  ],
};

test("a bullets-only slide is NOT compatible with layouts that read other fields (the blank-slide bug)", () => {
  for (const layout of ["timeline", "process", "cards", "kpi", "table", "before-after", "research-findings", "chart"]) {
    assert.equal(isContentCompatible(layout, bullets), false, layout);
    assert.ok(describeLayoutGap(layout, bullets), `${layout} explains what is missing`);
  }
  for (const layout of ["bullets", "agenda", "conclusion", "title", "qa", "section"]) {
    assert.equal(isContentCompatible(layout, bullets), true, layout);
  }
});

test("conversion makes every derivable layout renderable and never removes existing fields", () => {
  const before = structuredClone(bullets);
  for (const layout of ["cards", "process", "timeline", "table", "two-column", "problem-solution", "before-after", "research-findings"]) {
    const result = convertContentForLayout(bullets, layout, "bullets");
    assert.equal(result.converted, true, layout);
    assert.equal(result.compatible, true, layout);
    assert.equal(isContentCompatible(layout, result.content), true, layout);
    for (const key of Object.keys(before)) assert.deepEqual(result.content[key], before[key], `${layout} kept ${key}`);
  }
  assert.deepEqual(bullets, before, "input is never mutated");
});

test("already-compatible content is returned untouched (same reference)", () => {
  const result = convertContentForLayout(bullets, "bullets");
  assert.equal(result.converted, false);
  assert.equal(result.content, bullets);
});

test("derived structures respect the renderer capacities", () => {
  const many = { title: "t", bullets: Array.from({ length: 9 }, (_, i) => `Point number ${i + 1}: detail about it`) };
  assert.equal(convertContentForLayout(many, "cards").content.cards.length, 4);
  assert.equal(convertContentForLayout(many, "timeline").content.timeline.length, 5);
  assert.equal(convertContentForLayout(many, "process").content.steps.length, 5);
  assert.equal(convertContentForLayout(many, "table").content.table.rows.length, 6);
  assert.ok(convertContentForLayout(many, "cards").notes.some((n) => /did not fit/.test(n)));
});

test("timeline without dates is numbered and flagged, never given invented dates", () => {
  const result = convertContentForLayout(bullets, "timeline");
  assert.deepEqual(result.content.timeline.map((t) => t.period), ["Phase 1", "Phase 2", "Phase 3", "Phase 4"]);
  assert.equal(result.needsInput, true);
  assert.ok(result.notes.some((n) => /real dates/i.test(n)));
});

test("kpi reads figures already on the slide, keeps % and ignores years", () => {
  const slide = { title: "Results", bullets: ["Churn fell to 8% in 2026", "Revenue reached $4.2M this quarter", "Support tickets down 3x"] };
  const result = convertContentForLayout(slide, "kpi");
  assert.equal(result.compatible, true);
  const values = result.content.metrics.map((m) => m.value);
  assert.ok(values.includes("8%"), `kept the percent sign: ${values}`);
  assert.ok(values.includes("$4.2M"), `kept currency + unit: ${values}`);
  assert.ok(!values.includes("2026"), "a year is not a metric");
});

test("kpi with no figures refuses to invent numbers", () => {
  const result = convertContentForLayout(bullets, "kpi");
  assert.equal(result.compatible, false);
  assert.equal(result.needsInput, true);
  assert.equal(result.content, bullets);
});

test("layouts that need real data are never auto-filled", () => {
  for (const layout of ["chart", "diagram", "org-chart", "architecture", "image-focus", "code", "math", "references"]) {
    const result = convertContentForLayout(bullets, layout);
    assert.equal(result.converted, false, layout);
    assert.equal(result.needsInput, true, layout);
    assert.equal(result.content, bullets, layout);
  }
});

test("conversion prefers the structure being left (cards -> process uses the cards, not hidden bullets)", () => {
  const slide = {
    title: "t",
    bullets: ["stale hidden bullet one", "stale hidden bullet two"],
    cards: [
      { title: "Discover", body: "Interview users" },
      { title: "Build", body: "Ship a prototype" },
      { title: "Launch", body: "Roll out" },
    ],
  };
  const result = convertContentForLayout(slide, "process", "cards");
  assert.deepEqual(result.content.steps.map((s) => s.title), ["Discover", "Build", "Launch"]);
});

test("splitPoint splits labelled points and shortens long unlabelled sentences honestly", () => {
  assert.deepEqual(splitPoint("Speed: ships weekly"), { title: "Speed", detail: "ships weekly", shortened: false });
  assert.deepEqual(splitPoint("Short point"), { title: "Short point", detail: "", shortened: false });
  const long = splitPoint("Customers are consolidating spend and demanding proof of outcomes from every vendor");
  assert.equal(long.shortened, true);
  assert.ok(long.title.endsWith("…"));
  assert.ok(long.detail.startsWith("Customers are consolidating"), "the full sentence is kept as the detail");
});

test("recommendations: sequence -> process, figures -> kpi, dated -> timeline, never the current layout", () => {
  const seq = { title: "t", bullets: ["First, gather requirements", "Then design the solution", "Next build and test it", "Finally launch to customers"] };
  const rec = recommendLayouts(seq, "bullets");
  assert.equal(rec[0].layout, "process");
  assert.ok(!rec.some((r) => r.layout === "bullets"));

  const nums = { title: "t", bullets: ["Revenue grew 24% year on year", "Churn fell to 8%", "NPS reached 61 points"] };
  assert.equal(recommendLayouts(nums, "bullets")[0].layout, "kpi");

  const dated = { title: "t", bullets: ["Q1 2026: pilot with three teams", "Q2 2026: expand to all regions", "Q4 2026: full rollout"] };
  assert.equal(recommendLayouts(dated, "bullets")[0].layout, "timeline");
  // One date three times is not a timeline (2026-12-18).
  const sameYear = { title: "t", bullets: ["New models are expected in 2026 across price segments", "Twelve launches are planned for 2026 in India", "The market should grow through 2026"] };
  assert.notEqual(recommendLayouts(sameYear, "bullets")[0].layout, "timeline");
  assert.equal(convertContentForLayout(sameYear, "timeline", "bullets").needsInput, true, "a conversion to one repeated date asks for real dates");
  assert.equal(convertContentForLayout(dated, "timeline", "bullets").needsInput, false);
});

test("every recommendation can actually render (no layout that would come out blank)", () => {
  for (const slide of [bullets, { title: "t", body: "One sentence only." }, { title: "t", bullets: ["a", "b", "c", "d", "e", "f"] }]) {
    for (const rec of recommendLayouts(slide, "bullets", 12)) {
      const conv = convertContentForLayout(slide, rec.layout, "bullets");
      assert.equal(isContentCompatible(rec.layout, conv.content), true, `${rec.layout} must be renderable`);
    }
  }
});

test("empty slides yield no recommendations and a clear explanation instead of an exception", () => {
  const empty = { title: "t" };
  assert.deepEqual(recommendLayouts(empty, "bullets"), []);
  const result = convertContentForLayout(empty, "cards");
  assert.equal(result.compatible, false);
  assert.equal(result.needsInput, true);
});

test("before/after and bullets never print a shortened title followed by the same sentence", () => {
  const result = convertContentForLayout(bullets, "before-after", "bullets");
  const all = [...result.content.comparison.before, ...result.content.comparison.after];
  for (const line of all) assert.ok(!line.includes("…"), `no ellipsis duplication: ${line}`);
  assert.ok(all.includes("Customers are consolidating spend and demanding proof of outcomes."));
  assert.ok(convertContentForLayout(bullets, "cards").notes.some((n) => /shortened automatically/.test(n)));
});

test("bullets → table reports shortened items, so the director never picks a table of cut-off copies", () => {
  const content = { bullets: ["Generative tools reshape industries by producing original media and design content.", "Illustrators face severe market shifts as automated tools handle routine visual generation."] };
  const result = convertContentForLayout(content, "table", "bullets");
  assert.ok(result.notes.some((note) => /shortened automatically/i.test(note)));
});

test("cards: a card title cut by the second split is reported as shortened, so the director can refuse it", () => {
  const bullets = ["We conduct an in-depth slide analysis, and have mined frequently covered topics.", "We adapt mutual learning in the unsupervised setting, where we provide a general and flexible framework."];
  const conversion = convertContentForLayout({ title: "Contributions", bullets }, "cards", "bullets");
  assert.ok(conversion.notes.some((note) => /shortened automatically/i.test(note)));
});
