"use client";

import Link from "next/link";
import { useState } from "react";
import type { PresentationScript } from "@/lib/generate/script";
import { InfoBox, Label } from "@/components/ui/kit";
import { CopyButton, FileOrTextInput, ToolPanel, downloadText, fieldLabel, fileSafe, postToolInput, type FileOrText } from "@/components/tools/shared";

const STYLES: { id: string; label: string }[] = [
  { id: "general", label: "General audience" },
  { id: "student", label: "Class presentation (students)" },
  { id: "teacher", label: "Lesson (teacher-led)" },
  { id: "business", label: "Business meeting" },
  { id: "investor", label: "Investor pitch" },
  { id: "technical", label: "Technical review" },
];

const SAMPLE = `Renewable Energy in 2030
Class 10 science project

Why renewables matter
Fossil fuels cause most greenhouse gas emissions
Solar and wind are now the cheapest new power in many countries

How solar panels work
Sunlight hits silicon cells
The cells release electrons, creating a current
An inverter turns it into household electricity

Questions?
Which energy source would suit our town?`;

const timeLabel = (seconds: number) => (seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60 ? `${seconds % 60} s` : ""}`.trim());

export function ScriptTool() {
  const [input, setInput] = useState<FileOrText>({ file: null, text: SAMPLE, tab: "file" });
  const [style, setStyle] = useState("general");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [script, setScript] = useState<PresentationScript | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await postToolInput<{ script: PresentationScript }>("/api/tools/script", input, { style, title });
      setScript(result.script);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "The script could not be written.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ToolPanel>
      <Label>Free tool</Label>
      <h2 className="sf-subheading mt-1">Write my presentation script</h2>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <FileOrTextInput
          value={input}
          onChange={setInput}
          accept=".pptx,.pdf"
          fileHint="PowerPoint (.pptx) or PDF of your slides · up to 15 MB"
          textPlaceholder={"Slide title\nPoint one\nPoint two\n\nNext slide title\n…"}
          textHint="One slide per block: the first line is the title, the next lines are its points. Leave a blank line between slides."
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="sc-style" className={fieldLabel}>Who are you presenting to?</label>
            <select id="sc-style" className="sf-input mt-2" value={style} onChange={(event) => setStyle(event.target.value)}>
              {STYLES.map((entry) => (
                <option key={entry.id} value={entry.id}>{entry.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="sc-title" className={fieldLabel}>Presentation title (optional)</label>
            <input id="sc-title" className="sf-input mt-2" value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)} placeholder="Uses the first slide if empty" />
          </div>
        </div>
        <button type="submit" disabled={busy} className="sf-btn sf-btn-primary w-full" style={{ fontSize: 15, padding: "14px 18px" }}>
          {busy ? "Writing your script…" : "Write my script →"}
        </button>
        <p className="text-center text-[11px] font-semibold text-[#6d7a72]">Processed in memory and never stored.</p>
      </form>

      {error && <div className="mt-3"><InfoBox tone="red">{error}</InfoBox></div>}

      {script && (
        <div className="mt-5 space-y-3 border-t pt-5" style={{ borderColor: "rgba(183,198,194,0.5)" }} aria-live="polite">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="sf-label">Your script</p>
              <h3 className="text-[19px] font-black leading-tight text-charcoal">{script.title}</h3>
              <p className="mt-0.5 text-[11.5px] font-semibold text-[#5c6a63]">
                {script.sections.length} slides · {script.words.toLocaleString("en")} words · about {script.minutes} min at 130 words per minute
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={script.text} label="Copy all" />
              <button type="button" className="sf-btn sf-btn-secondary" style={{ padding: "8px 14px", fontSize: 12 }} onClick={() => downloadText(script.text, `${fileSafe(script.title)}-script.txt`)}>
                Download .txt
              </button>
              <button type="button" className="sf-btn sf-btn-secondary" style={{ padding: "8px 14px", fontSize: 12 }} onClick={() => downloadText(script.markdown, `${fileSafe(script.title)}-script.md`, "text/markdown")}>
                .md
              </button>
            </div>
          </div>
          <ol className="space-y-2">
            {script.sections.map((section) => (
              <li key={section.index} className="rounded-[16px] bg-white p-3" style={{ border: "1px solid rgba(183,198,194,0.45)" }}>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="min-w-0 text-[12.5px] font-extrabold text-charcoal">
                    <span className="text-[#8f000e]">Slide {section.index}</span> · {section.title}
                  </p>
                  <span className="shrink-0 text-[11px] font-bold text-[#6d7a72]">~{timeLabel(section.seconds)}</span>
                </div>
                <p className="mt-1.5 text-[13.5px] font-medium leading-relaxed text-[#26302a]">{section.script}</p>
              </li>
            ))}
          </ol>
          <InfoBox>Every sentence is built from your slides&apos; own text. Want new slides too? <Link href="/tools/ai-ppt-generator" className="font-extrabold underline">Generate a deck from a topic →</Link></InfoBox>
        </div>
      )}
    </ToolPanel>
  );
}
