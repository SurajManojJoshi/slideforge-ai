/**
 * Free tools: one landing page per search intent (/tools/<slug>), each with a working tool on the page.
 *
 * Client-safe data only. The copy describes what the engine really does: deck tools reuse the deck generator with a
 * preset; the infographic, diagram, summarizer and script tools have their own widgets. Claims here must stay true to
 * the code (e.g. scanned PDFs need the OCR add-on; a redesign rebuilds the deck from its text).
 */

export type ToolKind = "deck" | "infographic" | "diagram" | "summarizer" | "script";

export type AudienceStyle = "student" | "teacher" | "business" | "investor" | "technical" | "general";

/** How a deck tool pre-configures the shared creation form. */
export type DeckFormPreset = {
  heading: string;
  topic?: string;
  topicLabel?: string;
  topicPlaceholder?: string;
  /** Topic suggestions shown as one-click chips. */
  ideas?: string[];
  style?: AudienceStyle;
  themeId?: string;
  /** "transform" turns an uploaded document into a new deck. */
  mode?: "generate" | "transform";
  /** Shows the upload as step 1 (instead of under "More options"). */
  upload?: { label: string; hint: string; accept: string; required: boolean };
  /** Label for the style step ("Pick the new design" on the redesign tool). */
  styleLabel?: string;
  submitLabel?: string;
  /** Where to land after creation: the editor, or the editor with the full speech open. */
  after?: "studio" | "script";
};

export type ToolDef = {
  slug: string;
  name: string;
  icon: string;
  /** Who the page is for (the search audience). */
  audience: string;
  /** One line for cards and the tools index. */
  tagline: string;
  h1: string;
  intro: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string[];
  kind: ToolKind;
  deck?: DeckFormPreset;
  steps: [string, string][];
  features: string[];
  faq: { q: string; a: string }[];
  related: string[];
};

const DOCS_HINT = "The original file is never changed, and the new slides stay linked to the page or slide each point came from.";

