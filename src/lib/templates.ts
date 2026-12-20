import { THEMES, getTheme } from "@/lib/themes";
import type { ThemeTokens } from "@/lib/types";
import { MORE_META } from "@/lib/templates-more";

export const TEMPLATE_CATEGORIES = [
  { id: "corporate-executive", label: "Corporate & executive", blurb: "Board papers, annual reviews, governance updates" },
  { id: "business-strategy", label: "Business & strategy", blurb: "Consulting exhibits, operating models, transformation cases" },
  { id: "startup-investor", label: "Startup & investor pitch", blurb: "Fundraising stories, product launches, seed decks" },
  { id: "academic-education", label: "Academic & education", blurb: "Lectures, seminars, coursework, thesis defences" },
  { id: "ai-software", label: "AI, ML & software engineering", blurb: "Architecture reviews, model results, incident write-ups" },
  { id: "research-scientific", label: "Research & scientific", blurb: "Methods, results, peer-review style evidence" },
  { id: "finance-analytics", label: "Finance & analytics", blurb: "Budgets, forecasts, KPI dashboards, audit findings" },
  { id: "marketing-brand", label: "Marketing & branding", blurb: "Campaigns, brand books, customer journeys" },
  { id: "portfolio-casestudy", label: "Portfolio & case studies", blurb: "Project showcases, agency case studies" },
  { id: "editorial-creative", label: "Editorial & creative", blurb: "Long-form features, expressive layouts, bold typography" },
  { id: "school-kids", label: "School & kids", blurb: "Classroom lessons, science projects, school assemblies" },
  { id: "health-nature", label: "Health, nature & social good", blurb: "Healthcare, environment, charities and community work" },
  { id: "events-culture", label: "Events, culture & lifestyle", blurb: "Weddings, festivals, food, music and celebrations" },
  { id: "government-legal", label: "Government, legal & policy", blurb: "Public services, consultations, legal briefs and compliance" },
  { id: "product-sales", label: "Product, sales & training", blurb: "Product roadmaps, sales kickoffs, onboarding and training" },
] as const;

export type TemplateCategoryId = (typeof TEMPLATE_CATEGORIES)[number]["id"];

export type TemplateMeta = {
  id: string;
  name: string;
  category: TemplateCategoryId;
  description: string;
  tags: string[];
  industries: string[];
  audiences: string[];
  formality: 1 | 2 | 3 | 4 | 5;
  density: "low" | "medium" | "high";
  bestFor: string;
  avoidWhen: string;
  license: "Original — SlideForge AI";
  aspect: "16:9";
  layouts: "All 25 registered archetypes";
  tested: boolean;
};

