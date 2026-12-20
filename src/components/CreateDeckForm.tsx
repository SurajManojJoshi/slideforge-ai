"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { THEMES, getTheme } from "@/lib/themes";
import { apiFetch } from "@/lib/client-api";
import { LAYOUT_MAP } from "@/lib/layouts";
import type { LayoutId } from "@/lib/types";
import { TEMPLATE_CATEGORIES, TEMPLATE_MAP, matchTemplates, templateStats } from "@/lib/templates";
import { hashString } from "@/lib/text";
import { PREVIEW_COVER } from "@/lib/preview-slides";
import { SlideCanvas } from "@/components/SlideCanvas";
import { InfoBox } from "@/components/ui/kit";
import { parseBrief, understandTopic } from "@/lib/generate/understand";
import { TOOLS, type DeckFormPreset } from "@/lib/tools/catalog";
import { Icon, TOOL_ICONS, type IconName } from "@/components/icons";
import { setPendingBuild, type BuildJob } from "@/lib/pending-build";

type OutlineItem = { key: string; layout: LayoutId; title: string; purpose: string };
type Mode = "generate" | "transform" | "research";
type Style = "student" | "teacher" | "business" | "investor" | "technical" | "general";

const MODES: { id: Mode; label: string; note: string }[] = [
  { id: "generate", label: "A topic", note: "Just a topic is enough: SlideForge plans the story and writes the slides." },
  { id: "transform", label: "My document", note: "Upload a document or deck to turn into new slides (the original file is never changed)." },
  { id: "research", label: "My research files", note: "Upload your sources; every point stays linked to the file it came from, and a Sources slide credits each one." },
];

/** "Who is it for?" — each card picks the storyline, voice and sensible defaults for the other fields. */
const AUDIENCES: { style: Style; icon: IconName; label: string; hint: string; audience: string; tone: string; purpose: string }[] = [
  { style: "student", icon: "student", label: "Students", hint: "Explain step by step, with a quiz", audience: "Students", tone: "educational", purpose: "Teach the topic clearly" },
  { style: "teacher", icon: "teacher", label: "Teachers", hint: "Ready to teach: ideas, examples, a quiz", audience: "Teachers", tone: "educational", purpose: "Plan and teach a lesson" },
  { style: "business", icon: "business", label: "Business", hint: "Context, plan and a clear decision", audience: "Executive leadership team", tone: "executive", purpose: "Agree on a decision" },
  { style: "investor", icon: "investor", label: "Investors", hint: "Problem, solution, market, the ask", audience: "Investors", tone: "persuasive", purpose: "Raise investment" },
  { style: "technical", icon: "technical", label: "Technical", hint: "Architecture, how it works, trade-offs", audience: "Engineering team", tone: "technical", purpose: "Agree the design" },
  { style: "general", icon: "general", label: "General", hint: "Clear overview for anyone", audience: "General audience", tone: "professional", purpose: "Inform and engage" },
];

/** Files that can be dropped on (or added to) the topic box: reference documents, and pictures for the slides. */
const DOC_EXT = /\.(pdf|docx|pptx|xlsx|xls|csv|md|markdown|txt)$/i;
const PICTURE_TYPES = /^image\/(png|jpeg|webp|gif)$/;
const MAX_PICTURE_BYTES = 4 * 1024 * 1024;
const MAX_PICTURES = 8;

const SLIDE_CHOICES = ["auto", 5, 8, 10, 12, 15, 20] as const;
type PictureMode = "auto" | "none" | "web" | "ai" | "mine";
const PICTURE_CHOICES: { id: PictureMode; label: string; icon: IconName; note: string }[] = [
  { id: "auto", label: "Best for the topic", icon: "check", note: "The 2–3 pictures that help most: real photos that match the subject (with credits), the cover first; AI pictures only if no photo fits. Diagrams and charts are drawn where the content needs them." },
  { id: "web", label: "Web photos", icon: "globe", note: "Free-licence photos from the web (Openverse) on the 3 slides that suit a picture best, with the credit kept. Only a few search words are sent." },
  { id: "ai", label: "AI pictures", icon: "sparkle", note: "The free image generator draws 3 pictures in one matching style. Adds up to a minute; only a short picture description is sent." },
  { id: "mine", label: "My pictures", icon: "image", note: "Your own pictures go on the slides that need one, in the order you added them." },
  { id: "none", label: "No pictures", icon: "ban", note: "Clean slides: text, charts and diagrams only." },
];

const DEFAULT_TOPIC = "Enterprise server infrastructure strategy for the next 18 months";
/** "Edit presentation" on the home page: the uploaded deck or document is rebuilt as editable slides. */
const EDIT_UPLOAD = {
  label: "Upload the presentation you want to edit",
  hint: "PowerPoint, PDF or Word, up to 15 MB. It comes back as slides you can change. Your original file is not touched.",
  accept: ".pptx,.pdf,.docx",
  required: true,
};

