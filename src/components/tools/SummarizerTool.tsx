"use client";

import Link from "next/link";
import { useState } from "react";
import type { DocumentSummary, SummaryPoint } from "@/lib/tools/summary";
import { InfoBox, Label } from "@/components/ui/kit";
import { CopyButton, FileOrTextInput, ToolPanel, downloadText, fieldLabel, fileSafe, postToolInput, type FileOrText } from "@/components/tools/shared";

function PointList({ heading, items }: { heading: string; items: SummaryPoint[] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="sf-label">{heading}</p>
      <ul className="mt-1.5 space-y-1.5">
        {items.map((item, index) => (
          <li key={`${heading}-${index}`} className="flex items-start gap-2 text-[13px] font-semibold leading-snug text-[#26302a]">
            <span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#ca0013]" />
            <span className="min-w-0">
              {item.text} <span className="whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-extrabold text-[#39463f]" style={{ background: "rgba(183,198,194,0.3)" }}>{item.where}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SummarizerTool() {
  const [input, setInput] = useState<FileOrText>({ file: null, text: "", tab: "file" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<DocumentSummary | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await postToolInput<{ summary: DocumentSummary; warnings: string[] }>("/api/tools/summarize", input, {});
      setSummary(result.summary);
      setWarnings(result.warnings ?? []);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "The document could not be summarised.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ToolPanel>
      <Label>Free tool</Label>
      <h2 className="sf-subheading mt-1">Summarize a presentation or document</h2>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <FileOrTextInput
          value={input}
          onChange={setInput}
          accept=".pptx,.pdf,.docx,.md,.markdown,.txt"
          fileHint="PowerPoint, PDF (with selectable text), Word, Markdown or text · up to 15 MB"
          textPlaceholder="Paste lecture notes, an article or your slides' text…"
        />
        <button type="submit" disabled={busy} className="sf-btn sf-btn-primary w-full" style={{ fontSize: 15, padding: "14px 18px" }}>
          {busy ? "Reading and summarising…" : "Summarize →"}
        </button>
        <p className="text-center text-[11px] font-semibold text-[#6d7a72]">Processed in memory and never stored.</p>
      </form>

      {error && <div className="mt-3"><InfoBox tone="red">{error}</InfoBox></div>}

      {summary && (
        <div className="mt-5 space-y-4 border-t pt-5" style={{ borderColor: "rgba(183,198,194,0.5)" }} aria-live="polite">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="sf-label">Summary</p>
              <h3 className="text-[19px] font-black leading-tight text-charcoal">{summary.title}</h3>
              <p className="mt-0.5 text-[11.5px] font-semibold text-[#5c6a63]">
                {summary.stats.words.toLocaleString("en")} words
                {summary.stats.sections ? ` · ${summary.stats.sections} ${summary.kind === "pptx" ? "slides" : "pages"}` : ""} · about {summary.stats.readingMinutes} min to read in full
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={summary.text} />
              <button type="button" className="sf-btn sf-btn-secondary" style={{ padding: "8px 14px", fontSize: 12 }} onClick={() => downloadText(summary.markdown, `${fileSafe(summary.title)}-summary.md`, "text/markdown")}>
                Download .md
              </button>
              <button type="button" className="sf-btn sf-btn-secondary" style={{ padding: "8px 14px", fontSize: 12 }} onClick={() => downloadText(summary.text, `${fileSafe(summary.title)}-summary.txt`)}>
                .txt
              </button>
            </div>
          </div>
          {summary.overview && (
            <div className="rounded-[16px] p-3" style={{ background: "rgba(202,0,19,0.05)", border: "1px solid rgba(202,0,19,0.15)" }}>
              <p className="sf-label text-[#8f000e]">In one line</p>
              <p className="mt-1 text-[14px] font-bold leading-snug text-charcoal">{summary.overview}</p>
            </div>
          )}
          <PointList heading="Key points" items={summary.keyPoints} />
          <div className="grid gap-4 md:grid-cols-2">
            <PointList heading="Steps" items={summary.steps} />
            <PointList heading="Examples" items={summary.examples} />
            <PointList heading="Challenges" items={summary.challenges} />
            <PointList heading="Benefits" items={summary.benefits} />
            <PointList heading="Dates" items={summary.milestones} />
          </div>
          {summary.sections.length > 0 && (
            <details className="rounded-[16px] p-3" style={{ background: "rgba(183,198,194,0.14)" }} open={summary.kind === "pptx"}>
              <summary className="cursor-pointer text-[12.5px] font-extrabold text-charcoal">{summary.kind === "pptx" ? "Slide by slide" : "Page by page"} ({summary.sections.length})</summary>
              <ol className="mt-2 space-y-2">
                {summary.sections.map((section) => (
                  <li key={section.label} className="text-[12.5px] leading-snug">
                    <span className="font-extrabold text-[#8f000e]">{section.label}</span> <span className="font-extrabold text-charcoal">{section.title}</span>
                    {section.summary && <span className="block font-semibold text-[#39463f]">{section.summary}</span>}
                  </li>
                ))}
              </ol>
            </details>
          )}
          {warnings.map((warning) => (
            <p key={warning} className="text-[11.5px] font-semibold text-[#8f000e]">⚠ {warning}</p>
          ))}
          <InfoBox>Extractive summary: every point is a shortened sentence from your document, with the slide or page it came from. <Link href="/tools/pdf-to-ppt" className="font-extrabold underline">Turn the document into slides →</Link></InfoBox>
        </div>
      )}
    </ToolPanel>
  );
}