const META: Omit<TemplateMeta, "name" | "license" | "aspect" | "layouts" | "tested">[] = [
  {
    id: "executive-business",
    category: "corporate-executive",
    description: "Warm boardroom authority with serif headings and brass detailing.",
    tags: ["board", "annual review", "governance", "serif", "formal"],
    industries: ["Enterprise", "Financial services", "Public sector"],
    audiences: ["Board", "Executive committee", "Investors"],
    formality: 5,
    density: "medium",
    bestFor: "Decision papers where credibility matters more than novelty",
    avoidWhen: "You need high visual energy for a product launch",
  },
  {
    id: "boardroom-slate",
    category: "corporate-executive",
    description: "Architectural rules, metallic accent, zero-radius geometry.",
    tags: ["board", "minimal", "architecture", "restrained"],
    industries: ["Enterprise", "Consulting", "Legal"],
    audiences: ["Board", "Directors", "Committee"],
    formality: 5,
    density: "medium",
    bestFor: "Formal governance packs and risk papers",
    avoidWhen: "The audience expects warmth or storytelling",
  },
  {
    id: "heritage-serif",
    category: "corporate-executive",
    description: "Printed annual-report feel with deep burgundy accent.",
    tags: ["annual report", "institutional", "serif", "print"],
    industries: ["Finance", "Education", "Foundations"],
    audiences: ["Stakeholders", "Trustees", "Board"],
    formality: 5,
    density: "medium",
    bestFor: "Institutional storytelling with long-form evidence",
    avoidWhen: "Slides must carry dense dashboards",
  },
  {
    id: "corporate-blue",
    category: "corporate-executive",
    description: "Blue-chip clarity with strong information zoning.",
    tags: ["corporate", "enterprise", "trust", "blue"],
    industries: ["Enterprise", "Technology", "Consulting"],
    audiences: ["Leadership", "Clients", "Procurement"],
    formality: 4,
    density: "medium",
    bestFor: "Client-facing delivery updates and proposals",
    avoidWhen: "You need edge or editorial personality",
  },
  {
    id: "strategy-consulting",
    category: "business-strategy",
    description: "Exhibit-first consulting layout with takeaway markers.",
    tags: ["consulting", "exhibit", "MECE", "strategy"],
    industries: ["Consulting", "Enterprise", "Private equity"],
    audiences: ["Executive committee", "Partners", "Clients"],
    formality: 4,
    density: "high",
    bestFor: "Structured arguments with charts, tables and exhibit labels",
    avoidWhen: "The narrative is emotional rather than analytical",
  },
  {
    id: "operating-model",
    category: "business-strategy",
    description: "Layered-zone diagrams with teal structural accents.",
    tags: ["operating model", "systems", "process", "zones"],
    industries: ["Enterprise", "Technology", "Healthcare"],
    audiences: ["Operating committee", "Transformation leads"],
    formality: 4,
    density: "medium",
    bestFor: "Explaining who owns what and how work flows",
    avoidWhen: "You need a single hero visual",
  },
  {
    id: "minimal-light",
    category: "business-strategy",
    description: "Editorial whitespace with a single warm accent.",
    tags: ["minimal", "editorial", "clean", "neutral"],
    industries: ["Any"],
    audiences: ["Any"],
    formality: 3,
    density: "low",
    bestFor: "General-purpose decks where clarity beats decoration",
    avoidWhen: "The topic needs a strong visual identity",
  },
  {
    id: "startup-pitch",
    category: "startup-investor",
    description: "Violet-cyan momentum with rounded depth for fundraising.",
    tags: ["pitch", "fundraising", "startup", "venture"],
    industries: ["Startup", "Technology", "Consumer"],
    audiences: ["Investors", "VCs", "Partners"],
    formality: 2,
    density: "medium",
    bestFor: "Investor stories with traction charts and market sizing",
    avoidWhen: "The audience is a conservative board",
  },
  {
    id: "venture-bold",
    category: "startup-investor",
    description: "Black canvas, oversized headlines, one hot accent.",
    tags: ["bold", "launch", "pitch", "high contrast"],
    industries: ["Startup", "Consumer", "Media"],
    audiences: ["Investors", "Press", "Customers"],
    formality: 1,
    density: "low",
    bestFor: "Launch moments that need to be remembered",
    avoidWhen: "Dense financial evidence must be read",
  },
  {
    id: "seed-deck",
    category: "startup-investor",
    description: "Warm, friendly early-stage story with soft frames.",
    tags: ["seed", "friendly", "warm", "pitch"],
    industries: ["Startup", "Consumer", "Social impact"],
    audiences: ["Angel investors", "Accelerators", "Partners"],
    formality: 2,
    density: "medium",
    bestFor: "Founder-led narrative with product screenshots",
    avoidWhen: "You need maximum gravitas",
  },
  {
    id: "academic-research",
    category: "academic-education",
    description: "Scholarly restraint with evidence-first structure.",
    tags: ["academic", "research", "paper", "serif"],
    industries: ["Education", "Research"],
    audiences: ["Reviewers", "Examining board", "Academics"],
    formality: 5,
    density: "medium",
    bestFor: "Conference talks and thesis defences",
    avoidWhen: "The audience is a startup investor",
  },
  {
    id: "university-project",
    category: "academic-education",
    description: "Clear coursework structure with defensible hierarchy.",
    tags: ["university", "coursework", "project", "assignment"],
    industries: ["Education"],
    audiences: ["Lecturers", "Classmates", "Assessors"],
    formality: 4,
    density: "medium",
    bestFor: "Module projects, group assignments, study reports",
    avoidWhen: "The deck must look commercial",
  },
  {
    id: "lecture-notes",
    category: "academic-education",
    description: "Teaching board structure with large, legible body text.",
    tags: ["lecture", "teaching", "training", "legible"],
    industries: ["Education", "Training", "Public sector"],
    audiences: ["Students", "Trainees", "New starters"],
    formality: 3,
    density: "medium",
    bestFor: "Teaching sessions with numbered steps and examples",
    avoidWhen: "You need an executive summary deck",
  },
  {
    id: "seminar-warm",
    category: "academic-education",
    description: "Small-group seminar feel on warm paper stock.",
    tags: ["seminar", "discussion", "warm", "paper"],
    industries: ["Education", "Humanities"],
    audiences: ["Seminar group", "Faculty", "Workshop"],
    formality: 3,
    density: "medium",
    bestFor: "Reading discussions and qualitative research",
    avoidWhen: "The content is heavy on data tables",
  },
  {
    id: "technical-engineering",
    category: "ai-software",
    description: "Blueprint grid with monospace metadata and layered tiers.",
    tags: ["technical", "architecture", "engineering", "infra"],
    industries: ["Technology", "Engineering", "Telecoms"],
    audiences: ["Engineers", "Architects", "CTO"],
    formality: 3,
    density: "high",
    bestFor: "Reference architectures, platform reviews, SLO reporting",
    avoidWhen: "The audience is non-technical marketing",
  },
  {
    id: "developer-dark",
    category: "ai-software",
    description: "Repository aesthetic with terminal accent and square corners.",
    tags: ["developer", "code", "dark", "engineering"],
    industries: ["Software", "Open source", "Platform"],
    audiences: ["Developers", "SRE", "Engineering leadership"],
    formality: 2,
    density: "high",
    bestFor: "Code explanations, incident reviews, API design",
    avoidWhen: "Printed in a bright room for older audiences",
  },
  {
    id: "ml-notebook",
    category: "ai-software",
    description: "Experiment-tracking structure with plotted evidence.",
    tags: ["machine learning", "AI", "experiments", "notebook"],
    industries: ["AI", "Research", "Data"],
    audiences: ["Data scientists", "Product", "Research leads"],
    formality: 3,
    density: "high",
    bestFor: "Model results, ablations, error analysis",
    avoidWhen: "There are no measurements to show",
  },
  {
    id: "data-visualization",
    category: "finance-analytics",
    description: "Dark analyst workstation tuned for dense signals.",
    tags: ["dashboard", "data", "analytics", "dark"],
    industries: ["Analytics", "Technology", "Consulting"],
    audiences: ["Analysts", "Data teams", "Leadership"],
    formality: 3,
    density: "high",
    bestFor: "Chart-heavy reviews and monitoring summaries",
    avoidWhen: "The deck is mostly prose",
  },
  {
    id: "financial-report",
    category: "finance-analytics",
    description: "Sober green audited-figures reporting.",
    tags: ["finance", "report", "audit", "budget"],
    industries: ["Finance", "Enterprise", "Public sector"],
    audiences: ["CFO", "Audit committee", "Board"],
    formality: 5,
    density: "high",
    bestFor: "Budget reviews, variance analysis, KPI scorecards",
    avoidWhen: "The tone should be creative",
  },
  {
    id: "audit-ledger",
    category: "finance-analytics",
    description: "Ledger grid with tabular numerals and evidence footnotes.",
    tags: ["audit", "controls", "ledger", "compliance"],
    industries: ["Finance", "Regulated", "Assurance"],
    audiences: ["Auditors", "Risk committee", "Regulators"],
    formality: 5,
    density: "high",
    bestFor: "Controls testing, findings, remediation tracking",
    avoidWhen: "You need an inspirational narrative",
  },
  {
    id: "market-ticker",
    category: "finance-analytics",
    description: "Metric-first cards with directional accents on light ground.",
    tags: ["KPI", "metrics", "ticker", "performance"],
    industries: ["Finance", "SaaS", "Retail"],
    audiences: ["Operators", "Sales leadership", "Board"],
    formality: 4,
    density: "high",
    bestFor: "Weekly performance reviews and target tracking",
    avoidWhen: "The content is conceptual rather than measured",
  },
  {
    id: "modern-editorial",
    category: "editorial-creative",
    description: "Magazine hierarchy with rose accent and strong rules.",
    tags: ["editorial", "magazine", "feature", "typography"],
    industries: ["Media", "Culture", "Consumer"],
    audiences: ["Readers", "Partners", "Press"],
    formality: 3,
    density: "medium",
    bestFor: "Narrative features, thought leadership, essays",
    avoidWhen: "The audience needs dense tables",
  },
  {
    id: "brand-editorial",
    category: "marketing-brand",
    description: "Luxury brand book with immense serif and bronze hairlines.",
    tags: ["brand", "luxury", "editorial", "guidelines"],
    industries: ["Luxury", "Fashion", "Hospitality"],
    audiences: ["Brand team", "Agencies", "Partners"],
    formality: 4,
    density: "low",
    bestFor: "Brand strategy, identity rationale, campaign concepts",
    avoidWhen: "Stakeholders need operational detail",
  },
  {
    id: "campaign-bright",
    category: "marketing-brand",
    description: "Poster energy with saturated blocks and rounded frames.",
    tags: ["campaign", "marketing", "poster", "bright"],
    industries: ["Consumer", "Retail", "Media"],
    audiences: ["Marketing team", "Agencies", "Customers"],
    formality: 2,
    density: "medium",
    bestFor: "Campaign pitches, channel plans, creative reviews",
    avoidWhen: "The deck is a regulatory submission",
  },
  {
    id: "social-launch",
    category: "marketing-brand",
    description: "Feed-native dark styling with gradient halos.",
    tags: ["launch", "social", "gradient", "dark"],
    industries: ["Technology", "Consumer", "Gaming"],
    audiences: ["Growth team", "Creators", "Press"],
    formality: 1,
    density: "medium",
    bestFor: "Product drops and social-first announcements",
    avoidWhen: "Printed handouts are required",
  },
  {
    id: "creative-portfolio",
    category: "portfolio-casestudy",
    description: "Gallery darkness with expressive coral and gold accents.",
    tags: ["portfolio", "creative", "showcase", "dark"],
    industries: ["Design", "Creative", "Media"],
    audiences: ["Clients", "Hiring managers", "Peers"],
    formality: 2,
    density: "low",
    bestFor: "Personal portfolios and visual project showcases",
    avoidWhen: "The content needs strict tabular evidence",
  },
  {
    id: "studio-case",
    category: "portfolio-casestudy",
    description: "Agency case-study framing with metadata rail and stamp accent.",
    tags: ["case study", "agency", "before after", "project"],
    industries: ["Agencies", "Consulting", "Product"],
    audiences: ["Clients", "Prospects", "Leadership"],
    formality: 3,
    density: "medium",
    bestFor: "Before/after transformations with measured outcomes",
    avoidWhen: "There is no outcome to prove",
  },
  {
    id: "gallery-grid",
    category: "portfolio-casestudy",
    description: "Museum-wall restraint with image plates and thin captions.",
    tags: ["gallery", "images", "minimal", "captions"],
    industries: ["Art", "Design", "Architecture"],
    audiences: ["Curators", "Clients", "Public"],
    formality: 3,
    density: "low",
    bestFor: "Image-led work where captions carry meaning",
    avoidWhen: "Text volume is high",
  },
  {
    id: "minimal-dark",
    category: "editorial-creative",
    description: "Focused control-room darkness with mint instrumentation.",
    tags: ["dark", "minimal", "focus", "product"],
    industries: ["Technology", "Product", "Media"],
    audiences: ["Product teams", "Engineering", "Press"],
    formality: 3,
    density: "medium",
    bestFor: "Product deep-dives and engineering all-hands",
    avoidWhen: "Printed on paper for a formal board pack",
  },
  {
    id: "brutalist-slab",
    category: "editorial-creative",
    description: "Raw black rules, heavy slabs, electric blue accent.",
    tags: ["brutalist", "bold", "typography", "statement"],
    industries: ["Design", "Culture", "Media"],
    audiences: ["Creative peers", "Press", "Cultural partners"],
    formality: 1,
    density: "low",
    bestFor: "Provocations, manifestos, design critique",
    avoidWhen: "The audience is risk-averse",
  },
  {
    id: "editorial-warm",
    category: "editorial-creative",
    description: "Long-form magazine feature on warm paper.",
    tags: ["editorial", "feature", "warm", "long form"],
    industries: ["Media", "Research", "Culture"],
    audiences: ["Readers", "Members", "Partners"],
    formality: 3,
    density: "medium",
    bestFor: "Investigations, interviews, narrative research",
    avoidWhen: "The deck is a rapid decision memo",
  },
  {
    id: "journal-peer",
    category: "research-scientific",
    description: "Reprint proportions with dense evidence and strict rules.",
    tags: ["journal", "scientific", "peer review", "methods"],
    industries: ["Research", "Healthcare", "Academia"],
    audiences: ["Peer reviewers", "Conference", "Ethics board"],
    formality: 5,
    density: "high",
    bestFor: "Methodology, results and limitations with citations",
    avoidWhen: "The talk is a keynote needing visual impact",
  },
  {
    id: "lab-report",
    category: "research-scientific",
    description: "Clinical calm with a single alert accent.",
    tags: ["lab", "clinical", "protocol", "results"],
    industries: ["Healthcare", "Life sciences", "Research"],
    audiences: ["Clinicians", "Lab leads", "Sponsors"],
    formality: 4,
    density: "high",
    bestFor: "Trial updates, protocol deviations, safety findings",
    avoidWhen: "The tone should be celebratory",
  },
  {
    id: "classroom-chalk",
    category: "school-kids",
    description: "A green chalkboard with chalk-yellow headings and big type.",
    tags: ["school", "classroom", "lesson", "chalkboard", "dark"],
    industries: ["Schools", "Coaching", "Education"],
    audiences: ["Students", "Teachers", "Parents"],
    formality: 2,
    density: "low",
    bestFor: "Lessons, revision sessions and class presentations",
    avoidWhen: "The audience is a board or investors",
  },
  {
    id: "crayon-bright",
    category: "school-kids",
    description: "Playful rounded blocks in bright crayon colours.",
    tags: ["kids", "fun", "colourful", "playful", "school"],
    industries: ["Primary schools", "Kids activities", "Events"],
    audiences: ["Children", "Students", "Parents"],
    formality: 1,
    density: "low",
    bestFor: "Young learners, school events, fun quizzes",
    avoidWhen: "The topic is formal or sensitive",
  },
  {
    id: "science-fair",
    category: "school-kids",
    description: "A graph-paper project board for experiments and results.",
    tags: ["science", "project", "experiment", "school", "grid"],
    industries: ["Schools", "Science clubs", "STEM programmes"],
    audiences: ["Students", "Judges", "Teachers"],
    formality: 2,
    density: "medium",
    bestFor: "Science projects, experiments, school exhibitions",
    avoidWhen: "You need a dark or luxurious look",
  },
  {
    id: "forest-calm",
    category: "health-nature",
    description: "Grounded greens with earthy brown highlights and serif titles.",
    tags: ["nature", "environment", "green", "sustainability", "calm"],
    industries: ["Environment", "Agriculture", "Sustainability"],
    audiences: ["Community", "Partners", "Students"],
    formality: 3,
    density: "medium",
    bestFor: "Climate, ecology, farming and sustainability talks",
    avoidWhen: "The deck needs high-energy colour",
  },
  {
    id: "ocean-breeze",
    category: "health-nature",
    description: "Fresh deep-sea blues and lagoon teal with wave arcs.",
    tags: ["ocean", "water", "blue", "fresh", "airy"],
    industries: ["Marine", "Tourism", "Wellness"],
    audiences: ["Public", "Students", "Clients"],
    formality: 3,
    density: "low",
    bestFor: "Water, oceans, wellness and travel topics",
    avoidWhen: "The data is dense and tabular",
  },
  {
    id: "care-clinic",
    category: "health-nature",
    description: "Reassuring clinical teal with soft rounded cards.",
    tags: ["health", "medical", "clinic", "care", "clean"],
    industries: ["Healthcare", "Pharma", "Public health"],
    audiences: ["Patients", "Clinicians", "Staff"],
    formality: 4,
    density: "medium",
    bestFor: "Health education, clinic updates, patient information",
    avoidWhen: "The topic needs a playful tone",
  },
  {
    id: "hope-nonprofit",
    category: "health-nature",
    description: "Warm terracotta storytelling with a growth-green impact colour.",
    tags: ["charity", "nonprofit", "ngo", "community", "impact"],
    industries: ["Charities", "NGOs", "Community groups"],
    audiences: ["Donors", "Volunteers", "Community"],
    formality: 3,
    density: "medium",
    bestFor: "Impact reports, fundraising, community programmes",
    avoidWhen: "The deck is a technical review",
  },
  {
    id: "midnight-gold",
    category: "corporate-executive",
    description: "Gold hairlines on midnight navy with stately serif headlines.",
    tags: ["premium", "luxury", "dark", "gold", "awards"],
    industries: ["Luxury", "Hospitality", "Enterprise"],
    audiences: ["Executives", "Guests", "Clients"],
    formality: 5,
    density: "low",
    bestFor: "Award nights, premium launches, annual galas",
    avoidWhen: "The deck will be printed in black and white",
  },
  {
    id: "urban-estate",
    category: "business-strategy",
    description: "Blueprint navy with a brass accent and crisp square plates.",
    tags: ["real estate", "property", "architecture", "construction"],
    industries: ["Real estate", "Construction", "Architecture"],
    audiences: ["Buyers", "Investors", "Clients"],
    formality: 4,
    density: "medium",
    bestFor: "Property listings, project proposals, site plans",
    avoidWhen: "The tone should be playful",
  },
  {
    id: "neon-night",
    category: "ai-software",
    description: "Cyan and magenta glow on a deep-space grid.",
    tags: ["futuristic", "neon", "dark", "ai", "gaming"],
    industries: ["Technology", "Gaming", "AI"],
    audiences: ["Developers", "Tech fans", "Students"],
    formality: 2,
    density: "medium",
    bestFor: "AI, gaming, cyber and future-tech talks",
    avoidWhen: "The audience prefers a conservative look",
  },
  {
    id: "fintech-mint",
    category: "finance-analytics",
    description: "Mint-green balance cards with a violet highlight.",
    tags: ["fintech", "money", "banking", "app", "fresh"],
    industries: ["Fintech", "Banking", "Payments"],
    audiences: ["Customers", "Investors", "Product teams"],
    formality: 3,
    density: "medium",
    bestFor: "Money apps, savings plans, product metrics",
    avoidWhen: "A formal audit report is needed",
  },
  {
    id: "pastel-pop",
    category: "marketing-brand",
    description: "Candy pastels, plum headlines and big rounded cards.",
    tags: ["pastel", "cute", "brand", "soft", "cheerful"],
    industries: ["Beauty", "Fashion", "Lifestyle"],
    audiences: ["Customers", "Followers", "Partners"],
    formality: 2,
    density: "low",
    bestFor: "Lifestyle brands, product drops, social campaigns",
    avoidWhen: "The topic is serious or technical",
  },
  {
    id: "sports-energy",
    category: "marketing-brand",
    description: "Scoreboard red and yellow with oversized numbers.",
    tags: ["sports", "fitness", "energy", "dark", "bold"],
    industries: ["Sports", "Fitness", "Events"],
    audiences: ["Teams", "Fans", "Sponsors"],
    formality: 2,
    density: "low",
    bestFor: "Team reports, match reviews, fitness programmes",
    avoidWhen: "The deck needs a calm, quiet tone",
  },
  {
    id: "sunset-glow",
    category: "editorial-creative",
    description: "Coral-to-gold glow on a violet dusk, cinematic serif titles.",
    tags: ["warm", "cinematic", "dark", "story", "creative"],
    industries: ["Media", "Film", "Events"],
    audiences: ["Audiences", "Fans", "Partners"],
    formality: 2,
    density: "low",
    bestFor: "Storytelling, film and music, event openers",
    avoidWhen: "Dense tables are the main content",
  },
  {
    id: "travel-journal",
    category: "portfolio-casestudy",
    description: "Postcard plates, map-blue routes and stamp-orange notes.",
    tags: ["travel", "tourism", "journal", "story", "warm"],
    industries: ["Tourism", "Hospitality", "Culture"],
    audiences: ["Travellers", "Clients", "Students"],
    formality: 2,
    density: "medium",
    bestFor: "Trip reports, destination guides, culture projects",
    avoidWhen: "A financial or technical review is needed",
  },
];

