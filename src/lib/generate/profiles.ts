import { scoreDomains } from "@/lib/generate/understand";

export type DomainProfile = {
  key: string;
  label: string;
  contextPoints: string[];
  levers: { title: string; body: string; signal: string }[];
  problems: string[];
  responses: string[];
  process: [string, string][];
  tiers: { label: string; nodes: string[] }[];
  metrics: { label: string; value: string; note: string }[];
  risks: string[][];
  phases: { period: string; title: string; detail: string }[];
  optimise: string[];
  accept: string[];
  hierarchy: { level: string; nodes: string[] }[];
  casePattern: string[];
  beforeState: string[];
  afterState: string[];
};

const TECHNOLOGY: DomainProfile = {
  key: "technology",
  label: "Technology & Infrastructure",
  contextPoints: [
    "{topic} now sits on the critical path for revenue, not just operations.",
    "Demand growth is outpacing the rate at which platform teams can absorb change.",
    "Regulatory and resilience expectations raise the cost of unmanaged technical debt.",
    "Tooling sprawl makes cost and ownership invisible at the exact moment leadership needs both.",
  ],
  levers: [
    {
      title: "Own the foundation",
      body: "Standardise the compute, network and identity primitives that every {topic} workload inherits so teams stop rebuilding the same substrate.",
      signal: "≥80% of new workloads on the paved road",
    },
    {
      title: "Instrument before scaling",
      body: "Attach service-level objectives, cost allocation and change traceability to each capability before capacity growth makes them unaffordable.",
      signal: "SLO + cost owner on every tier",
    },
    {
      title: "Design for change",
      body: "Contract interfaces, isolate failure domains and rehearse degradation so {topic} can evolve without coordinated downtime.",
      signal: "Tested failure domain per tier",
    },
  ],
  problems: [
    "Capacity decisions are made on anecdote rather than measured headroom.",
    "Ownership is shared, so incident follow-through stalls between teams.",
    "Security and cost controls are retrofitted after architecture is fixed.",
    "Change windows dominate the calendar because rollback is not rehearsed.",
  ],
  responses: [
    "A paved-road platform with versioned interfaces and explicit deprecation.",
    "One accountable owner per tier, visible on the operating model slide.",
    "Guardrails expressed as policy-as-code in the delivery pipeline.",
    "Reversible releases with pre-agreed rollback and capacity headroom.",
  ],
  process: [
    ["Demand intake", "Requests arrive with a workload profile, target SLO and owner for {topic}."],
    ["Design review", "Architecture is checked against the paved road; exceptions are time-boxed."],
    ["Automated provisioning", "Environments are created from versioned templates, never hand-built."],
    ["Operate & observe", "SLOs, cost and error budgets are reviewed weekly against the same dashboard."],
    ["Evolve & retire", "Deprecation is scheduled with an owner before new variants are added."],
  ],
  tiers: [
    { label: "Experience", nodes: ["Portal / API gateway", "Automation workflows", "Operator console"] },
    { label: "Control plane", nodes: ["Identity & policy", "Provisioning", "Observability"] },
    { label: "Workload platform", nodes: ["Compute pools", "Data services", "Network fabric"] },
    { label: "Foundation", nodes: ["Facilities & power", "Hardware lifecycle", "Backup & recovery"] },
  ],
  metrics: [
    { label: "Service availability", value: "SLO defined", note: "Error budget burn, reviewed weekly" },
    { label: "Change failure rate", value: "Baseline to set", note: "Rollbacks ÷ deploys" },
    { label: "Cost per workload", value: "Allocated", note: "Tagged and reviewed monthly" },
    { label: "Mean time to restore", value: "Measured", note: "From alert to verified recovery" },
  ],
  risks: [
    ["Capacity surprise", "High", "Quarterly headroom model · Platform lead"],
    ["Shadow platforms", "Medium", "Paved-road onboarding · Architecture"],
    ["Key-person dependency", "High", "Runbook coverage target · Service owners"],
    ["Cost drift", "Medium", "Showback dashboard · FinOps partner"],
  ],
  phases: [
    { period: "Weeks 1–4", title: "Baseline & instrument", detail: "Measure the current estate and expose ownership gaps in {topic}." },
    { period: "Weeks 5–10", title: "Pave the road", detail: "Publish two reusable platform templates with policy guardrails." },
    { period: "Weeks 11–18", title: "Migrate the first workload", detail: "Move one production workload end to end and prove the rollback path." },
    { period: "Weeks 19–26", title: "Scale & optimise", detail: "Extend adoption, retire legacy variants, and re-baseline cost per workload." },
  ],
  optimise: [
    "Reuse over bespoke: standard primitives first",
    "Observability and SLOs from day one",
    "Automation of the boring, repeated path",
    "Explicit, tested failure domains",
  ],
  accept: [
    "Fewer golden paths available at launch",
    "Short-term migration effort for long-term leverage",
    "Some teams wait for the paved road rather than build",
    "Stricter policy gates on change",
  ],
  hierarchy: [
    { level: "Accountable", nodes: ["Platform owner"] },
    { level: "Drives", nodes: ["Reliability lead", "Security architect", "FinOps partner"] },
    { level: "Contributes", nodes: ["App teams", "Network ops", "Data platform"] },
  ],
  casePattern: [
    "A single production workload was the pilot rather than the whole estate.",
    "Two templates replaced eleven bespoke build scripts.",
    "Rollback was rehearsed before the first release, so the failure was boring.",
    "Cost per workload became reviewable once tags were enforced at provisioning.",
  ],
  beforeState: [
    "Workloads built by hand, differently each time",
    "Ownership emerges during incidents",
    "Cost visibility arrives at month end",
    "Change is feared because rollback is untested",
  ],
  afterState: [
    "Workloads provisioned from versioned templates",
    "Every tier has a named accountable owner",
    "Cost and SLOs on one weekly dashboard",
    "Change is routine because reversal is rehearsed",
  ],
};

