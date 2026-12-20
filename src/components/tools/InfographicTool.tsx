"use client";

import { useMemo, useState } from "react";
import { THEMES, getTheme } from "@/lib/themes";
import { buildInfographic } from "@/lib/images/infographic";
import { contentFromText, MODE_NEEDS, type InfographicMode } from "@/lib/tools/infographic-input";
import { InfoBox, Label } from "@/components/ui/kit";
import { ToolPanel, downloadBlob, downloadText, fieldLabel, fileSafe } from "@/components/tools/shared";

const EXAMPLES: { label: string; mode: InfographicMode; text: string }[] = [
  { label: "Statistics", mode: "stats", text: "# Results after one year\n42% fewer support tickets\n3.1x faster releases\n$1.2M saved in hosting\n96% customer satisfaction" },
  { label: "Steps", mode: "flow", text: "# How we onboard a customer\nDiscover: understand goals and constraints\nPlan: agree scope and success measures\nBuild: configure and integrate\nLaunch: train the team and go live" },
  { label: "Comparison", mode: "comparison", text: "# Manual vs automated reporting\nBefore:\nData copied by hand every week\nErrors found after publishing\nAfter:\nDashboards refresh every hour\nChecks run before anything is shared" },
  { label: "Key points", mode: "points", text: "# Four habits of effective teams\nAgree one clear goal per quarter\nShare progress openly every week\nDecide who owns each task\nCelebrate finished work" },
];

const MODES: { id: InfographicMode; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "stats", label: "Statistics" },
  { id: "flow", label: "Steps" },
  { id: "comparison", label: "Comparison" },
  { id: "points", label: "Key points" },
];

export function InfographicTool() {
  const [text, setText] = useState(EXAMPLES[0].text);
  const [mode, setMode] = useState<InfographicMode>("auto");
  const [themeId, setThemeId] = useState("executive-business");
  const [busy, setBusy] = useState(false);

  const result = useMemo(() => {
    const parsed = contentFromText(text, mode);
    const graphic = buildInfographic({ title: parsed.title, content: parsed.content }, getTheme(themeId), parsed.kind);
    return { ...parsed, graphic };
  }, [text, mode, themeId]);

  const svg = result.graphic?.svg ?? "";
  const name = fileSafe(result.title || `infographic-${result.kind}`);

  const downloadPng = async () => {
    if (!svg) return;
    setBusy(true);
    try {
      const image = new Image();
      image.decoding = "async";
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      await image.decode();
      const scale = 2; // 1760×600: sharp on high-density screens and in documents
      const canvas = document.createElement("canvas");
      canvas.width = 880 * scale;
      canvas.height = 300 * scale;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (blob) downloadBlob(blob, `${name}.png`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ToolPanel>
      <Label>Free tool</Label>
      <h2 className="sf-subheading mt-1">Make an infographic</h2>

      <div className="mt-4 grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="space-y-4">
          <div>
            <label htmlFor="ig-text" className={fieldLabel}>Your content, one item per line</label>
            <textarea id="ig-text" className="sf-input sf-textarea mt-2" style={{ minHeight: 190 }} value={text} onChange={(event) => setText(event.target.value)} placeholder={"# Optional title\n42% fewer incidents\n3x faster releases"} />
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="py-1 text-[11px] font-semibold text-[#6d7a72]">Examples:</span>
              {EXAMPLES.map((example) => (
                <button key={example.label} type="button" onClick={() => { setText(example.text); setMode("auto"); }} className="rounded-full px-2.5 py-1 text-[11px] font-bold text-[#39463f] transition hover:border-charcoal" style={{ border: "1px solid rgba(183,198,194,0.5)", background: "var(--sf-white)" }}>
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
            <label htmlFor="ig-theme" className={fieldLabel}>Colours</label>
            <select id="ig-theme" className="sf-input mt-2" value={themeId} onChange={(event) => setThemeId(event.target.value)}>
              {THEMES.map((theme) => (
                <option key={theme.id} value={theme.id}>{theme.name}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <p className={fieldLabel}>Preview{result.graphic ? ` · ${MODES.find((item) => item.id === result.kind)?.label}` : ""}</p>
          <div className="mt-2 overflow-hidden rounded-[18px] p-3" style={{ background: "rgba(183,198,194,0.16)", border: "1px solid rgba(183,198,194,0.4)" }}>
            {svg ? (
              // An <img> never runs scripts inside the SVG; the markup is also built from escaped text only.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt={result.graphic?.alt ?? "Infographic preview"} className="block h-auto w-full" />
            ) : (
              <div className="grid aspect-[880/300] place-items-center p-4 text-center">
                <p className="text-[12.5px] font-semibold text-[#5c6a63]">This type needs {MODE_NEEDS[result.kind]}.</p>
              </div>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={!svg} onClick={() => downloadText(svg, `${name}.svg`, "image/svg+xml")} className="sf-btn sf-btn-primary" style={{ padding: "10px 16px", fontSize: 13 }}>
              Download SVG
            </button>
            <button type="button" disabled={!svg || busy} onClick={() => void downloadPng()} className="sf-btn sf-btn-secondary" style={{ padding: "10px 16px", fontSize: 13 }}>
              {busy ? "Preparing…" : "Download PNG"}
            </button>
          </div>
          <div className="mt-3">
            <InfoBox>Drawn in your browser: your text is not uploaded. Every number and word comes from what you typed.</InfoBox>
          </div>
        </div>
      </div>
    </ToolPanel>
  );
}