const LICENCE = "Original — SlideForge AI" as const;

export const TEMPLATES: TemplateMeta[] = [...META, ...MORE_META].map((meta) => {
  const theme = THEMES.find((candidate) => candidate.id === meta.id);
  return {
    ...meta,
    name: theme?.name ?? meta.id,
    license: LICENCE,
    aspect: "16:9",
    layouts: "All 25 registered archetypes",
    tested: Boolean(theme),
  };
});

export const TEMPLATE_MAP: Record<string, TemplateMeta> = Object.fromEntries(TEMPLATES.map((template) => [template.id, template]));

export function getTemplateMeta(themeId: string): TemplateMeta | undefined {
  return TEMPLATE_MAP[themeId];
}

export type TemplateMatchInput = {
  topic?: string;
  audience?: string;
  purpose?: string;
  tone?: string;
  slideTarget?: number;
};

export type TemplateMatch = { template: TemplateMeta; score: number; reason: string };

const KEYWORD_RULES: { category: TemplateCategoryId; weight: number; pattern: RegExp }[] = [
  { category: "ai-software", weight: 6, pattern: /(server|infrastructure|cloud|kubernetes|platform|architecture|devops|network|database|api|software|engineering|observability|machine learning|\bml\b|\bai\b|llm|model|code|incident|sre)/i },
  { category: "finance-analytics", weight: 6, pattern: /(finance|financial|revenue|margin|budget|investment|cost|pricing|profit|forecast|cash|audit|kpi|dashboard|variance|earnings)/i },
  { category: "startup-investor", weight: 6, pattern: /(pitch|startup|fundrais|seed|series a|investor|venture|launch|crowdfund|market size)/i },
  { category: "academic-education", weight: 6, pattern: /(academic|university|thesis|dissertation|lecture|seminar|module|course|student|assignment|teaching|exam)/i },
  { category: "research-scientific", weight: 6, pattern: /(research|study|methodology|literature|clinical|trial|scientific|peer review|hypothesis|findings)/i },
  { category: "marketing-brand", weight: 6, pattern: /(campaign|brand|marketing|audience|social|creative brief|content plan|positioning)/i },
  { category: "portfolio-casestudy", weight: 6, pattern: /(portfolio|case study|showcase|project review|agency|retrospective|before and after)/i },
  { category: "corporate-executive", weight: 5, pattern: /(board|executive|governance|annual review|stakeholder|committee|investor relations)/i },
  { category: "business-strategy", weight: 5, pattern: /(strategy|transformation|operating model|roadmap|consulting|market entry|business case)/i },
  { category: "editorial-creative", weight: 4, pattern: /(editorial|magazine|essay|manifesto|design|art|feature|thought leadership)/i },
  { category: "school-kids", weight: 6, pattern: /(school|kids|children|classroom|class \d+|grade \d+|std \d+|science (project|fair)|quiz|homework|assembly)/i },
  { category: "health-nature", weight: 6, pattern: /(health|medical|hospital|clinic\b|patient|nutrition|wellness|environment|climate|nature|forest|ocean|wildlife|pollution|recycl|sustainab|charity|nonprofit|\bngo\b|volunteer|community)/i },
  { category: "events-culture", weight: 6, pattern: /(wedding|anniversary|birthday|celebration|festival|concert|music|party|event\b|food|recipe|cooking|restaurant|travel|tourism|culture|fashion)/i },
  { category: "government-legal", weight: 6, pattern: /(government|council|policy|public service|citizen|legislation|regulation|legal|\blaw\b|court|compliance|contract|election|municipal)/i },
  { category: "product-sales", weight: 5, pattern: /(product roadmap|feature|\bux\b|user research|sales|quota|kickoff|pipeline|onboarding|training|\bhr\b|human resources|employee|recruit|hiring)/i },
];