const STRATEGY: DomainProfile = {
  key: "strategy",
  label: "Business Strategy",
  contextPoints: [
    "Customers are consolidating spend and demanding proof of outcomes.",
    "Margin pressure is shifting the question from growth at any cost to profitable growth.",
    "Competitive differentiation is eroding as capabilities become standardised.",
    "The operating model still rewards volume over retention and quality.",
  ],
  levers: [
    {
      title: "Focus the portfolio",
      body: "Decide where {topic} must win and consciously under-invest elsewhere, so investment concentrates on differentiated outcomes.",
      signal: "Top-3 bets with funded owners",
    },
    {
      title: "Fix the economics",
      body: "Make unit economics visible per segment so pricing, retention and service cost can be managed together instead of separately.",
      signal: "Unit economics per segment",
    },
    {
      title: "Rebuild the operating rhythm",
      body: "Move decisions from annual plans to a quarterly evidence review with explicit revisit triggers.",
      signal: "Quarterly decision gates held",
    },
  ],
  problems: [
    "Investment is spread thinly across too many initiatives.",
    "Retention and margin are measured by different teams on different clocks.",
    "Decision rights are unclear, so escalation becomes the default.",
    "Plans are refreshed annually; the market moves quarterly.",
  ],
  responses: [
    "An explicit portfolio with named winners and stop-doing decisions.",
    "One commercial dashboard covering acquisition, retention and cost-to-serve.",
    "Decision rights documented at each gate with a single accountable owner.",
    "A quarterly evidence review with pre-agreed thresholds.",
  ],
  process: [
    ["Sense", "Market and customer signals are reviewed against a fixed metric set."],
    ["Choose", "Leadership selects a small set of bets and explicitly stops others."],
    ["Fund", "Resources follow the bets; stage gates release money in tranches."],
    ["Execute", "Owners ship measurable outcomes and report on the same scorecard."],
    ["Review", "Evidence triggers continue, pivot or stop decisions."],
  ],
  tiers: [
    { label: "Growth", nodes: ["Acquisition", "Retention", "Pricing"] },
    { label: "Offer", nodes: ["Product", "Service model", "Partnerships"] },
    { label: "Enablement", nodes: ["Data & insight", "Finance", "Talent"] },
  ],
  metrics: [
    { label: "Net revenue retention", value: "Baseline to set", note: "Segment view, quarterly" },
    { label: "Gross margin", value: "Target defined", note: "By offer, not blended" },
    { label: "Cost to serve", value: "Instrumented", note: "Per customer cohort" },
    { label: "Decision cycle time", value: "Measured", note: "Gate to gate" },
  ],
  risks: [
    ["Portfolio sprawl returns", "High", "Quarterly stop-doing review · Exec team"],
    ["Margin erosion", "High", "Pricing guardrails · Commercial lead"],
    ["Key partner dependency", "Medium", "Concentration limits · Strategy"],
    ["Change fatigue", "Medium", "Sequenced releases · People lead"],
  ],
  phases: [
    { period: "Month 1", title: "Sharpen the baseline", detail: "Agree the commercial scorecard and the segment view for {topic}." },
    { period: "Months 2–3", title: "Choose the bets", detail: "Rank opportunities, stop two initiatives, fund the top three." },
    { period: "Months 4–6", title: "Prove the economics", detail: "Ship one commercial offer with observed unit economics." },
    { period: "Months 7–9", title: "Scale or stop", detail: "Scale what clears the threshold; stop what does not, without renegotiation." },
  ],
  optimise: [
    "Concentration of investment on differentiated work",
    "One commercial scorecard across functions",
    "Evidence thresholds agreed before funding",
    "Shorter decision cycles with named owners",
  ],
  accept: [
    "Explicitly stopping work that has supporters",
    "Short-term revenue that does not fit the thesis",
    "Slower consensus, faster decisions",
    "Discomfort from transparent margin data",
  ],
  hierarchy: [
    { level: "Accountable", nodes: ["Chief executive"] },
    { level: "Owns", nodes: ["Commercial lead", "Product lead", "Operations lead"] },
    { level: "Informs", nodes: ["Finance", "People", "Data & insight"] },
  ],
  casePattern: [
    "Two low-yield initiatives were stopped and funding was redirected.",
    "A single team took accountability for retention economics.",
    "The pricing guardrail changed the shape of the offer, not just its price.",
    "The first evidence gate produced a genuine stop decision, which built credibility.",
  ],
  beforeState: [
    "Many initiatives, thin funding for each",
    "Conflicting definitions of success",
    "Annual planning with no reallocation",
    "Escalation used as decision-making",
  ],
  afterState: [
    "Three funded bets with named owners",
    "One scorecard, one definition of value",
    "Quarterly reallocation on evidence",
    "Decision rights clear at each gate",
  ],
};