export const TOOLS: ToolDef[] = [
  {
    slug: "ai-ppt-generator",
    name: "AI PPT Generator",
    icon: "✨",
    audience: "Everyone",
    tagline: "Type a topic, get a finished, editable PowerPoint.",
    h1: "Free AI PPT Generator",
    intro:
      "Describe your topic and who it is for. SlideForge plans the story, writes every slide, picks the right diagram for each idea, designs it in the style you pick, and gives you an editable PowerPoint file.",
    metaTitle: "Free AI PPT Generator: Topic to PowerPoint | SlideForge",
    metaDescription:
      "Create a presentation from a topic in seconds, with real content, fitting diagrams, many design styles and an editable .pptx download. Free, no sign-up.",
    keywords: ["ai ppt generator", "ai presentation maker", "free ppt maker", "topic to ppt", "powerpoint generator"],
    kind: "deck",
    deck: { heading: "Create a presentation" },
    steps: [
      ["Describe the topic", "A few words are enough, e.g. “The water cycle for class 6” or “Q3 results for the board”."],
      ["Choose the audience and style", "Students, teachers, business, investors or technical: each gets its own storyline and voice."],
      ["Edit and download", "Change any text right on the slide, then present in the browser or download PowerPoint."],
    ],
    features: [
      "A real storyline for the audience: beginning, middle and end, not a list of headings",
      "The right diagram for each idea: process, cycle, timeline, funnel, comparison and more",
      "Optional Wikipedia research, credited on a Sources slide",
      "Native, editable PowerPoint: real text, shapes, tables and charts",
      "Facts and figures only from your files or cited sources; nothing is made up",
    ],
    faq: [
      { q: "Is the AI PPT generator free?", a: "Yes. You can create, edit, present and download presentations without an account." },
      { q: "Can I edit the slides after they are generated?", a: "Yes. Click any text on the slide to change it, switch layouts, reorder slides or change the design, then download again." },
      { q: "Does it make up facts or numbers?", a: "No. Numbers and charts only come from documents you upload or from cited research. Without sources, slides use clearly labelled placeholders such as “Add your figure”." },
      { q: "What file do I get?", a: "A standard .pptx file that opens in PowerPoint, Google Slides and Keynote, with editable text and shapes." },
    ],
    related: ["pdf-to-ppt", "ai-pitch-deck-generator", "ai-lesson-presentation-generator", "ai-presentation-script-writer"],
  },
  {
    slug: "pdf-to-ppt",
    name: "PDF to PPT",
    icon: "📄",
    audience: "Document conversion",
    tagline: "Turn a PDF report or paper into presentation slides.",
    h1: "PDF to PPT Converter: Turn a PDF into Slides",
    intro:
      "Upload a PDF and SlideForge turns its content into a structured presentation, rather than copying pages as pictures. It finds the main points, steps and numbers, and builds real slides from them.",
    metaTitle: "PDF to PPT Converter: PDF to Editable Slides | SlideForge",
    metaDescription:
      "Convert a PDF into an editable PowerPoint. Key points, steps and figures become real slides with page references. Free, no sign-up.",
    keywords: ["pdf to ppt", "pdf to powerpoint", "convert pdf to presentation", "pdf to slides", "pdf to pptx"],
    kind: "deck",
    deck: {
      heading: "Convert your PDF",
      mode: "transform",
      upload: { label: "Upload your PDF", hint: "PDF with selectable text, up to 15 MB. You can add up to 6 files.", accept: ".pdf", required: true },
      topicLabel: "Presentation title (optional)",
      topicPlaceholder: "Leave empty to use the file name, or e.g. “Annual report highlights”",
      topic: "",
      style: "business",
      submitLabel: "Convert to PowerPoint",
    },
    steps: [
      ["Upload the PDF", "Reports, papers, handbooks and notes with selectable text work best."],
      ["Pick the audience and design", "The same PDF becomes a board summary, a class lesson or a technical briefing."],
      ["Review and download", "Every point keeps its page reference; edit anything, then download the .pptx."],
    ],
    features: [
      "Content is restructured into slides, not pasted page by page",
      "Page references for every point, plus a Sources slide",
      "Tables of numbers become native PowerPoint charts",
      "Contradictory figures in the PDF are flagged, not hidden",
      DOCS_HINT,
    ],
    faq: [
      { q: "Will my PDF's layout be copied exactly?", a: "No, and that is on purpose: SlideForge rebuilds the content as clean slides in the design you pick, instead of putting page images on slides." },
      { q: "Do scanned PDFs work?", a: "PDFs need selectable text. Scanned, image-only PDFs are rejected with a clear message unless the server has the OCR add-on installed." },
      { q: "Can I convert Word or PowerPoint files too?", a: "Yes. Word, PowerPoint, Excel, CSV, Markdown and text files are accepted as well." },
      { q: "Is my file stored?", a: "The extracted text is kept with your presentation so you can regenerate it, and you can delete the deck at any time. The original file itself is not changed." },
    ],
    related: ["ai-presentation-summarizer", "ai-ppt-redesign", "ai-ppt-generator"],
  },
  {
    slug: "ai-ppt-redesign",
    name: "AI PPT Redesign",
    icon: "🎨",
    audience: "Existing PowerPoint users",
    tagline: "Give an old, cluttered deck a clean new design.",
    h1: "AI PPT Redesign: Make an Old Presentation Look New",
    intro:
      "Upload an existing PowerPoint and pick a new look. SlideForge reads every slide, restructures the content into clear layouts and rebuilds the deck in the new design.",
    metaTitle: "AI PPT Redesign: New Design for Old Decks | SlideForge",
    metaDescription:
      "Redesign an existing PowerPoint: upload a .pptx, pick a style, get a clean, restructured deck. Your original file is never changed.",
    keywords: ["ai ppt redesign", "redesign powerpoint", "make ppt look better", "powerpoint makeover", "improve presentation design"],
    kind: "deck",
    deck: {
      heading: "Redesign your deck",
      mode: "transform",
      upload: { label: "Upload your PowerPoint", hint: ".pptx up to 15 MB. The original file is never changed.", accept: ".pptx", required: true },
      topicLabel: "New title (optional)",
      topicPlaceholder: "Leave empty to keep the file name",
      topic: "",
      styleLabel: "Pick the new design",
      submitLabel: "Redesign my deck",
    },
    steps: [
      ["Upload the .pptx", "Any deck with real text on its slides."],
      ["Choose the new design", "Pick from the style gallery; the preview shows your own title."],
      ["Fine-tune and download", "Switch layouts, edit text, add AI pictures, then download the new file."],
    ],
    features: [
      "Walls of text become layouts that fit the content: steps, cards, comparisons, timelines",
      "One consistent design system across every slide",
      "A clean new design for every slide",
      "Your original file is never modified",
    ],
    faq: [
      { q: "Are my original images and animations kept?", a: "No. The redesign rebuilds the deck from its text, so pictures, animations and the original master are not carried over. You can add new pictures in the editor." },
      { q: "Will the wording change?", a: "Points are reorganised and shortened to fit slides, but SlideForge does not invent new claims or numbers." },
      { q: "Can I use my company template?", a: "Yes. Upload your own template in the template library and choose it under More options." },
    ],
    related: ["pdf-to-ppt", "ai-presentation-script-writer", "ai-presentation-summarizer"],
  },
  {
    slug: "ai-presentation-script-writer",
    name: "AI Presentation Script Writer",
    icon: "🎤",
    audience: "Students and professionals",
    tagline: "Know exactly what to say on every slide.",
    h1: "AI Presentation Script Writer",
    intro:
      "Upload your slides, or paste their text, and get a complete speech: an opening, a talk track for every slide with smooth transitions, a closing, and a time estimate per slide.",
    metaTitle: "AI Presentation Script Writer (Free) | SlideForge",
    metaDescription:
      "Write a presentation script from your slides. Upload a PowerPoint or PDF, or paste slide text, and get a timed speech for every slide. Free.",
    keywords: ["presentation script writer", "presentation speech writer", "what to say in a presentation", "presentation speech generator", "ppt script"],
    kind: "script",
    steps: [
      ["Add your slides", "Upload a .pptx or PDF, or paste each slide's text (separate slides with a blank line)."],
      ["Choose the audience", "Class, teacher-led lesson, business meeting, investor pitch or technical review."],
      ["Rehearse", "Read the timed script, copy it into your notes, or download it as text or Markdown."],
    ],
    features: [
      "A talk track for every slide, written from what is on the slide",
      "Natural transitions that lead into the next slide",
      "Time per slide and in total, at a comfortable 130 words per minute",
      "Five speaking styles: class, lesson, business, investor pitch, technical",
      "Your file is processed in memory and never stored",
    ],
    faq: [
      { q: "Does the script match my slides?", a: "Yes. Every sentence is built from the text on the slide, in the same order, plus connecting language. Nothing new is claimed." },
      { q: "How long will my talk be?", a: "Each slide shows an estimate at 130 words per minute, and the total is shown at the top." },
      { q: "Is my presentation saved?", a: "No. The file is read in memory to write the script and then discarded." },
    ],
    related: ["ai-presentation-summarizer", "ai-ppt-generator", "ai-ppt-redesign"],
  },
  {
    slug: "ai-diagram-generator",
    name: "AI Diagram Generator",
    icon: "🔀",
    audience: "Technical users",
    tagline: "Steps, arrows or Mermaid in; editable diagram out.",
    h1: "AI Diagram Generator: Flowcharts, Mind Maps and Timelines",
    intro:
      "Type the steps, write “A -> B” arrows, or paste Mermaid code. SlideForge lays out a clean diagram and gives you a PowerPoint slide where every box and arrow is a real, editable shape.",
    metaTitle: "AI Diagram Generator: Text to PowerPoint | SlideForge",
    metaDescription:
      "Turn text into a flowchart, process, mind map or timeline. Paste steps, arrows or Mermaid code and download a PowerPoint slide with editable shapes. Free.",
    keywords: ["ai diagram generator", "text to diagram", "flowchart maker", "mermaid to powerpoint", "mind map generator"],
    kind: "diagram",
    steps: [
      ["Describe the diagram", "One step per line, “A -> B -> C” arrows, an indented mind map, or Mermaid code."],
      ["Pick the type and look", "Process, flowchart, mind map or timeline, in any of the deck styles."],
      ["Download", "Get a PowerPoint slide with real shapes and connectors, or copy the Mermaid code."],
    ],
    features: [
      "Real PowerPoint shapes and arrows you can move and restyle, not a flat picture",
      "Understands Mermaid flowcharts, sequence diagrams, timelines and mind maps",
      "Automatic layout with no overlapping boxes",
      "Copy the result as Mermaid code to keep it in your docs",
    ],
    faq: [
      { q: "Which Mermaid diagrams are supported?", a: "Flowcharts (graph/flowchart TD or LR), sequence diagrams, timelines and mind maps. Styling directives such as classDef are ignored." },
      { q: "Is there a size limit?", a: "Up to 14 boxes per diagram keeps it readable on a slide. Split larger flows into several diagrams." },
      { q: "Can I edit the diagram in PowerPoint?", a: "Yes. Each box is a native shape with its own text, and each arrow is a connector." },
    ],
    related: ["ai-infographic-generator", "ai-ppt-generator", "ai-presentation-script-writer"],
  },
  {
    slug: "ai-infographic-generator",
    name: "AI Infographic Generator",
    icon: "📊",
    audience: "Business and education",
    tagline: "Numbers, steps or points become a clean infographic.",
    h1: "AI Infographic Generator",
    intro:
      "Paste a few numbers, steps, two columns to compare, or key points. SlideForge picks the right infographic, draws it in the colours you choose, and lets you download it as SVG or PNG.",
    metaTitle: "Free AI Infographic Generator (SVG, PNG) | SlideForge",
    metaDescription:
      "Make an infographic from text: statistics tiles, step flows, comparisons and key-point grids. Pick colours, download SVG or PNG. Free, no sign-up.",
    keywords: ["ai infographic generator", "infographic maker", "text to infographic", "free infographic", "statistics infographic"],
    kind: "infographic",
    steps: [
      ["Paste your content", "One item per line: “42% fewer incidents”, “Plan → Build → Ship”, or two headed columns."],
      ["Choose the type and colours", "Auto-detect, or pick statistics, steps, comparison or key points."],
      ["Download", "Crisp SVG for documents and slides, or PNG for chats and social posts."],
    ],
    features: [
      "Four infographic types picked automatically from your content",
      "Every number and word comes from what you typed; nothing is invented",
      "Many colour themes that match the presentation styles",
      "Runs in your browser: your text is not uploaded",
    ],
    faq: [
      { q: "Will it invent statistics?", a: "No. The infographic only shows the numbers and words you entered." },
      { q: "What formats can I download?", a: "SVG (sharp at any size, editable in Illustrator, Figma or PowerPoint) and PNG." },
      { q: "Is my text sent anywhere?", a: "No. The infographic is drawn in your browser." },
    ],
    related: ["ai-diagram-generator", "ai-ppt-generator", "ai-presentation-summarizer"],
  },
  {
    slug: "ai-presentation-summarizer",
    name: "AI Presentation Summarizer",
    icon: "📝",
    audience: "Students and researchers",
    tagline: "The key points of a deck, paper or report in a minute.",
    h1: "AI Presentation Summarizer",
    intro:
      "Upload a PowerPoint, PDF or Word file, or paste text, and get the essentials: a one-line overview, the key points with slide or page references, a summary per slide, and the steps, examples and challenges it mentions.",
    metaTitle: "AI Presentation Summarizer: PPT & PDF | SlideForge",
    metaDescription:
      "Summarize a PowerPoint, PDF or Word document in seconds: key points with slide and page references, per-slide summaries, steps, examples and challenges. Free.",
    keywords: ["presentation summarizer", "summarize ppt", "summarize pdf", "ppt summary generator", "lecture slides summary"],
    kind: "summarizer",
    steps: [
      ["Add the document", "A .pptx, PDF or Word file (up to 15 MB), or paste the text."],
      ["Get the summary", "Overview, ranked key points, and a short summary per slide or page."],
      ["Use it", "Copy it, download it as Markdown or text, or turn the document into a new deck."],
    ],
    features: [
      "Extractive: picks and shortens the document's own sentences, never adds claims",
      "Every key point shows the slide or page it came from",
      "Per-slide summary for lecture decks",
      "Steps, examples, challenges and dates pulled out separately",
      "Your file is processed in memory and never stored",
    ],
    faq: [
      { q: "Does the summary add anything that is not in my document?", a: "No. It selects the most important sentences and shortens them at natural clause boundaries. Every point keeps its slide or page reference so you can check it." },
      { q: "Which files work?", a: "PowerPoint (.pptx), PDF with selectable text, Word (.docx), Markdown and plain text." },
      { q: "Is my file saved?", a: "No. It is read in memory to write the summary and then discarded." },
    ],
    related: ["ai-presentation-script-writer", "pdf-to-ppt", "ai-ppt-redesign"],
  },
  {
    slug: "ai-pitch-deck-generator",
    name: "AI Pitch Deck Generator",
    icon: "🚀",
    audience: "Entrepreneurs",
    tagline: "An investor-ready storyline for your startup.",
    h1: "AI Pitch Deck Generator for Startups",
    intro:
      "Describe your startup and SlideForge builds an investor storyline: problem, solution, why now, market, business model, traction, competition, go-to-market, team and the ask. It never invents your numbers.",
    metaTitle: "Free AI Pitch Deck Generator for Startups | SlideForge",
    metaDescription:
      "Generate a startup pitch deck: problem, solution, market, business model, traction, team and the ask. Editable PowerPoint, no invented numbers.",
    keywords: ["ai pitch deck generator", "startup pitch deck", "investor presentation", "pitch deck maker", "fundraising deck"],
    kind: "deck",
    deck: {
      heading: "Build your pitch deck",
      topic: "Pitch for an AI tutoring startup that helps students practise maths",
      topicLabel: "What does your startup do?",
      topicPlaceholder: "e.g. A marketplace that connects local farmers with restaurants",
      ideas: ["Pitch for a recycling app that pays users for plastic", "Seed round for a B2B invoice automation startup", "Pitch for an affordable home-health monitoring device"],
      style: "investor",
      themeId: "startup-pitch",
      submitLabel: "Generate pitch deck",
    },
    steps: [
      ["Describe the startup", "What you do and for whom. Upload a business plan or financials for real figures."],
      ["Get the investor storyline", "The classic sequence investors expect, with a clear ask at the end."],
      ["Add your numbers", "Placeholders show exactly where your traction, market size and financials go."],
    ],
    features: [
      "The sequence investors expect: problem → solution → why now → market → model → traction → competition → go-to-market → team → ask",
      "No invented metrics: labelled placeholders until you add real figures",
      "Upload a business plan or spreadsheet and its numbers become charts",
      "A full pitch script with timing, written from your slides",
    ],
    faq: [
      { q: "Will it make up market size or revenue?", a: "No. Without your documents, financial and traction slides use clear “Add your figure” placeholders. Upload a plan or spreadsheet to fill them with your real numbers." },
      { q: "How many slides is the pitch deck?", a: "Typically 10 to 12, following the standard investor sequence. You can change the length under More options." },
      { q: "Can I present it online?", a: "Yes. Use presenter mode in the browser, or download the PowerPoint file." },
    ],
    related: ["ai-ppt-generator", "ai-presentation-script-writer", "ai-infographic-generator"],
  },
  {
    slug: "ai-lesson-presentation-generator",
    name: "AI Lesson Presentation Generator",
    icon: "🍎",
    audience: "Teachers",
    tagline: "A ready-to-teach lesson deck: the subject itself, then a quiz.",
    h1: "AI Lesson Presentation Generator for Teachers",
    intro:
      "Enter the lesson topic and class. SlideForge builds a teaching deck that goes straight into the subject: what it is, its key ideas, how it works, real examples, a recap and a check for understanding, with teaching notes.",
    metaTitle: "AI Lesson Presentation Generator for Teachers | SlideForge",
    metaDescription:
      "Create a lesson presentation: clear explanations, key ideas, real examples, a recap and a quiz, with teaching notes. Editable PowerPoint.",
    keywords: ["ai lesson plan presentation", "lesson ppt generator", "teacher presentation maker", "classroom slides", "lesson slides generator"],
    kind: "deck",
    deck: {
      heading: "Create a lesson",
      topic: "Photosynthesis for class 8 students",
      topicLabel: "What is the lesson about, and for which class?",
      topicPlaceholder: "e.g. Fractions for year 4, or The French Revolution for grade 10",
      ideas: ["The water cycle for class 6", "Newton's laws of motion for grade 9", "Introduction to fractions for year 4"],
      style: "teacher",
      // No fixed style: every lesson from this page looked the same; the form picks one suited to the class instead.
      submitLabel: "Create lesson deck",
    },
    steps: [
      ["Enter the topic and class", "The class level sets the vocabulary and depth."],
      ["Get a complete lesson", "Explanation, key ideas, examples, a recap and a quiz: content on every slide."],
      ["Teach", "Present in the browser or download PowerPoint; teaching notes are on every slide."],
    ],
    features: [
      "Straight into the subject: no filler slides about the class itself",
      "Step-by-step explanations with real examples",
      "A recap of what was taught and a check-for-understanding quiz",
      "Teaching notes with what to say and how to run each part",
      "Optional Wikipedia research, credited on a Sources slide",
    ],
    faq: [
      { q: "Which subjects and grades does it support?", a: "Any subject. Mention the class or grade in the topic (for example “for class 8”) so the vocabulary and depth match your students." },
      { q: "Does it include an assessment?", a: "Yes. Every lesson deck ends with a recap and a short quiz to check understanding." },
      { q: "Can I use my own notes or textbook chapter?", a: "Yes. Upload them under More options, and the lesson is built from your material." },
    ],
    related: ["ai-ppt-generator", "ai-presentation-summarizer", "ai-infographic-generator"],
  },
];

export const TOOL_MAP: Record<string, ToolDef> = Object.fromEntries(TOOLS.map((tool) => [tool.slug, tool]));

export function getTool(slug: string): ToolDef | null {
  return TOOL_MAP[slug] ?? null;
}
