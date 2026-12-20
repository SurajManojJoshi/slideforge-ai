"use client";

import { useCallback, useEffect, useState } from "react";
import type { ProjectBundle } from "@/lib/repo";
import { apiFetch } from "@/lib/client-api";

type Provider = { provider: string; label: string; detail: string; online: boolean; watermark: boolean; privacy: string };
type StyleOption = { id: string; label: string; description: string; icon: string; offline: boolean };
type SlideState = { slideId: string; placement: "side" | "main" | "background" | "none"; reason: string; hasImage: boolean; hasBackground: boolean; infographic: boolean };
type QualityCheck = { id: string; label: string; pass: boolean; detail: string; severity: "fail" | "warn" };
type Candidate = {
  assetId: string;
  url: string;
  width: number;
  height: number;
  seed: number;
  variation: number;
  provider: string;
  model: string;
  watermark: boolean;
  prompt: string;
  quality: { ok: boolean; score: number; checks: QualityCheck[]; limits: string };
};
type Illustrated = { done: { slide: number; title: string; placement: string; quality: number }[]; skipped: { slide: number; title: string; reason: string }[]; errors: string[] };

const PLACEMENT_TEXT: Record<SlideState["placement"], string> = {
  side: "Best spot: beside the text",
  main: "Best spot: the main picture area",
  background: "Best spot: a soft background",
  none: "Not recommended on this slide",
};

const card = "rounded-[24px] border bg-[#ffffff] p-3";
const border = { borderColor: "rgba(183,198,194,0.4)" } as const;