const RESEARCH: DomainProfile = {
  key: "research",
  label: "Research & Academic",
  contextPoints: [
    "Existing work on {topic} is fragmented across methods and definitions.",
    "Comparability is limited by inconsistent measurement and reporting.",
    "Evidence quality varies, so the strength of claims must be made explicit.",
    "The practical implication for the field is currently under-stated.",
  ],
  levers: [
    {
      title: "Define the construct",
      body: "Fix the operational definition of {topic} before comparing findings, so replication is possible.",
      signal: "Operational definition agreed",
    },
    {
      title: "Make the method auditable",
      body: "Report selection, exclusions and analysis in enough detail that a reader can reproduce the result.",
      signal: "Reproducible analysis path",
    },
    {
      title: "Calibrate confidence",
      body: "Attach a confidence level to each finding based on evidence strength rather than rhetorical force.",
      signal: "Confidence stated per claim",
    },
  ],
  problems: [
    "Definitions drift between studies, making synthesis unreliable.",
    "Small samples are reported with confident language.",
    "Negative results are under-reported, distorting the picture.",
    "Reproducibility artefacts are rarely published alongside claims.",
  ],
  responses: [
    "A pre-specified analysis plan with explicit exclusions.",
    "Confidence language tied to effect size and sample size.",
    "Reporting templates that make negative results visible.",
    "A reproducibility appendix for each reported result.",
  ],
  process: [
    ["Question", "State the research question and the decision it informs."],
    ["Design", "Pre-specify variables, sample and analysis approach."],
    ["Collect", "Document every exclusion and instrument change."],
    ["Analyse", "Report effects with uncertainty, not just significance."],
    ["Report", "Publish limitations with the same weight as results."],
  ],
  tiers: [
    { label: "Theory", nodes: ["Constructs", "Hypotheses", "Prior work"] },
    { label: "Design", nodes: ["Sample", "Instruments", "Protocol"] },
    { label: "Evidence", nodes: ["Data", "Analysis", "Uncertainty"] },
    { label: "Contribution", nodes: ["Findings", "Limitations", "Implications"] },
  ],
  metrics: [
    { label: "Sample provenance", value: "Documented", note: "Inclusion criteria explicit" },
    { label: "Effect uncertainty", value: "Reported", note: "Confidence intervals" },
    { label: "Reproducibility", value: "Checklist", note: "Artefacts attached" },
    { label: "Claim-to-evidence", value: "Mapped", note: "Every claim traced" },
  ],
  risks: [
    ["Over-claiming", "High", "Confidence labels · Lead author"],
    ["Selection bias", "Medium", "Pre-registered criteria · Design owner"],
    ["Definition drift", "Medium", "Glossary in appendix · Reviewers"],
    ["Non-reproducible analysis", "Medium", "Scripted pipeline · Data steward"],
  ],
  phases: [
    { period: "Weeks 1–2", title: "Define & pre-register", detail: "Lock the definition of {topic} and the analysis plan." },
    { period: "Weeks 3–6", title: "Collect & document", detail: "Gather evidence with exclusions logged in the appendix." },
    { period: "Weeks 7–9", title: "Analyse & stress-test", detail: "Report effects with uncertainty, test alternative explanations." },
    { period: "Weeks 10–12", title: "Report & review", detail: "Write up limitations and implications for practice." },
  ],
  optimise: [
    "Transparency over polish",
    "Reproducibility artefacts alongside results",
    "Uncertainty reported, not hidden",
    "Limitations stated before implications",
  ],
  accept: [
    "Narrower claims with stronger support",
    "Longer reporting time",
    "Less dramatic headlines",
    "Extra appendix material",
  ],
  hierarchy: [
    { level: "Accountable", nodes: ["Principal investigator"] },
    { level: "Owns", nodes: ["Design lead", "Data steward", "Reviewer"] },
    { level: "Informs", nodes: ["Ethics board", "Domain experts", "Practice partners"] },
  ],
  casePattern: [
    "The team narrowed the construct before collecting data.",
    "Every exclusion was logged, which made the final sample defensible.",
    "Effect sizes replaced confident adjectives in the write-up.",
    "The limitation section became the most cited part of the work.",
  ],
  beforeState: [
    "Definitions vary by section",
    "Confidence language outruns evidence",
    "Analysis path undocumented",
    "Limitations buried in an appendix",
  ],
  afterState: [
    "One operational definition used throughout",
    "Confidence explicitly calibrated",
    "Scripted, reproducible analysis",
    "Limitations stated before implications",
  ],
};