const TONE_HINTS: Record<string, { categories: TemplateCategoryId[]; formality: number[] }> = {
  executive: { categories: ["corporate-executive", "finance-analytics", "business-strategy"], formality: [4, 5] },
  professional: { categories: ["business-strategy", "corporate-executive", "research-scientific"], formality: [3, 4] },
  academic: { categories: ["academic-education", "research-scientific"], formality: [4, 5] },
  technical: { categories: ["ai-software"], formality: [2, 3, 4] },
  persuasive: { categories: ["startup-investor", "marketing-brand"], formality: [1, 2, 3] },
  educational: { categories: ["academic-education", "editorial-creative"], formality: [2, 3, 4] },
};

const AUDIENCE_HINTS: { pattern: RegExp; categories: TemplateCategoryId[] }[] = [
  { pattern: /(board|director|committee|cfo|executive)/i, categories: ["corporate-executive", "finance-analytics"] },
  { pattern: /(investor|vc|angel|fund)/i, categories: ["startup-investor"] },
  { pattern: /(student|class|lecturer|tutor)/i, categories: ["academic-education"] },
  { pattern: /(engineer|developer|sre|architect|cto)/i, categories: ["ai-software"] },
  { pattern: /(client|customer|prospect)/i, categories: ["portfolio-casestudy", "marketing-brand", "business-strategy"] },
  { pattern: /(reviewer|peer|academic|researcher)/i, categories: ["research-scientific", "academic-education"] },
  { pattern: /(child|kid|pupil|parent|class \d+|grade \d+)/i, categories: ["school-kids"] },
  { pattern: /(patient|donor|volunteer|community|clinician)/i, categories: ["health-nature"] },
];

