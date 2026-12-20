import type { LayoutId, SlideContent } from "@/lib/types";

/** Small, dependency-free fixtures shared by the gallery preview and the test laboratory. */
export const PREVIEW_COVER: SlideContent = {
  title: "Platform modernisation for the next four quarters",
  eyebrow: "Executive briefing",
  // Like a real cover: a content promise, never form fields (audience, purpose), slide counts or "fixture" labels.
  subtitle: "Where we are, what we propose and what we need",
};

export const PREVIEW_CONTENT: SlideContent = {
  title: "Three levers that move the platform",
  eyebrow: "The model",
  cards: [
    { icon: "01", title: "Own the foundation", body: "Standardise compute, network and identity primitives so teams stop rebuilding the same substrate.", metric: "80% on the paved road" },
    { icon: "02", title: "Instrument first", body: "Attach service-level objectives and cost ownership to each capability before scaling.", metric: "SLO on every tier" },
    { icon: "03", title: "Design for change", body: "Contract interfaces and rehearse degradation so the platform can evolve safely.", metric: "Tested failure domain" },
  ],
};

export const PREVIEW_CHART: SlideContent = {
  title: "Measured adoption",
  eyebrow: "Evidence · measured",
  subtitle: "Values read directly from the uploaded workbook. No smoothing, no invented points.",
  chart: {
    type: "bar",
    origin: "source",
    data: [
      { label: "Q1", value: 180 },
      { label: "Q2", value: 240 },
      { label: "Q3", value: 310 },
      { label: "Q4", value: 400 },
    ],
    caption: "Source: platform-quarters.csv",
  },
};

export const PREVIEW_CLOSING: SlideContent = {
  title: "Decisions, owners and the next 30 days",
  eyebrow: "Recommendation",
  cards: [
    { icon: "1", title: "Decide", body: "Approve the first workstream and name one accountable owner." },
    { icon: "2", title: "Fund evidence", body: "Baseline the measurement framework in phase one." },
    { icon: "3", title: "Review at the gate", body: "Hold a 45-minute decision gate at the end of phase one." },
  ],
  bullets: ["Decision requested: mandate the foundation workstream", "Next step: 30-day evidence sprint"],
};

export const PREVIEW_SLIDES: { layout: LayoutId; content: SlideContent; title: string }[] = [
  { layout: "title", title: PREVIEW_COVER.title, content: PREVIEW_COVER },
  { layout: "cards", title: PREVIEW_CONTENT.title, content: PREVIEW_CONTENT },
  { layout: "chart", title: PREVIEW_CHART.title, content: PREVIEW_CHART },
  { layout: "conclusion", title: PREVIEW_CLOSING.title, content: PREVIEW_CLOSING },
];
