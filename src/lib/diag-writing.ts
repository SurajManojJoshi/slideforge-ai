/**
 * Diagnostics for the writing engine (Phase 2): topic understanding, summarisation, storytelling arcs, script writer,
 * consistency, smart slide count and the Wikipedia research client. Fully offline: research uses a fixture fetcher and
 * the article text below is original fixture prose written for these tests.
 */
import { buildBlueprint } from "@/lib/generate/blueprint";
import { topicKeywords } from "@/lib/generate/evidence";
import { isPluralPhrase, naturalPhrase, naturalTitle, recommendSlideCount, respellFromText, stripRequest, subjectFocus, understandTopic } from "@/lib/generate/understand";
import { buildKnowledge, compressClean, headingTitle, isFurniture } from "@/lib/generate/summarize";
import { exampleHeadline } from "@/lib/generate/headline";
import { milestoneLine } from "@/lib/generate/arcs";
import { findYear, shortenAtBreak, splitSentences } from "@/lib/text";
import { commonWords } from "@/lib/generate/common-words";
import { repairCrowding } from "@/lib/pptx/matrix-repair";
import { researchTopic, splitSections, titleIsRelevant, toSourceDocument, type FetchJson } from "@/lib/generate/research";
import { dedupeDeck, findContradictions, polishText } from "@/lib/generate/consistency";
import { buildPresentationScript } from "@/lib/generate/script";
import { auditContent, repairContent } from "@/lib/generate/quality";
import type { SlideDraft } from "@/lib/types";

type RunFn = (id: string, name: string, fn: () => Promise<string> | string) => Promise<void>;

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** Original fixture article (plain-text extract format with "== Section ==" markers). */
const TIDAL_EXTRACT = `Tidal energy is a form of renewable energy that converts the rise and fall of ocean tides into electricity. Unlike wind and solar power, tides follow the orbit of the Moon (and to a lesser degree the Sun)[3], so their output can be predicted years in advance. Tidal energy is important because it provides a steady, predictable supply of low-carbon power for coastal grids.

== History ==
Tide mills were recorded on European coasts as early as 1100. The first large tidal power station opened at La Rance in France in 1966. A second generation of underwater turbines was tested in Scotland in 2003. Commercial turbine arrays began supplying the grid in 2016.

== How it works ==
In the first stage, a barrage or turbine captures water as the tide rises. During the second stage, the water is released through turbines as the tide falls. The turbines then drive generators that convert the motion into electricity. Finally, the electricity is conditioned and fed into the coastal grid.
The power output is given by:
P = 0.5 × ρ × A × v3 → electricity output is.

== Turbine designs ==
Tidal stream generators work like underwater wind turbines placed in fast tidal currents. Barrages are dams built across estuaries that hold water back at high tide.

== Applications ==
For example, the Sihwa Lake station in South Korea supplies electricity to hundreds of thousands of homes. Tidal turbines are used in remote island communities where diesel fuel is expensive. For instance, small arrays in Scotland power local ferries and harbours.

== Environmental effects ==
However, barrages can change sediment flows and affect bird habitats in estuaries. A major challenge is the high upfront cost of building structures that survive seawater and storms. Some of the steps in long-term ecological monitoring are still not completely understood.

== References ==
Smith, J. (2019). Ocean power review. Retrieved 2020. ISBN 978-0-00-000000-0.`;

function tidalDocument() {
  return toSourceDocument({ title: "Tidal energy", url: "https://en.wikipedia.org/wiki/Tidal_energy", extract: TIDAL_EXTRACT, language: "en", retrievedAt: "2026-12-04T00:00:00.000Z" });
}

/** Fixture Wikipedia: a disambiguation page first, then the real article. Counts calls to prove caching. */
function fixtureFetch(): { fetchJson: FetchJson; calls: () => number } {
  let calls = 0;
  const fetchJson: FetchJson = async (url) => {
    calls += 1;
    const params = new URL(url).searchParams;
    if (params.get("list") === "search") {
      return { query: { search: [{ title: "Tidal (disambiguation)" }, { title: "Tidal energy" }, { title: "List of tidal power stations" }] } };
    }
    const title = params.get("titles");
    if (title === "Tidal energy") return { query: { pages: [{ title: "Tidal energy", extract: TIDAL_EXTRACT, fullurl: "https://en.wikipedia.org/wiki/Tidal_energy" }] } };
    return { query: { pages: [{ title, extract: `${title} may refer to: several things. `.repeat(30) }] } };
  };
  return { fetchJson, calls: () => calls };
}

