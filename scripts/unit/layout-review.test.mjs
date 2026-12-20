import test from "node:test";
import assert from "node:assert/strict";
import { reviewDeck } from "../../src/lib/validation/review.ts";
import { buildBlueprint } from "../../src/lib/generate/blueprint.ts";
import { getTheme } from "../../src/lib/themes.ts";
import { isContentCompatible } from "../../src/lib/layout-intelligence.ts";

const theme = getTheme("minimal-light");
const emptyChart = { layout: "chart", title: "Revenue by region", content: { title: "Revenue by region", bullets: ["Some text that is not chart data"] }, notes: "n" };
const goodBullets = { layout: "bullets", title: "Plain list", content: { title: "Plain list", bullets: ["One", "Two"] }, notes: "n" };

test("layout-content-mismatch is OFF by default (existing behaviour and fixtures unchanged)", () => {
  const issues = reviewDeck([emptyChart, goodBullets], theme, { requireNotes: false });
  assert.equal(issues.some((i) => i.code === "layout-content-mismatch"), false);
});

test("when enabled it flags only the slide that would export empty, with a fix", () => {
  const issues = reviewDeck([emptyChart, goodBullets], theme, { requireNotes: false, checkLayoutContent: true });
  const hits = issues.filter((i) => i.code === "layout-content-mismatch");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].slideIndex, 1);
  assert.equal(hits[0].severity, "major");
  assert.match(hits[0].message, /chart data/);
  assert.ok(hits[0].fix);
});

const BRIEFS = [
  "Quarterly business review for the regional sales team",
  "Introduction to machine learning for hospital administrators",
  "Annual cybersecurity awareness training",
  "Product launch plan for a new mobile banking app",
  "History of the Roman Republic for secondary school",
  "Climate adaptation strategy for coastal cities",
  "Engineering design review of a microservice platform",
  "Investor update for a seed-stage climate startup",
  "Employee onboarding programme for a retail chain",
  "Research findings on remote work productivity",
  "Municipal budget proposal for public transport",
  "Introduction to organic chemistry reaction mechanisms",
];

test("engine-generated decks never trigger the mismatch rule (no false alarms on generated content)", () => {
  let checked = 0;
  for (const topic of BRIEFS) {
    for (const slideTarget of [6, 10, 16, 24]) {
      const bp = buildBlueprint({ topic, audience: "General audience", purpose: "Inform", tone: "professional", slideTarget, documents: [] });
      for (const slide of bp.slides) {
        checked += 1;
        assert.equal(isContentCompatible(slide.layout, slide.content), true, `${topic} (${slideTarget}) slide "${slide.title}" layout ${slide.layout}`);
      }
    }
  }
  assert.ok(checked > 400, `checked ${checked} generated slides`);
});