const FINANCE: DomainProfile = {
  key: "finance",
  label: "Finance & Performance",
  contextPoints: [
    "Revenue quality now matters more than headline growth for {topic}.",
    "Cost base has grown faster than the revenue it supports.",
    "Working capital is committed before returns are visible.",
    "Forecast credibility depends on assumptions that are rarely written down.",
  ],
  levers: [
    {
      title: "Make the numbers traceable",
      body: "Every figure in the {topic} case should trace to a source, an assumption or an owner — nothing else.",
      signal: "100% figures traced",
    },
    {
      title: "Separate driver from outcome",
      body: "Instrument leading indicators so intervention happens before the outcome is published.",
      signal: "Leading indicators reviewed monthly",
    },
    {
      title: "Gate the capital",
      body: "Release investment in tranches tied to evidence, not to a single annual approval.",
      signal: "Tranche gates with evidence",
    },
  ],
  problems: [
    "Business cases are approved once and rarely revisited.",
    "Cost allocation obscures which offers actually create margin.",
    "Forecast variance is explained after the fact, not predicted.",
    "Capital is committed without a stop condition.",
  ],
  responses: [
    "A stage-gated funding model with explicit stop conditions.",
    "Activity-based cost visibility per offer and segment.",
    "Driver-based forecasting with assumption registers.",
    "Pre-agreed thresholds for continuation and exit.",
  ],
  process: [
    ["Baseline", "Define the measured starting point and the accounting basis."],
    ["Model", "Express the plan as drivers, assumptions and sensitivities."],
    ["Approve", "Release funding in tranches with explicit release criteria."],
    ["Report", "Compare actuals to drivers monthly, not just to budget."],
    ["Reallocate", "Move capital on evidence at each gate."],
  ],
  tiers: [
    { label: "Outcome", nodes: ["Revenue quality", "Margin", "Cash"] },
    { label: "Drivers", nodes: ["Volume", "Price", "Cost to serve"] },
    { label: "Controls", nodes: ["Assumptions", "Approvals", "Audit trail"] },
  ],
  metrics: [
    { label: "Gross margin", value: "Target to set", note: "By offer, audited basis" },
    { label: "Forecast accuracy", value: "Measured", note: "Driver-based variance" },
    { label: "Payback period", value: "Gated", note: "Tranche release criteria" },
    { label: "Cost per output", value: "Allocated", note: "Activity-based" },
  ],
  risks: [
    ["Optimistic assumptions", "High", "Sensitivity analysis · Finance owner"],
    ["Cost creep", "Medium", "Monthly driver review · Budget holder"],
    ["Cash timing", "High", "Working capital model · Treasury"],
    ["Benefit double-counting", "Medium", "Single benefits register · PMO"],
  ],
  phases: [
    { period: "Month 1", title: "Baseline & assumptions", detail: "Publish the assumption register for {topic}." },
    { period: "Months 2–3", title: "Model scenarios", detail: "Test base, upside and downside with sensitivities." },
    { period: "Months 4–6", title: "Release tranche one", detail: "Fund only the evidence-generating portion of the plan." },
    { period: "Months 7–12", title: "Gate and reallocate", detail: "Continue, pivot or stop on measured evidence." },
  ],
  optimise: [
    "Traceability of every figure",
    "Leading indicators over lagging reports",
    "Tranche funding with stop conditions",
    "Cash and margin visibility per offer",
  ],
  accept: [
    "Slower first approval",
    "Some initiatives stop early",
    "More reporting discipline",
    "Fewer large one-off bets",
  ],
  hierarchy: [
    { level: "Accountable", nodes: ["Chief financial officer"] },
    { level: "Owns", nodes: ["FP&A lead", "Commercial finance", "Treasury"] },
    { level: "Informs", nodes: ["Business unit leads", "PMO", "Audit"] },
  ],
  casePattern: [
    "A single assumption register replaced three competing spreadsheets.",
    "The first tranche funded measurement before delivery.",
    "One initiative was stopped at gate two and reallocated within a month.",
    "Forecast accuracy improved because drivers, not totals, were discussed.",
  ],
  beforeState: [
    "One-time business case, never revisited",
    "Blended cost hides offer margin",
    "Variance explained after the close",
    "Capital released without stop conditions",
  ],
  afterState: [
    "Assumption register owned and reviewed",
    "Activity-based margin by offer",
    "Driver forecasts reviewed monthly",
    "Tranche gates with defined stop rules",
  ],
};