export async function registerWritingTests(run: RunFn) {
  await run("T44", "Context understanding: natural phrasing, weighted domain, deck type and audience style", () => {
    assert(naturalPhrase("ai in modern healthcare") === "AI in modern healthcare", `got “${naturalPhrase("ai in modern healthcare")}”`);
    assert(naturalTitle("ai in modern healthcare") === "AI in Modern Healthcare", `got “${naturalTitle("ai in modern healthcare")}”`);
    assert(naturalPhrase("Cloud Cost Optimisation Strategy") === "cloud cost optimisation strategy", `title-case input: “${naturalPhrase("Cloud Cost Optimisation Strategy")}”`);
    assert(naturalPhrase("India's renewable energy transition").startsWith("India's"), "proper noun at the start was lower-cased");
    assert(naturalPhrase("Using the IT helpdesk") === "using the IT helpdesk", "a user-typed acronym (IT) must be preserved");
    assert(stripRequest("Create a 10-slide presentation on climate change") === "climate change", `request phrasing kept: “${stripRequest("Create a 10-slide presentation on climate change")}”`);
    assert(stripRequest("Pitch for an AI tutoring startup") === "AI tutoring startup", `pitch phrasing kept: “${stripRequest("Pitch for an AI tutoring startup")}”`);

    const health = understandTopic({ topic: "AI in modern healthcare", audience: "Hospital leadership team", purpose: "Inform and align" });
    assert(health.domain === "healthcare" && health.secondaryDomain === null || health.domain === "healthcare", `AI+healthcare framed as ${health.domain}`);
    // A bare subject is explained, even to leadership; a plan, roadmap or review for them is argued as a decision.
    assert(health.kind === "explainer" && health.style === "business", `leadership deck on a bare subject read as ${health.kind}/${health.style}`);
    const plan = understandTopic({ topic: "AI adoption roadmap for our hospitals", audience: "Hospital leadership team", purpose: "Inform and align" });
    assert(plan.kind === "decision" && plan.style === "business", `leadership roadmap read as ${plan.kind}/${plan.style}`);
    const student = understandTopic({ topic: "Photosynthesis", audience: "Class 8 students" });
    assert(student.kind === "explainer" && student.style === "student", `student deck read as ${student.kind}/${student.style}`);
    const teacher = understandTopic({ topic: "Fractions", audience: "Maths teachers" });
    assert(teacher.style === "teacher" && teacher.kind === "explainer", `teacher deck read as ${teacher.kind}/${teacher.style}`);
    const investor = understandTopic({ topic: "Pitch for an AI tutoring startup", audience: "Seed investors" });
    assert(investor.kind === "pitch" && investor.style === "investor", `pitch read as ${investor.kind}/${investor.style}`);
    const technical = understandTopic({ topic: "Kubernetes platform architecture", audience: "Platform engineers" });
    assert(technical.kind === "technical" && technical.domain === "technology", `technical deck read as ${technical.kind}/${technical.domain}`);
    const explicit = understandTopic({ topic: "Climate change", audience: "Everyone", style: "investor" });
    assert(explicit.style === "investor", "an explicit audience style must win over detection");
    assert(health.reasons.length >= 3, "understanding must explain its choices");
    const pluralCases: [string, boolean][] = [["fractions", true], ["electric vehicles in India", true], ["APIs", true], ["photosynthesis", false], ["physics", false], ["AI in modern healthcare", false]];
    for (const [phrase, expected] of pluralCases) assert(isPluralPhrase(phrase) === expected, `plural(${phrase}) should be ${expected}`);
    const plural = buildBlueprint({ topic: "Volcanoes", audience: "Students", purpose: "Teach", tone: "educational", slideTarget: 8, documents: [] });
    // Offline, "What are volcanoes?" is asked as a guiding question (there is no definition to put on a slide).
    assert(plural.slides.some((slide) => slide.title === "Why volcanoes matter") && JSON.stringify(plural.slides).includes("What are volcanoes?"), `verb agreement: ${plural.slides.map((slide) => slide.title).join(" | ")}`);

    assert(polishText("a ai tool is very useful in order to help the the team") === "an AI tool is useful to help the team", `polish: “${polishText("a ai tool is very useful in order to help the the team")}”`);
    assert(polishText("Add 5 ml of water") === "Add 5 ml of water", "millilitres must not become ML");
    assert(polishText("our devops and apis") === "our DevOps and APIs", `casing: “${polishText("our devops and apis")}”`);
    assert(polishText("Wait for it...") === "Wait for it...", "ellipsis must survive");
    assert(polishText("ai", "es") === "ai", "non-English text must be left untouched");
    return "acronyms, Title Case, proper nouns and request phrasing handled; healthcare/student/teacher/investor/technical read correctly; polish safe for units, ellipses and other languages";
  });

  await run("T45", "Automatic summarisation: definition, clean compression, steps in order, real examples, milestones", () => {
    const doc = tidalDocument();
    assert(doc.chunks.every((chunk) => !/References/.test(chunk.locator)), "the References section must be skipped");
    assert(splitSections(TIDAL_EXTRACT).some((section) => section.heading === "How it works"), "sections were not parsed");
    const k = buildKnowledge([doc], topicKeywords("Tidal energy"));
    assert(k.definition && /^Tidal energy is a form of renewable energy/.test(k.definition.text), `definition: ${k.definition?.text}`);
    const everything = [k.definition, ...k.keyPoints, ...k.examples, ...k.steps, ...k.challenges, ...k.benefits].filter(Boolean).map((item) => item!.text);
    assert(everything.every((text) => !/\[\d+\]|\(and to a lesser degree/.test(text)), "citation marks or parentheticals survived");
    assert(everything.every((text) => !/→|ρ|given by|output is\./.test(text)), "formula debris reached the slides");
    assert(everything.every((text) => !text.endsWith("…")), "a point was cut mid-phrase");
    assert(k.steps.length >= 3, `expected ≥3 process steps, got ${k.steps.length}`);
    assert(/first stage/i.test(k.steps[0].text) && /second stage/i.test(k.steps[1].text), `steps out of source order: ${k.steps.map((s) => s.text.slice(0, 30)).join(" | ")}`);
    assert(!k.steps.some((step) => /not completely understood/.test(step.text)), "a sentence merely about steps was used as a step");
    assert(k.examples.length >= 2 && /Sihwa|For instance|remote island/.test(k.examples.map((e) => e.text).join(" ")), "strong example cues were not used");
    const years = k.milestones.map((m) => m.year);
    assert(years.length >= 3 && years.every((year, i) => i === 0 || year >= years[i - 1]), `milestones not chronological: ${years.join(",")}`);
    assert(k.challenges.some((c) => /upfront cost|sediment/.test(c.text)), "challenges were not found");
    assert(k.concepts.some((c) => c.title === "Turbine designs"), "concepts per section were not built");
    assert(compressClean("This is a very long sentence that keeps going and going without any clause boundary at all so it cannot be cut cleanly anywhere sensible", 12) === null, "an unclean cut must be refused");
    return `definition, ${k.keyPoints.length} key points, ${k.steps.length} ordered steps, ${k.examples.length} examples, ${k.milestones.length} milestones (${years.join("→")}), ${k.concepts.length} concepts; richness ${k.richness}`;
  });

  await run("T46", "Storytelling engine: student, teacher, investor and business arcs with beginning–middle–end", () => {
    const doc = tidalDocument();
    const student = buildBlueprint({ topic: "Tidal energy", audience: "Class 9 students", purpose: "Teach the topic", tone: "educational", slideTarget: 10, documents: [doc] });
    const keys = student.slides.map((slide) => slide.key);
    assert(student.arc === "explainer", `student arc was ${student.arc}`);
    assert(student.slides.length === 10, `expected 10 slides, got ${student.slides.length}`);
    for (const key of ["title", "definition", "key-ideas", "examples", "takeaways", "references", "quiz"]) assert(keys.includes(key), `student deck is missing “${key}” (${keys.join(",")})`);
    assert(keys.indexOf("definition") < keys.indexOf("examples") && keys.indexOf("examples") < keys.indexOf("takeaways"), "beginning → middle → end order broken");
    const refs = student.slides.find((slide) => slide.key === "references");
    assert(refs?.content.references?.some((ref) => ref.kind === "web" && /CC BY-SA/.test(ref.detail ?? "") && /wikipedia\.org/.test(ref.locator ?? "")), "Wikipedia source not attributed with link and licence");
    assert(student.slides[student.slides.length - 1].layout === "qa", "deck must close with the quiz/Q&A");

    const teacher = buildBlueprint({ topic: "Tidal energy", audience: "Geography teachers", purpose: "Plan a lesson", tone: "educational", slideTarget: 12, documents: [doc] });
    const teacherKeys = teacher.slides.map((slide) => slide.key);
    // A lesson teaches the subject: slides about the class itself (objectives, a timed plan, an activity template, an
    // agenda) said the same thing in every deck and were removed at the user's request (2026-12-13).
    for (const key of ["definition", "key-ideas", "examples", "quiz"]) assert(teacherKeys.includes(key), `teacher deck is missing “${key}” (${teacherKeys.join(",")})`);
    for (const key of ["objectives", "lesson-plan", "activity", "agenda"]) assert(!teacherKeys.includes(key), `teacher deck still has “${key}”`);

    const pitch = buildBlueprint({ topic: "Pitch for a tidal turbine startup", audience: "Seed investors", purpose: "Raise a seed round", tone: "persuasive", slideTarget: 12, documents: [] });
    const pitchKeys = pitch.slides.map((slide) => slide.key);
    assert(pitch.arc === "pitch", `pitch arc was ${pitch.arc}`);
    for (const key of ["problem", "solution", "market", "business-model", "the-ask", "qa"]) assert(pitchKeys.includes(key), `pitch deck is missing “${key}”`);
    const market = pitch.slides.find((slide) => slide.key === "market");
    assert(market?.content.metrics?.every((metric) => !/\d/.test(metric.value)), "market figures were invented");

    const offline = buildBlueprint({ topic: "Volcanoes", audience: "Students", purpose: "Teach", tone: "educational", slideTarget: 9, documents: [] });
    // Without material the deck is short and honest: no padding to the requested length, no fake references, and no
    // placeholder or presenter-instruction text standing in for content.
    assert(offline.slides.length < 9 && !offline.slides.some((slide) => slide.layout === "references"), "offline student deck must be short and not fake references");
    assert(!/placeholder|anchors everything|Give one everyday example|Compare it to something familiar|An example from everyday life/i.test(JSON.stringify(offline.slides)), "offline deck must not carry placeholder or presenter-instruction text");
    assert(offline.warnings.some((warning) => /short/i.test(warning)), "the short offline deck must be explained in the warnings");

    const business = buildBlueprint({ topic: "AI adoption roadmap for modern healthcare", audience: "Hospital leadership team", purpose: "Inform and align", tone: "executive", slideTarget: 10, documents: [] });
    assert(business.arc === "decision" && business.domain === "Healthcare & Life Sciences", `business deck: ${business.arc} / ${business.domain}`);
    assert(business.slides.some((slide) => slide.key === "context") && business.slides.some((slide) => slide.key === "levers"), "business arc lost its existing beats");
    assert(business.slides.every((slide) => !/\bai\b/.test(slide.title)), "lower-case “ai” reached a title");
    return `student ${student.slides.length} (${keys.slice(2, -2).join("→")}), teacher ${teacher.slides.length}, investor ${pitch.slides.length}, offline student ${offline.slides.length}, business → healthcare`;
  });

  await run("T47", "No speaker notes in generated decks; the speech tool still writes a full timed speech from the slides", () => {
    const deck = buildBlueprint({ topic: "Tidal energy", audience: "Class 9 students", purpose: "Teach the topic", tone: "educational", slideTarget: 9, documents: [tidalDocument()] });
    deck.slides.forEach((slide, index) => assert(!slide.notes, `slide ${index + 1} has speaker notes: ${slide.notes}`));
    const script = buildPresentationScript({ title: deck.title, slides: deck.slides, style: "student" });
    assert(script.sections.length === deck.slides.length && script.minutes > 0 && script.words > 150, "speech is incomplete");
    assert(/Hello everyone/.test(script.sections[0].script), "speech has no opening");
    const openers = script.sections.slice(2, -1).map((section) => section.script.split(/[.?!]/)[0].split(" ").slice(0, 2).join(" "));
    assert(openers.every((opener, i) => i === 0 || opener !== openers[i - 1]), `consecutive slides open the same way: ${openers.join(" | ")}`);
    assert(/\[Slide 1\]/.test(script.text) && /^# /.test(script.markdown), "text/markdown exports malformed");
    return `${deck.slides.length} slides, no notes; speech ${script.words} words ≈ ${script.minutes} min`;
  });

  await run("T48", "Content consistency: repeated points removed, contradictions flagged (never written on the slide)", () => {
    const repeated = "Tidal output can be predicted years in advance because it follows the Moon";
    const slides: SlideDraft[] = [
      { layout: "title", title: "Deck", content: { title: "Deck" } },
      { layout: "bullets", title: "One", content: { title: "One", bullets: [repeated, "Barrages store water at high tide", "Turbines convert motion to power"] } },
      { layout: "bullets", title: "Two", content: { title: "Two", bullets: ["Costs are high at the start", repeated, "Storms damage equipment over time"] } },
      { layout: "bullets", title: "Three", content: { title: "Three", bullets: [repeated, "Only two points on this slide"] } },
      { layout: "conclusion", title: "Summary", content: { title: "Summary", bullets: [repeated, "Recap point"] } },
    ];
    const result = dedupeDeck(slides);
    assert(!result.slides[2].content.bullets?.includes(repeated) && result.slides[2].content.bullets?.length === 2, "repeated point not removed from slide 3");
    assert(result.slides[3].content.bullets?.length === 2, "a 2-point slide was emptied to satisfy the rule");
    assert(result.slides[4].content.bullets?.includes(repeated), "the summary slide must be allowed to restate");
    assert(result.removed.length === 1 && result.removed[0].firstSeen === 2, `removal log wrong: ${JSON.stringify(result.removed)}`);

    const metricDeck: SlideDraft[] = [
      { layout: "kpi", title: "A", content: { title: "A", metrics: [{ label: "Capacity factor", value: "35%", origin: "source" }] } },
      { layout: "kpi", title: "B", content: { title: "B", metrics: [{ label: "Capacity factor", value: "28%", origin: "source" }, { label: "Sites", value: "Baseline to set", origin: "illustrative" }] } },
    ];
    const found = findContradictions(metricDeck);
    assert(found.length === 1 && found[0].values.length === 2, "contradicting values were not found");
    const settings = { purpose: "x", audienceType: "x", depth: "intermediate" as const, tone: "x", language: "English", format: "x", includeExamples: true, includeReferences: false, aspect: "16:9" as const, auto: true };
    const audit = auditContent({ slides: metricDeck, topic: "tidal capacity", settings, sourceCount: 1, hasNumericEvidence: true });
    const issue = audit.issues.filter((entry) => entry.code === "contradiction");
    assert(issue.length === 1 && issue[0].slideIndex === 2, "the quality gate did not flag the contradiction on the later slide");
    const repaired = repairContent(metricDeck[1], issue, settings);
    assert(!/⚠ Check:/.test(repaired.slide.content.footnote ?? ""), "a contradiction is flagged in the quality panel, never written on the slide");
    return "repeat removed where safe (2-point slide and summary untouched); 35% vs 28% flagged on slide 2 and footnoted";
  });

  await run("T49", "Smart slide count: audience, depth and material decide the length, with a stated reason", () => {
    const small = recommendSlideCount({ style: "student", kind: "explainer", depth: "basic", richness: 3, documents: 0, numericSeries: 0 });
    const large = recommendSlideCount({ style: "technical", kind: "technical", depth: "expert", richness: 40, documents: 3, numericSeries: 2 });
    const teacher = recommendSlideCount({ style: "teacher", kind: "explainer", depth: "intermediate", richness: 12, documents: 1, numericSeries: 0 });
    assert(small.count < teacher.count && teacher.count < large.count, `ordering wrong: ${small.count} / ${teacher.count} / ${large.count}`);
    assert(small.count >= 6 && large.count <= 18, "count must stay within 6–18");
    assert(/→ \d+ slides\.$/.test(small.reason), "a reason must be given");
    const deck = buildBlueprint({ topic: "Tidal energy", audience: "Class 9 students", purpose: "Teach", tone: "educational", slideTarget: 20, documents: [tidalDocument()], autoSlideCount: true, depth: "basic" });
    assert(deck.slideCountReason && deck.slides.length !== 20 && deck.slides.length <= (deck.slideCount ?? 99), `auto count ignored: ${deck.slides.length} slides`);
    return `basic student ${small.count}, teacher ${teacher.count}, expert technical ${large.count}; auto deck ${deck.slides.length} slides (${deck.slideCountReason})`;
  });

  await run("T51", "Deck lint from open-source generators: traced numbers, whole labels, repeated cards, link lists, no mid-word cuts", () => {
    // Labels: a year a heading needs stays; a label never ends on a reporting verb, a stage verb or a lone owner.
    assert(headingTitle("Causes › Estates-General of 1789") === "Estates-General of 1789", `year lost: ${headingTitle("Causes › Estates-General of 1789")}`);
    assert(headingTitle("13.6 Implementation 98") === "Implementation", "a page number must still go");
    for (const [text, bad] of [["Newton's third law states: For every action, there is an equal and opposite reaction.", /states$/], ["While the details may differ, the process always begins when light energy is absorbed.", /begins$/]] as const) {
      const label = exampleHeadline(text, "Step 1");
      assert(!bad.test(label) && !/['’]s$/.test(label), `fragment label: ${label}`);
    }
    // A typed space one letter off is fixed from the researched pages; a real word or a merge is left alone.
    const pages = "Mango is the king of fruits. It is sweet. Cyber security awareness training teaches staff.";
    assert(respellFromText("Mango i sking of the fruits", pages) === "Mango is king of the fruits", `typo kept: ${respellFromText("Mango i sking of the fruits", pages)}`);
    assert(respellFromText("Mango I Sking of the Fruits", pages) === "Mango Is King of the Fruits", "title case lost");
    for (const fine of ["Cybersecurity awareness", "Photosynthesis", "Launching an electric scooter in India"]) assert(respellFromText(fine, pages) === fine, `changed a correct topic: ${fine}`);
    // Offline too (no page found, search throttled): common English words alone fix it, and leave real phrases.
    assert(respellFromText("Mango i sking of the fruits", "", commonWords()) === "Mango is king of the fruits", "offline correction failed");
    for (const fine of ["How i started my business", "Elon musk and Tesla", "Holi festival of colours", "Newton's laws of motion", "Kubernetes basics", "Agile vs waterfall", "The water cycle"]) {
      assert(respellFromText(fine, "", commonWords()) === fine, `changed a correct topic offline: ${fine} → ${respellFromText(fine, "", commonWords())}`);
    }
    // A claim is about its subject; an action, a question or a pronoun is not a claim.
    assert(subjectFocus("Mango is king of the fruits").core === "Mango" && subjectFocus("Climate change is real").core === "Climate change", "claim subject not found");
    for (const whole of ["AI is transforming healthcare", "Why is the sky blue", "It is time to act"]) assert(subjectFocus(whole).core === whole, `cut a non-claim: ${whole} → ${subjectFocus(whole).core}`);

    // Page furniture: a site describing itself, its next page, and a run of article titles are not content.
    for (const junk of [
      "Alpha History's French Revolution website is a comprehensive textbook-quality resource for studying events in France.",
      "For a deeper dive with more worked examples, see the next page.",
      "You'll also find three general hybrid work policy templates below.",
      "How Electric Mobility Is Reshaping India's Logistics and Delivery Ecosystem Traffic Challan Payment Guide",
    ]) assert(isFurniture(junk), `furniture kept: ${junk}`);
    assert(!isFurniture("Guido van Rossum began working on Python in the late 1980s as a successor to the ABC programming language."), "a sentence with names is not furniture");

    // Repeated cards: the earlier side bullet goes and the core card stays; a card repeat with no bullet to give way goes.
    const second = "Newton's second law states that acceleration depends on the force and the mass";
    const deck: SlideDraft[] = [
      { layout: "title", title: "Deck", content: { title: "Deck" } },
      { layout: "bullets", title: "Why it matters", content: { title: "Why it matters", bullets: ["Seat belts keep passengers safe in a crash", second, "The laws predict motion far below light speed"] } },
      { layout: "cards", title: "Key ideas", content: { title: "Key ideas", cards: [{ icon: "01", title: "First law", body: "A body keeps its motion unless a force acts on it" }, { icon: "02", title: "Second law", body: second }, { icon: "03", title: "Third law", body: "For every action there is an equal and opposite reaction" }] } },
      { layout: "cards", title: "Examples", content: { title: "Examples", cards: [{ icon: "01", title: "Rockets", body: "Rockets push gas backwards and move forwards in return" }, { icon: "02", title: "Again", body: "For every action there is an equal and opposite reaction" }, { icon: "03", title: "Walking", body: "Walking pushes the ground back so the ground pushes us on" }] } },
    ];
    const deduped = dedupeDeck(deck).slides;
    assert(!deduped[1].content.bullets?.includes(second) && deduped[1].content.bullets?.length === 2, "the side bullet should give way to the core card");
    assert(deduped[2].content.cards?.length === 3, "the core card must stay");
    assert(deduped[3].content.cards?.length === 2 && deduped[3].content.cards[1].icon === "02", `the repeated example card should go and icons renumber: ${JSON.stringify(deduped[3].content.cards)}`);

    // Over budget: whole points go (down to two) before any sentence is cut mid-word.
    const statement = { title: "What electric scooters are", body: "A short lead line.", bullets: ["Electric scooters are plug-in electric vehicles with two or three wheels and a battery.", "Electric scooters are distinguished from motorcycles by having a step-through frame.", "Electric scooters with the rider standing are known as e-scooters in most cities."] };
    const fixed = repairCrowding(statement, 10).content;
    assert(fixed.bullets?.length === 2 && !fixed.bullets.some((bullet) => bullet.endsWith("…")), `cut mid-word instead of dropping a point: ${JSON.stringify(fixed.bullets)}`);
    // …but never below what the layout draws: a hub keeps three parts.
    const hub = { title: "Key ideas", cards: deck[2].content.cards! };
    assert(repairCrowding(hub, 14, undefined, "hub").content.cards?.length === 3, "a hub must keep three parts");

    // Numbers trace to the sources (slides_maker source_check): an invented figure is flagged, sourced ones and counts are not.
    const settings = { purpose: "x", audienceType: "x", depth: "intermediate" as const, tone: "x", language: "English", format: "x", includeExamples: false, includeReferences: false, aspect: "16:9" as const, auto: true };
    const sourced: SlideDraft[] = [
      { layout: "title", title: "Tidal energy", content: { title: "Tidal energy", footnote: "18 December 2026" } },
      { layout: "bullets", title: "History", content: { title: "History", bullets: ["The La Rance station opened in 1966 with 24 turbines.", "Arrays grew to 3 sites by 2016.", "Output reached 1,240 megawatts in 2021."] } },
    ];
    const audit = auditContent({ slides: sourced, topic: "tidal energy", settings, sourceCount: 1, hasNumericEvidence: false, sourceText: "La Rance opened in 1966 with 24 turbines. Commercial arrays began in 2016." });
    const traced = audit.issues.filter((issue) => issue.code === "untraced-number");
    assert(traced.length === 1 && traced[0].slideIndex === 2 && /1240/.test(traced[0].message) && /2021/.test(traced[0].message) && !/1966|\b24\b|\b3\b/.test(traced[0].message), `number tracing wrong: ${JSON.stringify(traced)}`);
    assert(!auditContent({ slides: sourced, topic: "tidal energy", settings, sourceCount: 0, hasNumericEvidence: false }).issues.some((issue) => issue.code === "untraced-number"), "without sources nothing is traced");
    return "years kept in headings, no fragment labels, 4 kinds of furniture dropped, side bullet gives way to core card, two whole points instead of a cut, 1240/2021 flagged as untraced";
  });

  await run("T52", "Content follows its heading: card names its heading, one claim once, dates and verbs kept, no split after Dr./U.S./e.g.", () => {
    // Original fixture prose. The off-heading sentence shares more words with the topic and comes first.
    const extract = `Electric scooters are small two-wheeled vehicles powered by a battery and an electric motor.
Electric scooters improve air quality by removing tailpipe fumes from busy streets. Electric scooters improve air quality by cutting the soot that petrol engines release. Electric scooters are important because they lower running costs for daily commuters.

== Battery swapping ==
Several early electric scooters from small makers were sold with seated frames and large electric scooter wheels. Battery swapping lets riders exchange an empty pack for a charged one at a station in a few minutes.

== History ==
When he returned to the workshop, the engineer rebuilt the motor for electric scooters. In 1996 he sold the first batch of electric scooters to a delivery firm.`;
    const k = buildKnowledge([toSourceDocument({ title: "Electric scooters", url: "https://example.org/scooters", extract, language: "en", retrievedAt: "2026-12-18T00:00:00.000Z" })], topicKeywords("Electric scooters"));
    const card = k.concepts.find((concept) => concept.title === "Battery swapping");
    assert(card && /^Battery swapping lets/.test(card.text), `card does not explain its heading: ${card?.text}`);
    const all = [...k.benefits, ...k.keyPoints].map((item) => item.text);
    assert(k.benefits.filter((item) => /^Electric scooters improve air quality by/.test(item.text)).length <= 1, `one claim told twice: ${JSON.stringify(k.benefits)}`);
    assert(!all.some((text) => /^(When he|In 1996 he)/.test(text)), `a sentence about an unnamed "he": ${all.find((text) => /\bhe\b/.test(text))}`);
    // Sentences do not end at a title, a dotted abbreviation or "e.g.".
    for (const text of ["Dr. Smith arrived on Monday. He left.", "The U.S. Army adopted it in 1941. Others followed.", "Fractions, e.g. One half, are common. They are easy."]) {
      assert(splitSentences(text).length === 2, `split wrong: ${JSON.stringify(splitSentences(text))}`);
    }
    assert(isFurniture("Fraction may also mean: Fraction, a quotient of numbers."), "a disambiguation line is furniture");
    // A milestone keeps its date and verb when cut to fit.
    const pys60 = { text: "PyS60 was a Python 2 interpreter for Series 60 mobile phones, which was released by Nokia in 2005.", year: 2005 };
    assert(milestoneLine(pys60, 17) === pys60.text, `date cut off: ${milestoneLine(pys60, 17)}`);
    const kigali = { text: "The most recent amendment to the Montreal Protocol, the 2016 Kigali Amendment, committed to reducing the emissions of hydrofluorocarbons.", year: 2016 };
    assert(milestoneLine(kigali, 17) === kigali.text, `verb cut off: ${milestoneLine(kigali, 17)}`);
    assert(milestoneLine({ text: "The first tidal power station opened at La Rance in France in 1966, and it still runs today after many decades.", year: 1966 }, 17).endsWith("1966."), "a clean cut that keeps the date is kept");
    assert(shortenAtBreak("In 1954, Daniel I. Arnon et al. discovered photophosphorylation in vitro, using isolated chloroplasts from spinach leaves.", 12)?.includes("Arnon"), "cut after an initial");
    // Under a lead paragraph, points go whole before any sentence is cut with "…".
    const lead = { title: "What is a hybrid work policy?", body: "A hybrid work policy sets out when staff work in the office and when they work remotely, and who decides.", bullets: ["A hybrid work policy establishes the framework for employees who split their working time between the office and remote locations.", "Hybrid work is a new frontier for most managers and HR teams."] };
    const crowded = repairCrowding(lead, 30, undefined, "statement").content;
    assert(![crowded.body, ...(crowded.bullets ?? [])].some((text) => text?.includes("…")), `a point was cut: ${JSON.stringify(crowded)}`);
    assert(compressClean("Definition: Hybrid work refers to a work arrangement that mixes office and remote days.", 24)?.startsWith("Hybrid work"), "a page label stays");
    // An age is not a date: "about 2000 Ma" is two billion years ago, not the year 2000.
    assert(findYear("A clear window on cyanobacterial evolution opened about 2000 Ma, revealing diverse biota.") === null, "2000 Ma read as a year");
    assert(findYear("Tools appeared 1500 years ago in the valley.") === null && findYear("The station opened in 1966.")?.year === 1966, "ages vs years");
    return "heading-named card, one claim once, no unnamed 'he', 3 abbreviation splits avoided, disambiguation dropped, 2 timeline dates/verbs kept";
  });

  await run("T50", "Wikipedia research client: best article, disambiguation skipped, attribution, failure-safe, cached", async () => {
    const fixture = fixtureFetch();
    const found = await researchTopic({ query: "Tidal energy", keywords: topicKeywords("Tidal energy"), fetchJson: fixture.fetchJson, fresh: true });
    assert(found.result?.title === "Tidal energy", `picked ${found.result?.title ?? "nothing"} (${found.reason})`);
    const meta = found.result!.document.meta as { license?: string; url?: string; sourceType?: string };
    assert(meta.license === "CC BY-SA 4.0" && meta.url?.includes("wikipedia.org") && meta.sourceType === "web", "attribution metadata missing");
    const callsAfterFirst = fixture.calls();
    await researchTopic({ query: "Tidal energy", keywords: topicKeywords("Tidal energy"), fetchJson: fixture.fetchJson });
    assert(fixture.calls() === callsAfterFirst, "a repeat query within the hour was not served from cache");

    const failing: FetchJson = async () => {
      throw new Error("network down");
    };
    const failed = await researchTopic({ query: "Glaciers", keywords: ["glaciers"], fetchJson: failing, fresh: true });
    assert(failed.result === null && /offline/.test(failed.reason), "a network failure must return null with a reason, not throw");

    const disambiguationOnly: FetchJson = async (url) =>
      new URL(url).searchParams.get("list") === "search"
        ? { query: { search: [{ title: "Mercury" }] } }
        : { query: { pages: [{ title: "Mercury", extract: "Mercury may refer to: a planet, an element, a god. ".repeat(20) }] } };
    const ambiguous = await researchTopic({ query: "Mercury", keywords: ["mercury"], fetchJson: disambiguationOnly, fresh: true });
    assert(ambiguous.result === null, "a disambiguation page must not be used as a source");

    // Relevance: one shared word is a coincidence, not a source.
    const kw = (topic: string) => topicKeywords(topic);
    assert(!titleIsRelevant("Enterprise resource planning", kw("Enterprise server infrastructure strategy")), "an unrelated article sharing one word was accepted");
    assert(titleIsRelevant("Photosynthesis", kw("Photosynthesis")) && titleIsRelevant("Volcano", kw("Volcanoes")), "singular/plural titles must match");
    assert(titleIsRelevant("Renewable energy", kw("Climate change and renewable energy")), "a title covering half the topic should be accepted");
    assert(titleIsRelevant("Artificial intelligence in healthcare", kw("AI in modern healthcare")), "generic words like 'modern' must not block a match");
    const unrelatedOnly: FetchJson = async (url) =>
      new URL(url).searchParams.get("list") === "search"
        ? { query: { search: [{ title: "Enterprise resource planning" }] } }
        : { query: { pages: [{ title: "Enterprise resource planning", extract: "Enterprise resource planning is software. ".repeat(40) }] } };
    const unrelated = await researchTopic({ query: "Enterprise server infrastructure", keywords: kw("Enterprise server infrastructure strategy"), fetchJson: unrelatedOnly, fresh: true });
    assert(unrelated.result === null, "research used an unrelated article");

    const previous = process.env.SLIDEFORGE_DISABLE_WEB_RESEARCH;
    process.env.SLIDEFORGE_DISABLE_WEB_RESEARCH = "1";
    const disabled = await researchTopic({ query: "Tidal energy", keywords: ["tidal"], fetchJson: fixture.fetchJson, fresh: true });
    if (previous === undefined) delete process.env.SLIDEFORGE_DISABLE_WEB_RESEARCH;
    else process.env.SLIDEFORGE_DISABLE_WEB_RESEARCH = previous;
    assert(disabled.result === null && /disabled/.test(disabled.reason), "the server-wide kill switch was ignored");
    return `picked “Tidal energy” over a disambiguation page, ${found.result!.document.chunks.length} section chunks, CC BY-SA attribution; cache, failure, disambiguation and kill switch verified`;
  });
}