export function CreateDeckForm({ preset }: { preset?: DeckFormPreset } = {}) {
  const router = useRouter();
  // A tool page preset picks the starting audience, style and mode; without one the form behaves exactly as before.
  // Without a preset the form starts on "General": nothing about a board or an investment is assumed for a topic.
  const presetAudience = AUDIENCES.find((entry) => entry.style === (preset?.style ?? "general")) ?? AUDIENCES[5];
  const uploadRef = useRef<HTMLInputElement>(null);
  const plusFileRef = useRef<HTMLInputElement>(null);
  const pictureRef = useRef<HTMLInputElement>(null);
  const plusRef = useRef<HTMLDivElement>(null);
  const [plusOpen, setPlusOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Essentials
  const [topic, setTopic] = useState(preset?.topic ?? DEFAULT_TOPIC);
  const [style, setStyle] = useState<Style>(presetAudience.style);
  // null until a style is picked: the deck then gets a style suited to its brief (see `themeId` below).
  const [pickedTheme, setThemeId] = useState<string | null>(preset?.themeId ?? null);
  const [allStylesOpen, setAllStylesOpen] = useState(false);

  // More options
  const [moreOpen, setMoreOpen] = useState(false);
  const [mode, setMode] = useState<Mode>(preset?.mode ?? "generate");
  const [audience, setAudience] = useState(presetAudience.audience);
  const [purpose, setPurpose] = useState(presetAudience.purpose);
  const [tone, setTone] = useState(presetAudience.tone);
  const [autoSlides, setAutoSlides] = useState(true);
  const [slideTarget, setSlideTarget] = useState(10);
  const [research, setResearch] = useState(true);
  const [includeExamples, setIncludeExamples] = useState(true);
  // Off by default: every slide already credits its source in its footnote, and a closing list of links is not content.
  const [includeReferences, setIncludeReferences] = useState(false);
  const [pictureMode, setPictureMode] = useState<PictureMode>("auto");
  const [pictures, setPictures] = useState<File[]>([]);
  const [autoDepth, setAutoDepth] = useState(true);
  const [depth, setDepth] = useState<"basic" | "intermediate" | "expert">("intermediate");
  const [language, setLanguage] = useState("English");
  const [format, setFormat] = useState("16:9 presentation");
  const [reviewOutline, setReviewOutline] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  // Custom templates (workspace-wide). The workspace default, if any, is preselected; "" means a built-in style.
  const [customTemplates, setCustomTemplates] = useState<{ id: string; name: string; isDefault: boolean }[]>([]);
  const [customId, setCustomId] = useState("");

  // Run state. Making the deck happens in the studio (/studio/new); "busy" here only covers planning a slide list
  // for review, and the moment between pressing the button and the studio opening.
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [planned, setPlanned] = useState<{ projectId: string; outline: OutlineItem[]; notes: string[] } | null>(null);

  // Home page only: "Create presentation" (from a topic) or "Edit presentation" (upload an existing deck or document).
  const [task, setTask] = useState<"create" | "edit">("create");
  const savedTopic = useRef("");
  const upload = preset?.upload ?? (task === "edit" ? EDIT_UPLOAD : undefined);

  useEffect(() => {
    if (!plusOpen) return;
    const onDown = (event: PointerEvent) => {
      if (plusRef.current && !plusRef.current.contains(event.target as Node)) setPlusOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPlusOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [plusOpen]);

  const stats = templateStats();
  const activeMode = MODES.find((item) => item.id === mode) ?? MODES[0];

  // Six suggested styles; the chosen one always stays visible even if it came from the full list.
  const suggested = matchTemplates({ topic, audience, purpose, tone, slideTarget }, 6).map((match) => ({ id: match.template.id, name: match.template.name, reason: match.reason }));
  // Not one style for every deck: until one is picked, the deck takes one of the three best matches for its brief,
  // chosen by its topic, so two class decks on different subjects do not look the same (review 2026-12-13).
  const themeId = pickedTheme ?? suggested[parseInt(hashString(topic.trim().toLowerCase()), 36) % Math.max(1, Math.min(3, suggested.length))]?.id ?? "executive-business";
  const shownStyles = suggested.some((entry) => entry.id === themeId)
    ? suggested
    : [{ id: themeId, name: THEMES.find((theme) => theme.id === themeId)?.name ?? themeId, reason: "Your choice" }, ...suggested.slice(0, 5)];

  const settingsPayload = () => ({
    audienceStyle: style,
    // Rebuilding an uploaded file uses that file only: web research on its title would mix in outside material.
    research: mode === "transform" ? false : research,
    // …and keeps the file's own slides and headings, in order.
    rebuild: mode === "transform",
    autoSlideCount: autoSlides,
    purpose,
    audienceType: audience,
    depth,
    tone,
    language,
    format,
    includeExamples,
    includeReferences,
    aspect: "16:9" as const,
    auto: autoDepth,
  });

  useEffect(() => {
    let alive = true;
    apiFetch<{ templates: { id: string; name: string; isDefault: boolean; spec: unknown }[]; defaultId: string | null }>("/api/templates")
      .then((data) => {
        if (!alive) return;
        const usable = data.templates.filter((entry) => entry.spec).map((entry) => ({ id: entry.id, name: entry.name, isDefault: entry.isDefault }));
        setCustomTemplates(usable);
        if (data.defaultId && usable.some((entry) => entry.id === data.defaultId)) setCustomId(data.defaultId);
      })
      .catch(() => undefined); // templates are optional; the form works without them
    return () => {
      alive = false;
    };
  }, []);

  const switchTask = (next: "create" | "edit") => {
    if (next === task || busy) return;
    setTask(next);
    setError(null);
    setFiles([]);
    setPlusOpen(false);
    if (next === "edit") {
      savedTopic.current = topic;
      setTopic("");
      setMode("transform");
    } else {
      setTopic(savedTopic.current || DEFAULT_TOPIC);
      setMode("generate");
    }
  };

  const chooseAudience = (entry: (typeof AUDIENCES)[number]) => {
    setStyle(entry.style);
    setAudience(entry.audience);
    setTone(entry.tone);
    setPurpose(entry.purpose);
  };

  /** Files added with "+" or dropped on the topic box: documents become reference material, pictures go on slides. */
  const addFiles = (list: File[]) => {
    if (!list.length) return;
    const pics = list.filter((file) => PICTURE_TYPES.test(file.type));
    const docs = list.filter((file) => !pics.includes(file) && DOC_EXT.test(file.name));
    const tooBig = pics.filter((file) => file.size > MAX_PICTURE_BYTES);
    const usablePics = pics.filter((file) => file.size <= MAX_PICTURE_BYTES);
    if (docs.length) setFiles((current) => [...current, ...docs].slice(0, 6));
    if (usablePics.length) {
      setPictures((current) => [...current, ...usablePics].slice(0, MAX_PICTURES));
      setPictureMode("mine");
    }
    const skipped = list.length - docs.length - pics.length;
    const notes = [
      skipped ? `${skipped} file(s) skipped: use PDF, Word, PowerPoint, Excel, CSV, Markdown or text, or PNG, JPG, WebP or GIF pictures.` : "",
      tooBig.length ? `${tooBig.map((file) => file.name).join(", ")}: pictures can be up to 4 MB.` : "",
    ].filter(Boolean);
    setError(notes.length ? notes.join(" ") : null);
  };

  /** What the studio shows under "Your request" while it makes the deck. */
  const buildSummary = (titleFromFiles: boolean): BuildJob["summary"] => ({
    topic: titleFromFiles ? "" : topic.trim(),
    audienceLabel: audience || (AUDIENCES.find((entry) => entry.style === style)?.label ?? "General audience"),
    styleName: customId ? customTemplates.find((entry) => entry.id === customId)?.name ?? "Your template" : THEMES.find((theme) => theme.id === themeId)?.name ?? themeId,
    length: mode === "transform" ? "As in your file" : autoSlides ? "Best length for the topic" : `${slideTarget} slides`,
    research: mode !== "transform" && research,
    files: files.map((file) => file.name),
    rebuild: mode === "transform",
    pictures: pictureMode,
  });
  const after = preset?.after === "script" ? ("script" as const) : ("editor" as const);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setWarnings([]);
    // Checks that need no server run here, so a mistake is fixed in the form before the studio opens.
    if (mode !== "generate" && files.length === 0) {
      setError(upload ? `${upload.label} first.` : mode === "transform" ? "Add the document you want to turn into slides: press + in the topic box, or drop it there." : "Add at least one research file: press + in the topic box, or drop it there.");
      return;
    }
    if (pictureMode === "mine" && pictures.length === 0) {
      setError("Add your pictures (press + in the topic box, or drop them there), or choose another picture option.");
      return;
    }
    let effectiveTopic = topic.trim();
    // No title typed for an upload: the deck takes the title found inside the file (read after the upload).
    const titleFromFiles = mode !== "generate" && effectiveTopic.length < 12;
    if (!titleFromFiles && effectiveTopic.length < 3) {
      setError("Tell us what the presentation is about (at least a few words).");
      return;
    }

    if (!reviewOutline) {
      // The whole build (upload, read, research, write, design, check) runs in the studio, on screen.
      setPendingBuild({
        kind: "create",
        summary: buildSummary(titleFromFiles),
        request: { topic: effectiveTopic, audience, purpose, tone, slideTarget, themeId, settings: settingsPayload() },
        files,
        pictures: pictureMode === "mine" ? pictures : [],
        titleFromFiles,
        customId,
        after,
      });
      setBusy(true);
      router.push("/studio/new");
      return;
    }

    // "Let me review the slide list first": plan here, review in the form, then the studio writes the approved list.
    setBusy(true);
    try {
      let documentIds: string[] = [];
      let fileTitle = "";
      if (files.length) {
        const form = new FormData();
        files.forEach((file) => form.append("files", file));
        const upload = await apiFetch<{ documents: { id: string; suggestedTitle?: string }[]; errors: { filename: string; message: string }[] }>("/api/documents", { method: "POST", body: form });
        documentIds = upload.documents.map((document) => document.id);
        fileTitle = upload.documents.find((document) => document.suggestedTitle)?.suggestedTitle ?? "";
        if (upload.errors.length) setWarnings(upload.errors.map((entry) => `${entry.filename}: ${entry.message}`));
        if (!documentIds.length) throw new Error(upload.errors[0]?.message ?? "None of the files could be read.");
      }
      if (titleFromFiles) {
        const names = files.map((file) => file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ")).join(", ");
        effectiveTopic = mode === "transform" ? fileTitle || names : `Evidence review of ${fileTitle || names}`;
        setTopic(effectiveTopic);
      }
      const body = JSON.stringify({ topic: effectiveTopic, audience, purpose, tone, slideTarget, themeId, documentIds, settings: settingsPayload() });
      const plan = await apiFetch<{ projectId: string; outline: OutlineItem[]; brief: { warnings: string[]; sources: { filename: string; chunks: number }[] } }>("/api/projects/plan", { method: "POST", body });
      setPlanned({
        projectId: plan.projectId,
        outline: plan.outline,
        notes: [`Sources: ${plan.brief.sources.length ? plan.brief.sources.map((source) => source.filename).join(", ") : "none attached"}`, ...plan.brief.warnings],
      });
      setBusy(false);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not plan the presentation");
      setBusy(false);
    }
  };

  /** The reviewed slide list goes to the studio, which writes, designs and checks it on screen. */
  const approveAndGenerate = () => {
    if (!planned || busy) return;
    setPendingBuild({
      kind: "outline",
      summary: buildSummary(false),
      request: { topic: topic.trim(), audience, purpose, tone, slideTarget, themeId, settings: settingsPayload() },
      files: [],
      pictures: pictureMode === "mine" ? pictures : [],
      titleFromFiles: false,
      customId,
      after,
      projectId: planned.projectId,
      outline: planned.outline,
    });
    setBusy(true);
    router.push("/studio/new");
  };

  const moveOutline = (index: number, direction: -1 | 1) => {
    if (!planned) return;
    const target = index + direction;
    if (target < 0 || target >= planned.outline.length) return;
    const next = [...planned.outline];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setPlanned({ ...planned, outline: next });
  };

  const updateOutline = (index: number, patch: Partial<OutlineItem>) => {
    if (!planned) return;
    setPlanned({ ...planned, outline: planned.outline.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)) });
  };

  // What was typed, read the way the server reads it: only the subject becomes the headline; the audience, length,
  // tone and focus typed around it are shown as details (the signature of this form).
  const brief = !upload && task === "create" && topic.trim().length > 2 ? parseBrief(topic) : null;
  const headline = topic.trim() ? understandTopic({ topic }).title : "";
  const readout = brief
    ? ([
        brief.audience ? ["For", brief.audience] : null,
        brief.slides ? ["Length", `${brief.slides} slides`] : null,
        brief.tone ? ["Tone", brief.tone[0].toUpperCase() + brief.tone.slice(1)] : null,
        brief.purpose ? ["Focus", brief.purpose] : null,
      ].filter(Boolean) as [string, string][])
    : [];
  const previewTitle = (headline || "Your presentation title").slice(0, 60);

  return (
    <section className="sf-card cf relative min-w-0 overflow-hidden p-5 sm:p-7" id="create">
      <div className="relative">
        {preset ? (
          <h2 className="sf-subheading">{preset.heading ?? "Create a presentation"}</h2>
        ) : (
          <>
            <h2 className="sr-only">{task === "edit" ? "Edit a presentation" : "Create a presentation"}</h2>
            {/* Two red buttons of the same size (equal grid columns; stacked full width on phones): the chosen one is
                solid, the other outlined. */}
            <div role="tablist" aria-label="What do you want to do?" className="grid w-full grid-cols-1 gap-2 min-[520px]:inline-grid min-[520px]:w-auto min-[520px]:grid-cols-2">
              {([
                ["create", "plus", "Create presentation"],
                ["edit", "pencil", "Edit presentation"],
              ] as const).map(([id, icon, label]) => (
                <button key={id} type="button" role="tab" aria-selected={task === id} onClick={() => switchTask(id)} disabled={busy} className="cf-task">
                  <Icon name={icon} size={16} strokeWidth={2.4} />
                  {label}
                </button>
              ))}
            </div>
          </>
        )}

        <form onSubmit={submit} className="mt-6 space-y-7">
          {/* Upload first, when the tool is about converting a file */}
          {upload && (
            <div>
              <p className="cf-q">{upload.label}</p>
              <button
                type="button"
                onClick={() => uploadRef.current?.click()}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const dropped = Array.from(event.dataTransfer.files ?? []);
                  if (dropped.length) setFiles(dropped.slice(0, 6));
                }}
                data-filled={files.length > 0}
                className="cf-upload mt-2 flex w-full flex-col items-center justify-center gap-1.5 rounded-[18px] px-4 py-7 text-center"
              >
                <span className={`grid h-11 w-11 place-items-center rounded-full ${files.length ? "text-[var(--sf-good)]" : "text-[var(--sf-charcoal)]"}`} style={{ background: files.length ? "var(--sf-good-tint)" : "var(--sf-fill)" }}>
                  <Icon name={files.length ? "check" : "upload"} size={22} />
                </span>
                <span className="text-[13.5px] font-extrabold text-charcoal">{files.length ? files.map((file) => file.name).join(", ") : "Choose a file or drop it here"}</span>
                <span className="cf-hint">{upload.hint}</span>
              </button>
              <input ref={uploadRef} type="file" multiple className="hidden" accept={upload.accept} aria-label={upload.label} onChange={(event) => setFiles(Array.from(event.target.files ?? []).slice(0, 6))} />
              {files.length > 0 && (
                <button type="button" onClick={() => setFiles([])} className="cf-link mt-1.5">
                  Remove file
                </button>
              )}
            </div>
          )}

          {/* Topic */}
          <div>
            <label htmlFor="sf-topic" className="cf-q">
              {preset?.topicLabel ?? (task === "edit" ? "New title (optional)" : "What is your presentation about?")}
            </label>
            <div
              className="relative mt-2"
              ref={plusRef}
              // Files can be dropped straight onto the box: documents become reference material, pictures go on slides.
              onDragOver={(event) => {
                if (upload || !event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
                if (!dragging) setDragging(true);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
              }}
              onDrop={(event) => {
                if (upload) return;
                event.preventDefault();
                setDragging(false);
                addFiles(Array.from(event.dataTransfer.files ?? []));
              }}
            >
              <textarea
                id="sf-topic"
                className="sf-input sf-textarea"
                // Room under the text for the "+" button (inline: the .sf-input padding would override a utility class).
                style={!upload ? { paddingBottom: 54, minHeight: 124, fontSize: 15 } : { fontSize: 15 }}
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
                placeholder={preset?.topicPlaceholder ?? (task === "edit" ? "Leave empty to keep the title from your file" : "e.g. The water cycle, our Q3 results, or a pitch for a recycling app")}
                required={mode === "generate"}
              />
              {dragging && (
                <div className="cf-drop pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-[18px] text-center" aria-hidden>
                  <span className="text-[13.5px] font-extrabold text-charcoal">
                    Drop your files here
                    <span className="cf-hint block">Documents are used as reference, pictures go on the slides</span>
                  </span>
                </div>
              )}
              {!upload && (
                <>
                  {/* "+" adds files (reference documents or pictures), or opens one of the free tools. */}
                  <button
                    type="button"
                    onClick={() => setPlusOpen((open) => !open)}
                    aria-expanded={plusOpen}
                    aria-controls="sf-plus-menu"
                    aria-label="Add files or pictures"
                    title="Add files or pictures, or drop them in this box"
                    className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-2 rounded-full"
                  >
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-[var(--sf-charcoal)] text-[var(--sf-on-ink)]">
                      <Icon name={plusOpen ? "close" : "plus"} size={17} strokeWidth={2.4} />
                    </span>
                    {!files.length && !pictures.length && <span className="cf-hint whitespace-nowrap">Add files or pictures</span>}
                  </button>
                  {/* Always in the HTML (hidden until opened) so the tool links stay crawlable. */}
                  <div id="sf-plus-menu" hidden={!plusOpen} className="cf-menu absolute left-0 top-full z-30 mt-2 w-full max-w-[420px] rounded-[18px] p-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPlusOpen(false);
                        plusFileRef.current?.click();
                      }}
                      className="cf-menu-item"
                    >
                      <span className="cf-menu-icon">
                        <Icon name="attach" size={18} />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-extrabold text-charcoal">Add files</span>
                        <span className="cf-hint block">PDF, Word, PowerPoint, Excel, CSV or text: the slides are written from them</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPlusOpen(false);
                        pictureRef.current?.click();
                      }}
                      className="cf-menu-item"
                    >
                      <span className="cf-menu-icon">
                        <Icon name="image" size={18} />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-extrabold text-charcoal">Add your pictures</span>
                        <span className="cf-hint block">PNG, JPG, WebP or GIF, up to 8: they go on the slides that need a picture</span>
                      </span>
                    </button>
                    <p className="cf-hint px-2 pb-1 pt-3">Or start with a free tool</p>
                    <ul className="grid gap-0.5 sm:grid-cols-2">
                      {TOOLS.filter((tool) => TOOL_ICONS[tool.slug]).map((tool) => (
                        <li key={tool.slug}>
                          <Link href={`/tools/${tool.slug}`} className="cf-menu-item gap-2.5">
                            <span className="cf-menu-icon h-8 w-8">
                              <Icon name={TOOL_ICONS[tool.slug]} size={16} />
                            </span>
                            <span className="min-w-0 text-[12.5px] font-extrabold leading-tight text-charcoal">{tool.name.replace(/^AI /, "")}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <input
                    ref={plusFileRef}
                    type="file"
                    multiple
                    className="hidden"
                    aria-label="Add files"
                    accept=".pdf,.docx,.pptx,.xlsx,.xls,.csv,.md,.markdown,.txt"
                    onChange={(event) => {
                      addFiles(Array.from(event.target.files ?? []));
                      event.target.value = "";
                    }}
                  />
                  <input
                    ref={pictureRef}
                    type="file"
                    multiple
                    className="hidden"
                    aria-label="Add your pictures"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={(event) => {
                      addFiles(Array.from(event.target.files ?? []));
                      event.target.value = "";
                    }}
                  />
                </>
              )}
            </div>
            {/* How the request was read: the headline, and the details that stay details. */}
            {brief && readout.length > 0 && (
              <dl className="cf-read" aria-live="polite">
                <div>
                  <dt>Headline</dt>
                  <dd>{headline}</dd>
                </div>
                {readout.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {!upload && files.length + pictures.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {files.map((file, index) => (
                  <span key={`doc-${file.name}-${index}`} className="cf-file" title="Reference document">
                    <Icon name="attach" size={13} />
                    <span className="truncate">{file.name}</span>
                    <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}>
                      <Icon name="close" size={11} strokeWidth={2.6} />
                    </button>
                  </span>
                ))}
                {pictures.map((file, index) => (
                  <span key={`pic-${file.name}-${index}`} className="cf-file" title="Picture for the slides">
                    <Icon name="image" size={13} />
                    <span className="truncate">{file.name}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => {
                        const left = pictures.filter((_, i) => i !== index);
                        setPictures(left);
                        if (!left.length && pictureMode === "mine") setPictureMode("auto");
                      }}
                    >
                      <Icon name="close" size={11} strokeWidth={2.6} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {!upload && preset?.ideas && (
              <div className="cf-chips mt-2.5">
                {preset.ideas.map((idea) => (
                  <button key={idea} type="button" onClick={() => setTopic(idea)} className="cf-chip" style={{ minHeight: 32, fontSize: 12.5 }}>
                    {idea}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Audience */}
          <fieldset>
            <legend className="cf-q">Who is it for?</legend>
            <div className="cf-chips mt-2.5">
              {AUDIENCES.map((entry) => (
                <button key={entry.style} type="button" onClick={() => chooseAudience(entry)} aria-pressed={style === entry.style} title={entry.hint} className="cf-chip">
                  <Icon name={entry.icon} size={16} />
                  {entry.label}
                </button>
              ))}
            </div>
          </fieldset>

          {/* Look & style */}
          <fieldset>
            <div className="flex items-baseline justify-between gap-3">
              <legend className="cf-q">{preset?.styleLabel ?? <>Pick a look &amp; style</>}</legend>
              <button type="button" onClick={() => setAllStylesOpen((value) => !value)} className="cf-link">
                {allStylesOpen ? "Hide the full list" : `See all ${stats.total} styles`}
              </button>
            </div>
            {customId && <p className="cf-hint mt-1">Your template “{customTemplates.find((entry) => entry.id === customId)?.name}” will be applied; the style below is the fallback.</p>}
            <div className="cf-styles mt-3">
              {shownStyles.map((entry, index) => (
                <button key={entry.id} type="button" onClick={() => setThemeId(entry.id)} aria-pressed={themeId === entry.id} title={entry.reason} className="cf-style">
                  <div className="cf-thumb pointer-events-none" aria-hidden>
                    <SlideCanvas slide={{ layout: "title", title: previewTitle, content: { ...PREVIEW_COVER, title: previewTitle } }} theme={getTheme(entry.id)} deckTitle={previewTitle} />
                  </div>
                  <span className="cf-style-name">
                    <span className="truncate">{entry.name}</span>
                    {index === 0 && entry.reason !== "Your choice" && <span className="cf-style-tag">Best match</span>}
                  </span>
                </button>
              ))}
            </div>
            {allStylesOpen && (
              <select className="sf-input mt-3" value={themeId} onChange={(event) => setThemeId(event.target.value)} aria-label="All styles">
                {TEMPLATE_CATEGORIES.map((category) => (
                  <optgroup key={category.id} label={category.label}>
                    {THEMES.filter((theme) => TEMPLATE_MAP[theme.id]?.category === category.id).map((theme) => (
                      <option key={theme.id} value={theme.id}>
                        {theme.name} ({theme.mood})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            )}
          </fieldset>

          {/* Length & pictures: one settings row each */}
          <div className="cf-rows">
            <div className="cf-row">
              <span className="cf-row-label" id="cf-length">Length</span>
              <div>
                {mode === "transform" ? (
                  <p className="cf-hint pt-2">Your file keeps its own slides.</p>
                ) : (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <div className="cf-chips" role="group" aria-label="Number of slides">
                      {SLIDE_CHOICES.map((choice) => {
                        const active = choice === "auto" ? autoSlides : !autoSlides && slideTarget === choice;
                        return (
                          <button
                            key={choice}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              if (choice === "auto") setAutoSlides(true);
                              else {
                                setAutoSlides(false);
                                setSlideTarget(choice);
                              }
                            }}
                            className="cf-chip justify-center"
                            style={{ minWidth: 44, padding: "0 12px" }}
                          >
                            {choice === "auto" ? "Auto" : choice}
                          </button>
                        );
                      })}
                    </div>
                    {!autoSlides && (
                      <span className="inline-flex items-center gap-1">
                        <button type="button" onClick={() => setSlideTarget((value) => Math.max(3, value - 1))} className="cf-chip justify-center" style={{ width: 38, padding: 0 }} aria-label="One slide fewer">
                          −
                        </button>
                        <span className="w-[70px] text-center text-[13px] font-extrabold text-charcoal" aria-live="polite">
                          {slideTarget} slides
                        </span>
                        <button type="button" onClick={() => setSlideTarget((value) => Math.min(24, value + 1))} className="cf-chip justify-center" style={{ width: 38, padding: 0 }} aria-label="One slide more">
                          +
                        </button>
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className="cf-row">
              <span className="cf-row-label" id="cf-pictures">Pictures</span>
              <div>
                <div className="cf-chips" role="group" aria-label="Pictures">
                  {PICTURE_CHOICES.map((choice) => (
                    <button
                      key={choice.id}
                      type="button"
                      aria-pressed={pictureMode === choice.id}
                      data-sf-pictures={choice.id}
                      onClick={() => {
                        setPictureMode(choice.id);
                        // "My pictures" with none added yet: open the picture picker straight away.
                        if (choice.id === "mine" && !pictures.length) pictureRef.current?.click();
                      }}
                      className="cf-chip"
                    >
                      <Icon name={choice.icon} size={15} />
                      {choice.label}
                    </button>
                  ))}
                </div>
                <p className="cf-hint mt-2" aria-live="polite">
                  {PICTURE_CHOICES.find((choice) => choice.id === pictureMode)?.note}
                  {pictureMode === "mine" && (pictures.length ? ` ${pictures.length} picture${pictures.length === 1 ? "" : "s"} added.` : " Press + in the topic box, or drop them there.")}
                </p>
              </div>
            </div>

            {/* More options */}
            <button type="button" onClick={() => setMoreOpen((value) => !value)} aria-expanded={moreOpen} className="cf-more">
              <span className="text-[13.5px] font-extrabold text-charcoal">More options</span>
              <span className="cf-hint inline-flex items-center gap-1.5">
                {moreOpen ? "Hide" : research ? (reviewOutline ? "Research on, review the slide list" : "Research on") : reviewOutline ? "Research off, review the slide list" : "Research off"}
                <Icon name="chevron" size={16} />
              </span>
            </button>
            {moreOpen && (
              <div className="space-y-5 pb-5 pt-4">
                <div>
                  <span className="cf-label">Start from</span>
                  <div className="cf-seg">
                    {MODES.map((item) => (
                      <button key={item.id} type="button" onClick={() => setMode(item.id)} aria-pressed={mode === item.id} className="cf-seg-btn">
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <p className="cf-hint mt-1.5">{activeMode.note}</p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="cf-label" htmlFor="cf-audience">
                      Describe the audience
                    </label>
                    <input id="cf-audience" className="sf-input" value={audience} onChange={(event) => setAudience(event.target.value)} placeholder="e.g. Class 8 students" />
                  </div>
                  <div>
                    <label className="cf-label" htmlFor="cf-purpose">
                      What should the audience do or learn?
                    </label>
                    <input id="cf-purpose" className="sf-input" value={purpose} onChange={(event) => setPurpose(event.target.value)} placeholder="e.g. Understand how plants make food" />
                  </div>
                </div>

                <div>
                  <label className="cf-label" htmlFor="cf-tone">
                    Tone of voice
                  </label>
                  <select id="cf-tone" className="sf-input" value={tone} onChange={(event) => setTone(event.target.value)}>
                    {[
                      ["professional", "Professional"],
                      ["executive", "Executive (short and decisive)"],
                      ["educational", "Educational (friendly, explains)"],
                      ["technical", "Technical (precise)"],
                      ["academic", "Academic (formal)"],
                      ["persuasive", "Persuasive (pitch)"],
                    ].map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="cf-check">
                  <input type="checkbox" checked={research} onChange={(event) => setResearch(event.target.checked)} />
                  <span>
                    <strong>Research the topic on Wikipedia.</strong> Free and credited on a Sources slide. Only your topic is sent.
                  </span>
                </label>

                <div>
                  <span className="cf-label">Include</span>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {([
                      ["Real examples", includeExamples, setIncludeExamples],
                      ["Sources slide", includeReferences, setIncludeReferences],
                    ] as const).map(([label, value, setter]) => (
                      <label key={label} className="cf-check items-center">
                        <input type="checkbox" checked={value} onChange={(event) => setter(event.target.checked)} style={{ marginTop: 0 }} />
                        <span className="font-bold text-charcoal">{label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="cf-label">Detail level &amp; language</span>
                  <label className="cf-check items-center">
                    <input type="checkbox" checked={autoDepth} onChange={(event) => setAutoDepth(event.target.checked)} style={{ marginTop: 0 }} />
                    <span className="font-bold text-charcoal">Choose the detail level and language for me</span>
                  </label>
                  {!autoDepth && (
                    <div className="mt-2 grid gap-2 sm:grid-cols-3">
                      <select className="sf-input" value={depth} onChange={(event) => setDepth(event.target.value as typeof depth)} aria-label="Detail level">
                        <option value="basic">Simple</option>
                        <option value="intermediate">Standard</option>
                        <option value="expert">In-depth</option>
                      </select>
                      <select className="sf-input" value={language} onChange={(event) => setLanguage(event.target.value)} aria-label="Language">
                        {["English", "Hindi", "Marathi", "Spanish", "French", "German", "Portuguese", "Italian", "Dutch", "Russian", "Turkish", "Indonesian", "Arabic", "Chinese", "Japanese", "Korean"].map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                      <select className="sf-input" value={format} onChange={(event) => setFormat(event.target.value)} aria-label="Format">
                        {["16:9 presentation", "Board pack", "Lecture", "Conference talk", "Pitch deck"].map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {customTemplates.length > 0 && (
                  <div>
                    <label className="cf-label" htmlFor="cf-custom">
                      Your own templates
                    </label>
                    <select id="cf-custom" className="sf-input" value={customId} onChange={(event) => setCustomId(event.target.value)} aria-label="Use one of your custom templates">
                      <option value="">Use the style picked above</option>
                      {customTemplates.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                          {entry.isDefault ? " (workspace default)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <label className="cf-check">
                  <input type="checkbox" checked={reviewOutline} onChange={(event) => setReviewOutline(event.target.checked)} />
                  <span>
                    <strong>Let me review the slide list first.</strong> Rename, reorder, add or remove slides before they are written.
                  </span>
                </label>
              </div>
            )}
          </div>

          {warnings.length > 0 && (
            <ul className="cf-warn">
              {warnings.map((warning) => (
                <li key={warning}>
                  <Icon name="alert" size={15} />
                  <span>{warning}</span>
                </li>
              ))}
            </ul>
          )}
          {error && (
            <div role="alert">
              <InfoBox tone="red">{error}</InfoBox>
            </div>
          )}

          <button type="submit" disabled={busy} className="sf-btn sf-btn-primary w-full" style={{ fontSize: 15, padding: "15px 18px" }}>
            {busy ? (
              reviewOutline && !planned ? "Planning your slides…" : "Opening the studio…"
            ) : (
              <>
                {reviewOutline ? "Plan my slides" : preset?.submitLabel ?? (task === "edit" ? "Edit presentation" : "Create presentation")}
              </>
            )}
          </button>
        </form>
      </div>

      {planned && (
        <div className="absolute inset-0 z-20 flex flex-col rounded-[40px] bg-[var(--sf-white)] p-5 sm:p-7">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="sf-subheading">Review your {planned.outline.length} slides</h2>
              <p className="cf-hint mt-1">Rename, reorder, add or remove slides, then build.</p>
            </div>
            <button type="button" onClick={() => { setPlanned(null); setBusy(false); }} className="sf-btn sf-btn-secondary" style={{ padding: "9px 16px", fontSize: 12.5 }}>
              Back
            </button>
          </div>
          <ol className="sf-scroll mt-4 min-h-0 flex-1 overflow-y-auto pr-1">
            {planned.outline.map((item, index) => (
              <li key={`${item.key}-${index}`} className="border-b border-[var(--sf-border-strong)] py-2.5">
                <div className="flex items-center gap-2">
                  <span className="w-6 shrink-0 text-[12.5px] font-extrabold tabular-nums text-[var(--sf-muted)]">{index + 1}</span>
                  <input
                    className="min-w-0 flex-1 rounded-[10px] border border-transparent bg-transparent px-1.5 py-1 text-[13.5px] font-extrabold text-charcoal hover:border-[var(--sf-border-strong)] focus:border-[var(--sf-charcoal)] focus:outline-none"
                    value={item.title}
                    placeholder="Slide title"
                    aria-label={`Slide ${index + 1} title`}
                    onChange={(event) => updateOutline(index, { title: event.target.value })}
                  />
                  <span className="cf-tag hidden sm:inline">{LAYOUT_MAP[item.layout]?.label ?? item.layout}</span>
                  <button type="button" onClick={() => moveOutline(index, -1)} disabled={index === 0} className="grid h-8 w-8 place-items-center rounded-full text-[var(--sf-muted)] hover:bg-[var(--sf-fill)] disabled:opacity-30" title="Move up" aria-label="Move up">
                    ↑
                  </button>
                  <button type="button" onClick={() => moveOutline(index, 1)} disabled={index === planned.outline.length - 1} className="grid h-8 w-8 place-items-center rounded-full text-[var(--sf-muted)] hover:bg-[var(--sf-fill)] disabled:opacity-30" title="Move down" aria-label="Move down">
                    ↓
                  </button>
                  <button type="button" onClick={() => setPlanned({ ...planned, outline: planned.outline.filter((_, i) => i !== index) })} disabled={planned.outline.length <= 2} className="grid h-8 w-8 place-items-center rounded-full text-[var(--sf-red-text)] hover:bg-[var(--sf-red-tint)] disabled:opacity-30" title="Remove slide" aria-label="Remove slide">
                    <Icon name="close" size={14} strokeWidth={2.4} />
                  </button>
                </div>
                <p className="cf-hint mt-0.5 pl-8">{item.purpose}</p>
              </li>
            ))}
          </ol>
          {/* A section the plan left out ("Deep learning", "AI agents") is added here; the writer fills it like the others. */}
          <button
            type="button"
            onClick={() => setPlanned({ ...planned, outline: [...planned.outline, { key: `added-${planned.outline.length}-${Date.now()}`, layout: "bullets", title: "", purpose: "" }] })}
            disabled={planned.outline.length >= 24}
            className="sf-btn sf-btn-secondary mt-3 shrink-0 self-start"
            style={{ padding: "8px 14px", fontSize: 12.5 }}
          >
            + Add a slide
          </button>
          {planned.notes.length > 0 && (
            <ul className="sf-scroll mt-3 max-h-20 shrink-0 space-y-0.5 overflow-y-auto rounded-[14px] bg-[var(--sf-fill)] p-2.5">
              {planned.notes.map((note) => (
                <li key={note} className="cf-hint">
                  {note}
                </li>
              ))}
            </ul>
          )}
          {error && (
            <div role="alert" className="mt-2">
              <InfoBox tone="red">{error}</InfoBox>
            </div>
          )}
          <div className="mt-4 flex shrink-0 items-center gap-2">
            <button type="button" onClick={approveAndGenerate} disabled={busy} className="sf-btn sf-btn-primary flex-1" style={{ fontSize: 14, padding: "14px 18px" }}>
              {busy ? "Opening the studio…" : `Build these ${planned.outline.length} slides`}
            </button>
            <a href={`/studio/${planned.projectId}`} className="sf-btn sf-btn-secondary" style={{ padding: "14px 18px" }}>
              Open
            </a>
          </div>
        </div>
      )}
    </section>
  );
}