const PRODUCT: DomainProfile = {
  key: "product",
  label: "Product & Growth",
  contextPoints: [
    "Users adopt {topic} in fragments, so value is never fully realised.",
    "Onboarding friction, not feature gaps, is the largest leak in the funnel.",
    "Roadmaps are driven by request volume rather than outcome evidence.",
    "Positioning is unclear, which raises acquisition cost across every channel.",
  ],
  levers: [
    {
      title: "Narrow the promise",
      body: "Make one outcome for {topic} unmistakable in the product, the pricing and the first-run experience.",
      signal: "One primary outcome in-product",
    },
    {
      title: "Remove first-run friction",
      body: "Instrument the first ten minutes and delete steps that do not earn their place.",
      signal: "Time-to-first-value measured",
    },
    {
      title: "Close the loop with evidence",
      body: "Every roadmap item names the metric it moves and the evidence that would stop it.",
      signal: "Outcome evidence per item",
    },
  ],
  problems: [
    "Value is buried behind configuration and setup.",
    "Requests are prioritised without an outcome metric.",
    "Activation and retention are owned by different teams.",
    "Pricing does not map to the value actually delivered.",
  ],
  responses: [
    "A guided first-run path with a single success moment.",
    "Roadmap items with named metrics and stop rules.",
    "One funnel dashboard owned jointly by product and growth.",
    "Packaging aligned to the outcome, not the feature count.",
  ],
  process: [
    ["Discover", "Evidence from interviews, funnel data and support themes."],
    ["Define", "One outcome metric and a stop rule for the bet."],
    ["Prototype", "Small, reversible test before engineering commitment."],
    ["Launch", "Instrumented release with a defined success threshold."],
    ["Learn", "Scale, iterate or retire based on observed behaviour."],
  ],
  tiers: [
    { label: "Promise", nodes: ["Positioning", "Pricing", "First-run"] },
    { label: "Product", nodes: ["Core workflow", "Automation", "Integrations"] },
    { label: "Learning", nodes: ["Analytics", "Experiments", "Support insight"] },
  ],
  metrics: [
    { label: "Time to first value", value: "Baseline to set", note: "Median, first session" },
    { label: "Activation rate", value: "Measure", note: "Defined success moment" },
    { label: "Retention (90d)", value: "Instrumented", note: "Cohort view" },
    { label: "Escalation volume", value: "Tracked", note: "Support themes" },
  ],
  risks: [
    ["Vanity metrics", "High", "Outcome metric per bet · Product lead"],
    ["Scope creep", "High", "Stop rules at define stage · PM"],
    ["Onboarding regressions", "Medium", "Activation guardrail · Growth"],
    ["Positioning drift", "Medium", "Message test each quarter · Marketing"],
  ],
  phases: [
    { period: "Weeks 1–2", title: "Instrument the funnel", detail: "Expose the first-run journey for {topic} and define the success moment." },
    { period: "Weeks 3–6", title: "Remove friction", detail: "Ship one guided path and measure time-to-first-value." },
    { period: "Weeks 7–10", title: "Test the promise", detail: "Run a message and pricing test against the same funnel." },
    { period: "Weeks 11–12", title: "Scale what moved", detail: "Double down on the observed winner; retire the rest." },
  ],
  optimise: [
    "One clear outcome over many features",
    "Reversible experiments over big releases",
    "Evidence per roadmap item",
    "Shared funnel ownership",
  ],
  accept: [
    "Saying no to loud requests",
    "Smaller launches, more often",
    "Less breadth in the short term",
    "Direct behaviour data over opinion",
  ],
  hierarchy: [
    { level: "Accountable", nodes: ["Head of product"] },
    { level: "Owns", nodes: ["Growth lead", "Design lead", "Engineering lead"] },
    { level: "Informs", nodes: ["Support", "Sales", "Customer success"] },
  ],
  casePattern: [
    "The team deleted four onboarding steps before adding anything new.",
    "Time-to-first-value became the shared metric across three teams.",
    "One loud request was declined with evidence, which improved roadmap trust.",
    "A pricing change followed the outcome, not the feature list.",
  ],
  beforeState: [
    "Onboarding front-loaded with configuration",
    "Roadmap ranked by request volume",
    "Funnel owned by separate teams",
    "Value claimed, not instrumented",
  ],
  afterState: [
    "Guided first-run to one success moment",
    "Roadmap tied to outcome metrics",
    "One shared funnel dashboard",
    "Value measured and reviewed",
  ],
};

