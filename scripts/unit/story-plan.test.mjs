import test from "node:test";
import assert from "node:assert/strict";
import { chartHeadline, headlineFrom, planStory } from "../../src/lib/generate/story-plan.ts";

const title = (sentence) => headlineFrom(sentence)?.title ?? null;

test("a headline is a sentence of the source, whole or cut where nothing it claims is lost", () => {
  assert.equal(title("The water cycle is also essential for the maintenance of most life and ecosystems on the planet."), "The water cycle is essential for the maintenance of most life and ecosystems");
  assert.equal(title("Diabetes accounts for some two million deaths each year, and more than half of those affected are unaware of it."), "Diabetes accounts for some two million deaths each year");
  // The cut would drop a condition, a contrast or the end of a list.
  assert.equal(title("The new medicine is considered safe for most adults, but only in small doses taken under the supervision of a doctor."), null);
  assert.equal(title("The revised policy covers every full-time employee in the company, contractors, and all of the visiting researchers on site."), null);
  // Not about a subject, not a claim, or pointing outside the sentence.
  for (const sentence of ["Every upcoming electric scooter in India for 2026-27.", "Other factors are important for the result.", "Researchers found that the method works well.", "The principal challenges include:", "You should check your blood sugar often."]) assert.equal(title(sentence), null, sentence);
});

test("a share chart says which part leads; any other chart keeps its title", () => {
  const chart = { type: "donut", unit: "%", data: [{ label: "Methane", value: 18 }, { label: "CO2", value: 75 }] };
  assert.equal(chartHeadline(chart, "Greenhouse gases"), "CO2 is the largest share of greenhouse gases, at 75%");
  assert.equal(chartHeadline({ ...chart, type: "bar" }, "Greenhouse gases"), null);
  assert.equal(chartHeadline({ ...chart, data: [{ label: "A", value: 50 }, { label: "B", value: 50 }] }, "Parts"), null);
});

test("titles make a point of the subject, the slide under them is never emptied, and the close repeats them", () => {
  const slide = (key, heading, content) => ({ key, title: heading, eyebrow: "Closer look", layout: "bullets", purpose: "", content: { title: heading, eyebrow: "Closer look", ...content } });
  const point = "Volcanic eruptions pose a significant threat to human civilization.";
  const deck = [
    slide("definition", "What are volcanoes?", { body: "A volcano is an opening in the crust that lets molten rock escape." }),
    slide("challenges", "Challenges and limitations", { bullets: [point, "Ash clouds stop air traffic for days.", "Lahars bury whole valleys."] }),
    slide("deeper-1", "Lava domes", { body: "Lava domes have steep sides built by slow eruptions.", bullets: ["They grow for years."] }),
    slide("takeaways", "Key takeaways", { bullets: ["Old line one.", "Old line two."] }),
  ];
  const [, challenges, deeper, takeaways] = planStory({ slides: deck, documents: [], keywords: ["volcanoes"] });
  assert.equal(challenges.title, point.slice(0, -1));
  assert.equal(challenges.content.title, challenges.title);
  assert.equal(challenges.eyebrow, "Challenges");
  assert.deepEqual(challenges.content.bullets, ["Ash clouds stop air traffic for days.", "Lahars bury whole valleys."], "the point moved into the title");
  assert.equal(deeper.title, "Lava domes", "with two points, neither may leave the slide: the label stays");
  assert.ok(takeaways.content.bullets.includes(point), "the close repeats the title's point");
  assert.deepEqual(planStory({ slides: [deck[2]], documents: [], keywords: ["glaciers"] }), [deck[2]], "nothing fits: the slide is unchanged");
});
