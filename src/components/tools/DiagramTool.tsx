"use client";

import { useMemo, useState } from "react";
import { THEMES, getTheme } from "@/lib/themes";
import { diagramFromText, type DiagramMode } from "@/lib/tools/diagram-input";
import { SlideCanvas } from "@/components/SlideCanvas";
import { InfoBox, Label } from "@/components/ui/kit";
import { CopyButton, ToolPanel, downloadBlob, fieldLabel, fileSafe } from "@/components/tools/shared";

const EXAMPLES: { label: string; mode: DiagramMode; title: string; text: string }[] = [
  { label: "Process", mode: "process", title: "How an order is fulfilled", text: "Customer places order\nPayment is confirmed\nWarehouse picks items\nCourier delivers\nCustomer confirms receipt" },
  { label: "Arrows", mode: "flowchart", title: "Request flow", text: "Browser -> API gateway -> Auth service\nAPI gateway -> Orders service -> Database\nOrders service -> Message queue" },
  { label: "Mind map", mode: "mindmap", title: "Renewable energy", text: "Renewable energy\n  Solar power\n  Wind power\n  Hydropower\n  Geothermal\n  Biomass" },
  { label: "Timeline", mode: "timeline", title: "Product roadmap", text: "Q1 2026: Research and interviews\nQ2 2026: Prototype\nQ3 2026: Pilot with 3 customers\nQ4 2026: General release" },
  { label: "Mermaid", mode: "auto", title: "Sign-up flow", text: "flowchart LR\n  A[Visit site] --> B{Has account?}\n  B -->|Yes| C[Sign in]\n  B -->|No| D[Create account]\n  D --> C" },
];

const MODES: { id: DiagramMode; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "process", label: "Process" },
  { id: "flowchart", label: "Arrows" },
  { id: "mindmap", label: "Mind map" },
  { id: "timeline", label: "Timeline" },
];

export function DiagramTool() {
  const [text, setText] = useState(EXAMPLES[0].text);
  const [title, setTitle] = useState(EXAMPLES[0].title);
  const [mode, setMode] = useState<DiagramMode>("process");
  const [themeId, setThemeId] = useState("minimal-light");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const result = useMemo(() => diagramFromText(text, mode, title), [text, mode, title]);
  const theme = getTheme(themeId);
  const slideTitle = title.trim() || (result.ok ? result.spec.title : "Diagram");

  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/tools/diagram", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, mode, title: title.trim() || undefined, themeId }) });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? `Download failed (HTTP ${response.status}).`);
      }
      downloadBlob(await response.blob(), `${fileSafe(slideTitle)}.pptx`);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "Download failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ToolPanel>
      <Label>Free tool</Label>
      <h2 className="sf-subheading mt-1">Make a diagram</h2>

      <div className="mt-4 grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="space-y-4">
          <div>
            <label htmlFor="dg-title" className={fieldLabel}>Title</label>
            <input id="dg-title" className="sf-input mt-2" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. How a request is handled" />
          </div>
          <div>
            <label htmlFor="dg-text" className={fieldLabel}>Steps, arrows or Mermaid code</label>
            <textarea id="dg-text" className="sf-input sf-textarea mt-2" style={{ minHeight: 190, fontFamily: "ui-monospace, Consolas, monospace", fontSize: 13 }} value={text} maxLength={4000} onChange={(event) => setText(event.target.value)} placeholder={"One step per line\nor: A -> B -> C\nor paste Mermaid code"} />
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="py-1 text-[11px] font-semibold text-[#6d7a72]">Examples:</span>
              {EXAMPLES.map((example) => (
                <button key={example.label} type="button" onClick={() => { setText(example.text); setTitle(example.title); setMode(example.mode); }} className="rounded-full px-2.5 py-1 text-[11px] font-bold text-[#39463f] transition hover:border-charcoal" style={{ border: "1px solid rgba(183,198,194,0.5)", background: "var(--sf-white)" }}>
                  {example.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className={fieldLabel}>Type</p>
            <div className="mt-2 grid grid-cols-5 gap-1 rounded-[14px] p-1" style={{ background: "rgba(183,198,194,0.22)" }}>
              {MODES.map((item) => (
                <button key={item.id} type="button" aria-pressed={mode === item.id} onClick={() => setMode(item.id)} className={`rounded-[11px] px-1 py-1.5 text-[11px] font-extrabold transition ${mode === item.id ? "bg-charcoal text-white" : "text-charcoal hover:bg-white/70"}`}>
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="dg-theme" className={fieldLabel}>Style</label>
            <select id="dg-theme" className="sf-input mt-2" value={themeId} onChange={(event) => setThemeId(event.target.value)}>
              {THEMES.map((entry) => (
                <option key={entry.id} value={entry.id}>{entry.name}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <p className={fieldLabel}>Preview</p>
          <div className="mt-2 overflow-hidden rounded-[18px]" style={{ border: "1px solid rgba(183,198,194,0.5)" }}>
            {result.ok ? (
              <div className="pointer-events-none" aria-label={`Diagram preview: ${slideTitle}`}>
                <SlideCanvas slide={{ layout: "diagram", title: slideTitle, content: { title: slideTitle, diagram: result.spec } }} theme={theme} deckTitle={slideTitle} />
              </div>
            ) : (
              <div className="grid aspect-video place-items-center p-6 text-center" style={{ background: "rgba(183,198,194,0.16)" }}>
                <p className="text-[12.5px] font-semibold text-[#5c6a63]">{result.error}</p>
              </div>
            )}
          </div>
          {result.ok && result.warning && <p className="mt-2 text-[11.5px] font-bold text-[#8f000e]">⚠ {result.warning}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={!result.ok || busy} onClick={() => void download()} className="sf-btn sf-btn-primary" style={{ padding: "10px 16px", fontSize: 13 }}>
              {busy ? "Preparing…" : "Download PowerPoint"}
            </button>
            {result.ok && <CopyButton text={result.mermaid} label="Copy Mermaid code" />}
          </div>
          {error && <div className="mt-2"><InfoBox tone="red">{error}</InfoBox></div>}
          <div className="mt-3">
            <InfoBox>Every box and arrow in the PowerPoint file is a native shape you can move, recolour and edit.</InfoBox>
          </div>
        </div>
      </div>
    </ToolPanel>
  );
}