const EDUCATION: DomainProfile = {
  key: "education",
  label: "Education & Learning",
  contextPoints: [
    "Learners arrive with uneven prior knowledge of {topic}.",
    "Assessment rewards recall more reliably than it rewards application.",
    "Feedback loops are slow, so misconceptions persist.",
    "Accessibility and inclusion need to be designed, not retrofitted.",
  ],
  levers: [
    {
      title: "Make outcomes explicit",
      body: "State what a learner should be able to do with {topic}, and align every assessment to it.",
      signal: "Constructive alignment shown",
    },
    {
      title: "Shorten the feedback loop",
      body: "Build small, frequent checks so misconceptions are corrected within the same session.",
      signal: "Checkpoint every session",
    },
    {
      title: "Design for access",
      body: "Multiple representations, captioned media and flexible pacing from the first draft.",
      signal: "Accessibility checked at design",
    },
  ],
  problems: [
    "Content coverage crowds out practice.",
    "Assessments measure recall rather than capability.",
    "Learners receive feedback after the moment has passed.",
    "Accessibility is addressed late, which raises cost and lowers quality.",
  ],
  responses: [
    "Outcome-first design with fewer, deeper topics.",
    "Applied tasks with visible success criteria.",
    "In-session checkpoints with immediate feedback.",
    "Accessibility criteria embedded in review.",
  ],
  process: [
    ["Frame", "Name the outcome and the learner's starting point."],
    ["Model", "Demonstrate the skill with a worked example."],
    ["Practise", "Deliberate practice with immediate feedback."],
    ["Assess", "Applied task aligned to the stated outcome."],
    ["Reflect", "Structured reflection that transfers to new contexts."],
  ],
  tiers: [
    { label: "Intent", nodes: ["Outcomes", "Learner profile", "Assessment"] },
    { label: "Experience", nodes: ["Modelling", "Practice", "Feedback"] },
    { label: "Support", nodes: ["Accessibility", "Coaching", "Resources"] },
  ],
  metrics: [
    { label: "Outcome attainment", value: "Define criteria", note: "Applied assessment" },
    { label: "Feedback latency", value: "Set target", note: "Hours, not weeks" },
    { label: "Engagement breadth", value: "Tracked", note: "Not just click counts" },
    { label: "Accessibility coverage", value: "Audited", note: "Reusable checklist" },
  ],
  risks: [
    ["Coverage overload", "High", "Outcome-first syllabus · Programme lead"],
    ["Assessment mismatch", "Medium", "Constructive alignment review · Examiner"],
    ["Accessibility gaps", "High", "Design-stage audit · Inclusion lead"],
    ["Feedback backlog", "Medium", "Checkpoint cadence · Teaching team"],
  ],
  phases: [
    { period: "Weeks 1–2", title: "Define outcomes", detail: "Write observable outcomes for {topic} with success criteria." },
    { period: "Weeks 3–5", title: "Redesign checkpoints", detail: "Introduce in-session feedback and one applied task." },
    { period: "Weeks 6–9", title: "Deliver & observe", detail: "Run the sequence and capture misconception patterns." },
    { period: "Weeks 10–12", title: "Evaluate & revise", detail: "Compare attainment to criteria and refine the weakest step." },
  ],
  optimise: [
    "Depth over coverage",
    "Practice with immediate feedback",
    "Accessible materials by default",
    "Assessment aligned to outcomes",
  ],
  accept: [
    "Fewer topics covered",
    "More preparation per session",
    "Time spent on feedback",
    "Slower content production",
  ],
  hierarchy: [
    { level: "Accountable", nodes: ["Programme lead"] },
    { level: "Owns", nodes: ["Module lead", "Assessment lead", "Inclusion lead"] },
    { level: "Informs", nodes: ["Tutors", "Learner reps", "Quality office"] },
  ],
  casePattern: [
    "The module cut two topics and added a weekly applied checkpoint.",
    "Feedback moved from end-of-term to within the session.",
    "One assessment was rewritten against explicit criteria.",
    "Learners who struggled early were identified in week two, not week ten.",
  ],
  beforeState: [
    "Coverage-driven syllabus",
    "Assessment by recall",
    "Feedback after the moment passed",
    "Accessibility reviewed at the end",
  ],
  afterState: [
    "Outcome-driven sequence",
    "Applied assessment with criteria",
    "Feedback within the session",
    "Accessibility designed in",
  ],
};