/** Deterministic template recommendation. The model is never asked to guess this. */
export function matchTemplates(input: TemplateMatchInput, limit = 3): TemplateMatch[] {
  const text = [input.topic, input.audience, input.purpose].filter(Boolean).join(" ");
  const reasons = new Map<string, string[]>();
  const scores = new Map<string, number>();

  const bump = (templateId: string, amount: number, reason: string) => {
    scores.set(templateId, (scores.get(templateId) ?? 0) + amount);
    const list = reasons.get(templateId) ?? [];
    if (!list.includes(reason)) list.push(reason);
    reasons.set(templateId, list);
  };

  for (const rule of KEYWORD_RULES) {
    if (!rule.pattern.test(text)) continue;
    for (const template of TEMPLATES) {
      if (template.category === rule.category) bump(template.id, rule.weight, `Topic matches ${TEMPLATE_CATEGORIES.find((category) => category.id === rule.category)?.label}`);
    }
  }

  const tone = (input.tone ?? "").toLowerCase();
  const toneHint = TONE_HINTS[tone];
  if (toneHint) {
    for (const template of TEMPLATES) {
      if (toneHint.categories.includes(template.category)) bump(template.id, 4, `${tone} tone`);
      if (toneHint.formality.includes(template.formality)) bump(template.id, 2, `Formality suits a ${tone} audience`);
    }
  }

  const audienceText = input.audience ?? "";
  for (const hint of AUDIENCE_HINTS) {
    if (!hint.pattern.test(audienceText)) continue;
    for (const template of TEMPLATES) {
      if (hint.categories.includes(template.category)) bump(template.id, 3, "Audience fit");
    }
  }

  const purpose = (input.purpose ?? "").toLowerCase();
  if (/(approve|decide|mandate|invest|fund)/.test(purpose)) {
    for (const template of TEMPLATES) {
      if (template.formality >= 4) bump(template.id, 2, "Decision-oriented purpose");
    }
  }
  if (/(launch|announce|persuade|sell)/.test(purpose)) {
    for (const template of TEMPLATES) {
      if (template.formality <= 2) bump(template.id, 2, "Persuasion-oriented purpose");
    }
  }
  if (/(teach|explain|train|educate)/.test(purpose)) {
    for (const template of TEMPLATES) {
      if (template.category === "academic-education") bump(template.id, 3, "Teaching-oriented purpose");
    }
  }

  const target = input.slideTarget ?? 10;
  for (const template of TEMPLATES) {
    if (target >= 14 && template.density === "high") bump(template.id, 1, "Long deck suits a higher-density system");
    if (target <= 6 && template.density === "low") bump(template.id, 1, "Short deck suits a lower-density system");
  }

  const ranked = TEMPLATES.map((template) => ({
    template,
    score: scores.get(template.id) ?? 0,
    reason: (reasons.get(template.id) ?? ["General-purpose system"]).slice(0, 2).join(" · "),
  })).sort((a, b) => b.score - a.score || a.template.name.localeCompare(b.template.name));

  return ranked.slice(0, limit);
}

