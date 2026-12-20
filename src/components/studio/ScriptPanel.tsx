"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client-api";

type ScriptSection = { index: number; title: string; layout: string; script: string; words: number; seconds: number };
type Script = { title: string; audienceStyle: string; sections: ScriptSection[]; words: number; minutes: number; text: string };

const formatSeconds = (seconds: number) => (seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`);

/**
 * Full presentation speech, written from the current slides. Read it, copy it, or download it as text / Markdown.
 * Opening this panel never changes the deck.
 */
export function ScriptPanel({ projectId, onClose, onJump }: { projectId: string; onClose: () => void; onJump?: (index: number) => void }) {
  const [script, setScript] = useState<Script | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    apiFetch<{ script: Script }>(`/api/projects/${projectId}/script`)
      .then((data) => alive && setScript(data.script))
      .catch((requestError) => alive && setError(requestError instanceof Error ? requestError.message : "Could not build the script"));
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [projectId, onClose]);

  const copy = async () => {
    if (!script) return;
    try {
      await navigator.clipboard.writeText(script.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Copy failed — your browser blocked clipboard access. Use Download instead.");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-[#0e1410]/90 p-4 backdrop-blur" role="dialog" aria-modal="true" aria-label="Presentation script">
      <div className="flex w-full max-w-[860px] flex-col overflow-hidden rounded-[24px] bg-[#f7f5ef] shadow-[0_30px_90px_rgba(0,0,0,0.6)]">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[rgba(183,198,194,0.5)] px-5 py-4">
          <div className="min-w-0">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#8f000e]">Presentation script &amp; speech</p>
            <p className="mt-0.5 truncate text-[16px] font-black text-[#171e19]">{script?.title ?? "Writing the script…"}</p>
            {script && (
              <p className="mt-0.5 text-[11px] font-semibold text-[#5c6a63]">
                {script.sections.length} slides · {script.words.toLocaleString()} words · about {script.minutes} min spoken · {script.audienceStyle} style
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => void copy()} disabled={!script} className="sf-btn sf-btn-secondary" style={{ padding: "8px 14px", fontSize: 11 }}>
              {copied ? "Copied ✓" : "Copy all"}
            </button>
            <a href={`/api/projects/${projectId}/script?format=txt`} className="sf-btn sf-btn-secondary" style={{ padding: "8px 14px", fontSize: 11 }}>
              Download .txt
            </a>
            <a href={`/api/projects/${projectId}/script?format=md`} className="sf-btn sf-btn-secondary" style={{ padding: "8px 14px", fontSize: 11 }}>
              .md
            </a>
            <button type="button" onClick={onClose} className="sf-btn sf-btn-primary" style={{ padding: "8px 14px", fontSize: 11 }}>
              Close (Esc)
            </button>
          </div>
        </div>
        <div className="sf-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {error && <p className="rounded-[12px] bg-[rgba(202,0,19,0.08)] p-3 text-[12px] font-semibold text-[#8f000e]">{error}</p>}
          {!script && !error && <p className="text-[12px] font-semibold text-[#5c6a63]">Building the speech from your slides…</p>}
          {script && (
            <ol className="space-y-3">
              {script.sections.map((section) => (
                <li key={section.index} className="rounded-[16px] border border-[rgba(183,198,194,0.45)] bg-white p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onJump?.(section.index - 1)}
                      className="min-w-0 truncate text-left text-[12.5px] font-extrabold text-[#171e19] hover:text-[#ca0013]"
                      title="Show this slide in the editor"
                    >
                      <span className="mr-1.5 text-[#8f000e]">{String(section.index).padStart(2, "0")}</span>
                      {section.title}
                    </button>
                    <span className="shrink-0 rounded-full bg-[rgba(183,198,194,0.25)] px-2 py-0.5 text-[10px] font-bold text-[#39463f]">≈ {formatSeconds(section.seconds)}</span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-line text-[13px] leading-relaxed text-[#262f29]">{section.script}</p>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-4 text-[10.5px] font-semibold leading-relaxed text-[#6d7a72]">
            The speech is written from what is on each slide, in the same order, with transitions between slides. Change a
            slide&apos;s text and the speech follows.
          </p>
        </div>
      </div>
    </div>
  );
}