const HEALTHCARE: DomainProfile = {
  key: "healthcare",
  label: "Healthcare & Life Sciences",
  contextPoints: [
    "Demand for care is rising faster than the clinical workforce can grow.",
    "{topic} is judged on patient outcomes and safety, not on technology adoption.",
    "Regulators expect clinical evidence, data protection and clear accountability before scale.",
    "Clinicians already spend too much time on documentation; new tools must give that time back.",
  ],
  levers: [
    {
      title: "Start with the clinical need",
      body: "Choose one pathway where {topic} removes a measurable delay or error, and let clinicians define what success looks like.",
      signal: "One pathway with a clinical owner",
    },
    {
      title: "Make it safe by design",
      body: "Build consent, data protection, bias checks and human review into the workflow before the first patient is affected.",
      signal: "Clinical safety case signed off",
    },
    {
      title: "Prove it, then scale it",
      body: "Run a controlled pilot, compare against the current standard of care, and expand only on evidence.",
      signal: "Outcome compared with baseline",
    },
  ],
  problems: [
    "Pilots succeed in one ward and never reach the rest of the system.",
    "Data sits in separate systems, so the full patient picture is rarely available.",
    "Clinicians are asked to adopt tools that add clicks instead of removing them.",
    "Safety and governance reviews start after the solution is already chosen.",
  ],
  responses: [
    "A named clinical owner and a single, measurable patient outcome per pilot.",
    "Interoperable data standards agreed before any procurement.",
    "Workflow design with frontline staff, tested in real shifts.",
    "A clinical safety case and data-protection review from day one.",
  ],
  process: [
    ["Identify the need", "Clinicians name the delay, error or burden that {topic} should address."],
    ["Design with staff", "Workflow, alerts and hand-offs are co-designed with the people who will use them."],
    ["Assure safety", "Clinical safety, privacy and bias reviews are completed before go-live."],
    ["Pilot and measure", "A controlled pilot compares outcomes against the current standard of care."],
    ["Scale with evidence", "Roll-out expands site by site, with monitoring that continues after launch."],
  ],
  tiers: [
    { label: "Care delivery", nodes: ["Clinicians & nurses", "Patient apps", "Care pathways"] },
    { label: "Clinical intelligence", nodes: ["Decision support", "Risk scoring", "Alerts & triage"] },
    { label: "Data platform", nodes: ["Electronic health record", "Imaging & labs", "Interoperability"] },
    { label: "Trust & governance", nodes: ["Consent & privacy", "Clinical safety", "Audit trail"] },
  ],
  metrics: [
    { label: "Patient outcome", value: "Baseline to set", note: "Agreed with the clinical owner" },
    { label: "Time to treatment", value: "Measured", note: "From referral to first intervention" },
    { label: "Clinician time saved", value: "Tracked", note: "Hours per week, self-reported and logged" },
    { label: "Safety incidents", value: "Monitored", note: "Reported and reviewed monthly" },
  ],
  risks: [
    ["Patient safety", "High", "Clinical safety case · Clinical safety officer"],
    ["Data protection", "High", "Privacy impact assessment · Data protection officer"],
    ["Algorithmic bias", "Medium", "Subgroup performance review · Clinical lead"],
    ["Low adoption", "Medium", "Co-design with frontline staff · Service lead"],
  ],
  phases: [
    { period: "Months 1–2", title: "Define the need", detail: "Choose one pathway and agree the outcome {topic} must improve." },
    { period: "Months 3–4", title: "Design & assure", detail: "Co-design the workflow and complete safety and privacy reviews." },
    { period: "Months 5–8", title: "Controlled pilot", detail: "Run the pilot and compare results with the current standard of care." },
    { period: "Months 9–12", title: "Scale on evidence", detail: "Extend to further sites only where the pilot showed benefit." },
  ],
  optimise: [
    "Patient safety and outcomes first",
    "Less administrative burden for clinicians",
    "Evidence before scale",
    "Privacy and trust by design",
  ],
  accept: [
    "Slower roll-out than a technology-led plan",
    "Upfront investment in data quality",
    "Time from clinicians during design",
    "Stopping pilots that do not show benefit",
  ],
  hierarchy: [
    { level: "Accountable", nodes: ["Clinical director"] },
    { level: "Drives", nodes: ["Clinical safety officer", "Digital health lead", "Data protection officer"] },
    { level: "Contributes", nodes: ["Frontline clinicians", "IT & data team", "Patient representatives"] },
  ],
  casePattern: [
    "One clinical pathway was chosen, with a clinician as the owner.",
    "Staff co-designed the workflow, so the tool removed steps instead of adding them.",
    "A safety case and privacy review were completed before the first patient.",
    "Results were compared with the existing standard of care before expanding.",
  ],
  beforeState: [
    "Information scattered across separate systems",
    "Clinicians re-enter the same data several times",
    "Pilots stall after the first ward",
    "Safety reviews happen late",
  ],
  afterState: [
    "One view of the patient where it is needed",
    "Documentation time handed back to care",
    "Proven pilots scale site by site",
    "Safety and privacy designed in from the start",
  ],
};