export function recommendedTemplate(input: TemplateMatchInput): TemplateMatch {
  return matchTemplates(input, 1)[0];
}

export function templateTheme(themeId: string): ThemeTokens {
  return getTheme(themeId);
}

export function filterTemplates(input: {
  query?: string;
  category?: TemplateCategoryId | "all";
  mode?: "light" | "dark" | "all";
  formality?: "all" | "formal" | "balanced" | "expressive";
  audience?: string;
  density?: "all" | "low" | "medium" | "high";
  aspect?: "all" | "16:9";
}): TemplateMeta[] {
  const query = (input.query ?? "").trim().toLowerCase();
  return TEMPLATES.filter((template) => {
    const theme = THEMES.find((candidate) => candidate.id === template.id);
    if (input.category && input.category !== "all" && template.category !== input.category) return false;
    if (input.mode && input.mode !== "all" && theme?.mode !== input.mode) return false;
    if (input.density && input.density !== "all" && template.density !== input.density) return false;
    if (input.formality === "formal" && template.formality < 4) return false;
    if (input.formality === "balanced" && (template.formality < 3 || template.formality > 4)) return false;
    if (input.formality === "expressive" && template.formality > 2) return false;
    if (input.aspect && input.aspect !== "all" && template.aspect !== input.aspect) return false;
    if (input.audience && input.audience !== "all" && !template.audiences.some((value) => value.toLowerCase() === input.audience!.toLowerCase())) {
      return false;
    }
    if (!query) return true;
    const haystack = [template.name, template.description, template.bestFor, ...template.tags, ...template.industries, ...template.audiences]
      .join(" ")
      .toLowerCase();
    return query.split(/\s+/).every((token) => haystack.includes(token));
  });
}

export function allAudiences(): string[] {
  return Array.from(new Set(TEMPLATES.flatMap((template) => template.audiences))).sort();
}

export function templateStats() {
  return {
    total: TEMPLATES.length,
    categories: TEMPLATE_CATEGORIES.length,
    light: TEMPLATES.filter((template) => THEMES.find((theme) => theme.id === template.id)?.mode === "light").length,
    dark: TEMPLATES.filter((template) => THEMES.find((theme) => theme.id === template.id)?.mode === "dark").length,
  };
}