/** AI image studio for the selected slide (Media tab). */
export function ImageStudio({ project, slide, onReload }: { project: ProjectBundle; slide: ProjectBundle["slides"][number] | null; onReload: (project: ProjectBundle) => void }) {
  const [provider, setProvider] = useState<Provider | null>(null);
  const [styles, setStyles] = useState<StyleOption[]>([]);
  const [style, setStyle] = useState<string>("corporate");
  const [slideStates, setSlideStates] = useState<SlideState[]>([]);
  const [subject, setSubject] = useState("");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [candidateFor, setCandidateFor] = useState<string | null>(null);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  const [lastPurpose, setLastPurpose] = useState<"illustration" | "background">("illustration");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [illustrated, setIllustrated] = useState<Illustrated | null>(null);

  const load = useCallback(async () => {
    const state = await apiFetch<{ provider: Provider; style: string; styles: StyleOption[]; slides: SlideState[] }>(`/api/projects/${project.id}/images`);
    setProvider(state.provider);
    setStyles(state.styles);
    setStyle(state.style);
    setSlideStates(state.slides);
  }, [project.id]);

  useEffect(() => {
    let alive = true;
    apiFetch<{ provider: Provider; style: string; styles: StyleOption[]; slides: SlideState[] }>(`/api/projects/${project.id}/images`)
      .then((state) => {
        if (!alive) return;
        setProvider(state.provider);
        setStyles(state.styles);
        setStyle(state.style);
        setSlideStates(state.slides);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [project.id, project.slides]);

  const current = slide ? slideStates.find((entry) => entry.slideId === slide.id) : undefined;
  const shownCandidates = slide && candidateFor === slide.id ? candidates : [];

  const run = async <T,>(key: string, body: Record<string, unknown>, after?: (result: T) => void) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const result = await apiFetch<T>(`/api/projects/${project.id}/images`, { method: "POST", body: JSON.stringify(body) });
      after?.(result);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "That did not work");
    } finally {
      setBusy(null);
    }
  };

  const chooseStyle = (id: string) => {
    setStyle(id);
    void run("style", { action: "style", style: id }, () => setNotice("Style saved — every new picture in this deck will use it."));
  };

  const generate = (purpose: "illustration" | "background", startVariation = 0) => {
    if (!slide) return;
    void run<{ candidates: Candidate[]; errors: string[]; prompt: string }>(
      purpose === "background" ? "background" : startVariation ? "more" : "generate",
      { action: "generate", slideId: slide.id, purpose, style, count: 3, startVariation, ...(subject.trim() ? { subject: subject.trim() } : {}) },
      (result) => {
        setCandidates(result.candidates);
        setLastPurpose(purpose);
        setCandidateFor(slide.id);
        setLastPrompt(result.prompt);
        if (result.errors.length) setNotice(`${result.candidates.length} picture(s) made; ${result.errors.length} failed: ${result.errors[0]}`);
      },
    );
  };

  const use = (candidate: Candidate, placement: string) => {
    if (!slide) return;
    void run<{ project: ProjectBundle; placement: string }>(`use-${candidate.assetId}`, { action: "apply", slideId: slide.id, assetId: candidate.assetId, placement }, (result) => {
      onReload(result.project);
      void load();
      setNotice(result.placement === "background" ? "Added as a soft background." : result.placement === "main" ? "Added as the main picture." : "Added beside the text, cropped around the subject.");
    });
  };

  const sliderValue = slide?.content.background?.opacity ?? 0.3;
  const generating = busy === "generate" || busy === "more" || busy === "background";

  return (
    <div className={card} style={border}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#171e19]">✨ AI images</span>
        {provider && (
          <span className="truncate text-[10.5px] font-semibold text-[#5c6a63]" title={`${provider.detail} ${provider.privacy}`}>
            {provider.label}
          </span>
        )}
      </div>
      {provider && <p className="mt-1 text-[10.5px] leading-snug text-[#6d7a72]">{provider.privacy}{provider.watermark ? " Free images carry a small corner mark." : ""}</p>}

      <p className="mt-3 text-[11px] font-extrabold text-[#171e19]">Picture style for this deck</p>
      <div className="mt-1 grid grid-cols-2 gap-1.5">
        {styles.map((option) => (
          <button
            key={option.id}
            type="button"
            onClick={() => chooseStyle(option.id)}
            disabled={Boolean(busy)}
            title={option.description}
            aria-pressed={style === option.id}
            className={`flex items-center gap-1.5 rounded-[12px] border px-2 py-1.5 text-left text-[11px] font-bold transition disabled:opacity-50 ${style === option.id ? "border-[#ca0013] bg-[rgba(202,0,19,0.06)] text-[#171e19]" : "border-[rgba(183,198,194,0.5)] text-[#39463f] hover:border-[#171e19]"}`}
          >
            <span aria-hidden>{option.icon}</span>
            <span className="truncate">{option.label}</span>
          </button>
        ))}
      </div>

      {slide ? (
        <>
          <div className="mt-3 rounded-[12px] px-2.5 py-2 text-[11px] leading-snug" style={{ background: current?.placement === "none" ? "rgba(202,0,19,0.06)" : "rgba(183,198,194,0.18)" }}>
            <span className="font-extrabold text-[#171e19]">{current ? PLACEMENT_TEXT[current.placement] : "Checking this slide…"}</span>
            {current && <span className="text-[#5c6a63]"> — {current.reason}</span>}
          </div>

          <label className="mt-2 block text-[10.5px] font-bold text-[#39463f]" htmlFor="sf-img-subject">Describe the picture (optional)</label>
          <input
            id="sf-img-subject"
            className="sf-input mt-1"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="Leave empty — SlideForge writes it from the slide"
            maxLength={300}
          />

          <div className="mt-2 grid grid-cols-1 gap-1.5">
            <button type="button" onClick={() => generate("illustration")} disabled={Boolean(busy)} className="sf-btn sf-btn-primary" style={{ padding: "9px 12px", fontSize: 12 }}>
              {busy === "generate" ? "Creating 3 pictures…" : "✨ Generate 3 pictures for this slide"}
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => generate("background")} disabled={Boolean(busy)} className="sf-btn sf-btn-secondary" style={{ padding: "8px 10px", fontSize: 11.5 }} title="Soft full-slide background with a readability veil">
                {busy === "background" ? "Creating…" : "🖼 Backgrounds"}
              </button>
              <button
                type="button"
                onClick={() => void run<{ project: ProjectBundle; kind: string }>("infographic", { action: "infographic", slideId: slide.id }, (result) => {
                  onReload(result.project);
                  void load();
                  setNotice(`Infographic made from this slide (${result.kind}). Undo or change the layout to go back.`);
                })}
                disabled={Boolean(busy) || !current?.infographic}
                className="sf-btn sf-btn-secondary"
                style={{ padding: "8px 10px", fontSize: 11.5 }}
                title={current?.infographic ? "Turn this slide's numbers, steps, columns or points into a picture" : "Needs at least two numbers, three steps, two columns or three points"}
              >
                {busy === "infographic" ? "Drawing…" : "📊 Infographic"}
              </button>
            </div>
          </div>
          {generating && <p className="mt-2 text-[11px] font-semibold text-[#39463f]" aria-live="polite">⏳ Making pictures and checking their quality — usually 20–40 seconds for three.</p>}

          {shownCandidates.length > 0 && (
            <div className="mt-3">
              <div className="grid grid-cols-1 gap-2">
                {shownCandidates.map((candidate) => {
                  const problems = candidate.quality.checks.filter((check) => !check.pass);
                  return (
                    <div key={candidate.assetId} className="overflow-hidden rounded-[14px] border" style={border}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={candidate.url} alt="Generated picture option" className="block aspect-[4/3] w-full object-cover" />
                      <div className="space-y-1.5 p-2">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${candidate.quality.ok ? "bg-[rgba(29,122,69,0.12)] text-[#1d7a45]" : "bg-[rgba(202,0,19,0.08)] text-[#8f000e]"}`} title={candidate.quality.checks.map((check) => `${check.pass ? "✓" : "✗"} ${check.label}: ${check.detail}`).join("\n")}>
                            {candidate.quality.ok ? `✓ Quality ${candidate.quality.score}/100` : `⚠ ${problems.find((check) => check.severity === "fail")?.label ?? "Check"} failed`}
                          </span>
                          {candidate.watermark && <span className="rounded-full bg-[rgba(183,198,194,0.3)] px-2 py-0.5 text-[10px] font-bold text-[#39463f]">corner mark</span>}
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          <button type="button" disabled={Boolean(busy)} onClick={() => use(candidate, "auto")} className="col-span-3 rounded-full bg-[#171e19] px-2 py-1.5 text-[11px] font-extrabold text-white hover:bg-[#ca0013] disabled:opacity-40">
                            {busy === `use-${candidate.assetId}` ? "Adding…" : "Use this picture"}
                          </button>
                          {(["side", "main", "background"] as const).map((placement) => (
                            <button key={placement} type="button" disabled={Boolean(busy)} onClick={() => use(candidate, placement)} className="rounded-full border px-1 py-1 text-[10px] font-bold text-[#39463f] hover:border-[#171e19] disabled:opacity-40" style={border} title={placement === "side" ? "Beside the text" : placement === "main" ? "Large picture layout" : "Full-slide background"}>
                              {placement === "side" ? "Beside" : placement === "main" ? "Large" : "Background"}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <button type="button" disabled={Boolean(busy)} onClick={() => generate(lastPurpose, Math.max(...shownCandidates.map((candidate) => candidate.variation)) + 1)} className="sf-btn sf-btn-secondary mt-2 w-full" style={{ padding: "8px 10px", fontSize: 11.5 }}>
                {busy === "more" ? "Creating more…" : "↻ More like this (new variations)"}
              </button>
              {lastPrompt && (
                <details className="mt-2 text-[10.5px] text-[#5c6a63]">
                  <summary className="cursor-pointer font-bold text-[#39463f]">See the prompt that was used</summary>
                  <p className="mt-1 leading-snug">{lastPrompt}</p>
                  <p className="mt-1 leading-snug italic">{shownCandidates[0]?.quality.limits}</p>
                </details>
              )}
            </div>
          )}

          {slide.content.background?.assetId && (
            <div className="mt-3 rounded-[12px] px-2.5 py-2" style={{ background: "rgba(183,198,194,0.18)" }}>
              <label className="flex items-center justify-between text-[11px] font-bold text-[#171e19]" htmlFor="sf-bg-strength">
                Background strength <span className="font-semibold text-[#5c6a63]">{Math.round(sliderValue * 100)}%</span>
              </label>
              <input
                id="sf-bg-strength"
                type="range"
                min={10}
                max={90}
                step={5}
                defaultValue={Math.round(sliderValue * 100)}
                key={`${slide.id}-${sliderValue}`}
                className="mt-1 w-full accent-[#ca0013]"
                onPointerUp={(event) => void run<{ project: ProjectBundle }>("strength", { action: "background-strength", slideId: slide.id, opacity: Number((event.target as HTMLInputElement).value) / 100 }, (result) => onReload(result.project))}
                onKeyUp={(event) => void run<{ project: ProjectBundle }>("strength", { action: "background-strength", slideId: slide.id, opacity: Number((event.target as HTMLInputElement).value) / 100 }, (result) => onReload(result.project))}
              />
              <button type="button" disabled={Boolean(busy)} onClick={() => void run<{ project: ProjectBundle }>("remove-bg", { action: "remove-background", slideId: slide.id }, (result) => { onReload(result.project); void load(); setNotice("Background removed."); })} className="mt-1 text-[10.5px] font-bold text-[#8f000e] underline">
                Remove background
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="mt-3 text-[11px] text-[#5c6a63]">Select a slide to add pictures.</p>
      )}

      <div className="mt-3 border-t pt-3" style={border}>
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => void run<Illustrated & { project: ProjectBundle }>("illustrate", { action: "illustrate", style, limit: 5 }, (result) => {
            setIllustrated(result);
            onReload(result.project);
            void load();
          })}
          className="sf-btn sf-btn-secondary w-full"
          style={{ padding: "9px 12px", fontSize: 12 }}
          title="Adds one picture to up to 5 suitable slides in this deck's style; data slides are skipped"
        >
          {busy === "illustrate" ? "Illustrating the deck… (up to 2 minutes)" : "🪄 Illustrate the whole deck"}
        </button>
        {illustrated && (
          <div className="mt-2 space-y-1 text-[10.5px] leading-snug text-[#39463f]">
            <p className="font-extrabold text-[#171e19]">{illustrated.done.length} picture(s) added · {illustrated.skipped.length} slide(s) left as they are</p>
            {illustrated.done.map((entry) => (
              <p key={`d-${entry.slide}`}>✓ Slide {entry.slide}: {entry.placement === "background" ? "background" : entry.placement === "main" ? "main picture" : "picture beside text"}</p>
            ))}
            {illustrated.errors.map((entry) => (
              <p key={entry} className="text-[#8f000e]">⚠ {entry}</p>
            ))}
          </div>
        )}
      </div>

      {notice && <p className="mt-2 rounded-[10px] bg-[rgba(29,122,69,0.08)] px-2 py-1.5 text-[11px] font-semibold text-[#1d7a45]">{notice}</p>}
      {error && <p className="mt-2 rounded-[10px] bg-[rgba(202,0,19,0.08)] px-2 py-1.5 text-[11px] font-semibold text-[#8f000e]" role="alert">{error}</p>}
    </div>
  );
}