const SUSTAINABILITY: DomainProfile = {
  key: "sustainability",
  label: "Sustainability & Environment",
  contextPoints: [
    "Climate commitments are now tracked by regulators, investors and customers.",
    "{topic} turns long-term targets into decisions that have to be made this year.",
    "Energy and resource costs make sustainability a financial question as well as an ethical one.",
    "Credible progress needs measured data, not just pledges.",
  ],
  levers: [
    {
      title: "Measure the baseline",
      body: "Establish where emissions, energy use and waste actually come from before choosing actions for {topic}.",
      signal: "Baseline covering the main sources",
    },
    {
      title: "Act where impact is largest",
      body: "Prioritise the few sources that account for most of the footprint, and fund them first.",
      signal: "Top sources each have a plan",
    },
    {
      title: "Report honestly",
      body: "Publish progress against the baseline, including what has not worked, so targets stay credible.",
      signal: "Annual progress report",
    },
  ],
  problems: [
    "Targets are announced before the baseline is measured.",
    "Effort is spread across many small actions with little combined impact.",
    "Data comes from estimates rather than meters, invoices and suppliers.",
    "Progress reports focus on activity instead of results.",
  ],
  responses: [
    "A measured baseline with clear boundaries and data sources.",
    "Funding focused on the largest sources of impact.",
    "Supplier and operational data collected on a regular cycle.",
    "Reporting against the baseline, with results and setbacks.",
  ],
  process: [
    ["Measure", "Collect energy, emissions and waste data for {topic} from real sources."],
    ["Prioritise", "Rank sources by size and by the cost of reducing them."],
    ["Act", "Fund and deliver the highest-impact reductions first."],
    ["Verify", "Check results against the baseline with the same method."],
    ["Report", "Publish progress, lessons and the next set of targets."],
  ],
  tiers: [
    { label: "Targets", nodes: ["Science-based goals", "Interim milestones", "Accountability"] },
    { label: "Actions", nodes: ["Energy efficiency", "Renewable supply", "Waste & circularity"] },
    { label: "Data", nodes: ["Metering", "Supplier data", "Emission factors"] },
    { label: "Governance", nodes: ["Board oversight", "Assurance", "Disclosure"] },
  ],
  metrics: [
    { label: "Emissions vs baseline", value: "Measured", note: "Same scope and method each year" },
    { label: "Energy intensity", value: "Tracked", note: "Energy per unit of output" },
    { label: "Renewable share", value: "Reported", note: "Of total energy used" },
    { label: "Waste diverted", value: "Monitored", note: "From landfill, by weight" },
  ],
  risks: [
    ["Greenwashing claims", "High", "Independent assurance · Sustainability lead"],
    ["Poor data quality", "High", "Metering and supplier data plan · Data owner"],
    ["Cost overruns", "Medium", "Phased investment cases · Finance partner"],
    ["Regulatory change", "Medium", "Horizon scanning · Compliance"],
  ],
  phases: [
    { period: "Quarter 1", title: "Baseline", detail: "Measure the current footprint of {topic} with clear boundaries." },
    { period: "Quarter 2", title: "Prioritise", detail: "Agree the few actions that deliver most of the reduction." },
    { period: "Quarters 3–4", title: "Deliver", detail: "Fund and implement the first reductions and track results." },
    { period: "Year 2", title: "Verify & report", detail: "Assure the results and publish progress against the baseline." },
  ],
  optimise: [
    "Measured results over announcements",
    "The largest sources of impact first",
    "Credibility with regulators and investors",
    "Long-term cost savings",
  ],
  accept: [
    "Upfront investment before savings appear",
    "Slower progress on small, visible actions",
    "Effort to collect supplier data",
    "Reporting setbacks openly",
  ],
  hierarchy: [
    { level: "Accountable", nodes: ["Sustainability sponsor"] },
    { level: "Drives", nodes: ["Sustainability lead", "Operations lead", "Finance partner"] },
    { level: "Contributes", nodes: ["Facilities", "Procurement", "Suppliers"] },
  ],
  casePattern: [
    "The baseline showed that a few sources made up most of the footprint.",
    "Investment went to those sources first, with a payback case for each.",
    "Supplier data replaced estimates in the second year.",
    "Progress was reported against the baseline, including what slipped.",
  ],
  beforeState: [
    "Targets set without a measured baseline",
    "Many small, disconnected initiatives",
    "Estimates instead of measured data",
    "Reports describe activity, not results",
  ],
  afterState: [
    "A measured, assured baseline",
    "Funding focused where impact is largest",
    "Regular data from meters and suppliers",
    "Progress reported against targets",
  ],
};

const GENERIC: DomainProfile = {
  ...STRATEGY,
  key: "generic",
  label: "General Programme",
};

const PROFILES: Record<string, DomainProfile> = {
  technology: TECHNOLOGY,
  strategy: STRATEGY,
  research: RESEARCH,
  finance: FINANCE,
  product: PRODUCT,
  education: EDUCATION,
  healthcare: HEALTHCARE,
  sustainability: SUSTAINABILITY,
};

/**
 * Picks the profile with the strongest topic signal (weighted, across all domains) instead of the first regex that
 * matches. "AI in modern healthcare" is therefore a healthcare deck, not an infrastructure deck.
 */
export function detectDomain(topic: string): DomainProfile {
  const best = scoreDomains(topic)[0];
  return (best && PROFILES[best.key]) || GENERIC;
}

export { PROFILES };
