"use client";

import { useState } from "react";
import type { ProjectBundle } from "@/lib/repo";
import { apiFetch } from "@/lib/client-api";

type SlideRender = {
  page: number;
  slideId: string;
  layout: string;
  title: string;
  png: string;
  score: number;
  issues: { code: string; severity: string; message: string; fix: string }[];
  metrics: { inkCoverage: number; contentArea: number; smallestFont: number; largestFont: number; overflowCount: number };
};

type Audit = { slides: number; passed: number; failed: number; issues: number; score: number; renderer: string; checkedAt: string };

const panel = "rounded-[24px] border bg-[#ffffff] p-3";
const border = { borderColor: "rgba(183,198,194,0.4)" } as const;
const label = "mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-[#b7c6c2]";

export function VisualPanel({ project, onSelectSlide }: { project: ProjectBundle; onSelectSlide: (slideId: string) => void }) {
  const [renders, setRenders] = useState<SlideRender[]>([]);
  const [audit, setAudit] = useState<Audit | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openPage, setOpenPage] = useState<number | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch<{ renders: SlideRender[]; audit: Audit }>(`/api/projects/${project.id}/render`, { method: "POST" });
      setRenders(response.renders);
      setAudit(response.audit);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Rendering failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className={panel} style={border}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className={label}>Look at every slide</span>
            <p className="text-[10.5px] font-semibold leading-snug text-[#4c5a53]">
              Draws each slide exactly as it will look in PowerPoint and checks for text that runs off, crowded areas and
              things that are out of line.
            </p>
          </div>
        </div>
        <button type="button" onClick={() => void run()} disabled={busy} className="sf-btn sf-btn-primary mt-2 w-full" style={{ padding: "10px 14px", fontSize: 11.5 }}>
          {busy ? "Looking at your slides…" : renders.length ? "Look again" : "Look at my slides"}
        </button>
        {error && <p className="mt-2 rounded-[12px] px-2 py-1.5 text-[10.5px] font-semibold" style={{ background: "rgba(202,0,19,0.07)", color: "#8f000e" }}>{error}</p>}
        {audit && (
          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {[
              ["Score", `${audit.score}`],
              ["Slides", `${audit.slides}`],
              ["Look fine", `${audit.passed}`],
              ["To fix", `${audit.issues}`],
            ].map(([title, value]) => (
              <div key={title} className="sf-bento">
                <p className="text-[8.5px] font-bold uppercase tracking-[0.08em] text-[#b7c6c2]">{title}</p>
                <p className="mt-0.5 text-[13px] font-extrabold text-[#171e19]">{value}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {renders.length > 0 && (
        <div className={panel} style={border}>
          <span className={label}>Your slides ({renders.length})</span>
          <div className="grid grid-cols-2 gap-2">
            {renders.map((render) => (
              <button
                key={render.page}
                type="button"
                onClick={() => {
                  setOpenPage(openPage === render.page ? null : render.page);
                  onSelectSlide(render.slideId);
                }}
                className="overflow-hidden rounded-[16px] border bg-white text-left transition hover:border-[#ca0013]"
                style={border}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`data:image/png;base64,${render.png}`} alt={`Rendered slide ${render.page}: ${render.title}`} className="block w-full" />
                <div className="flex items-center justify-between px-1.5 py-1">
                  <span className="truncate text-[9px] font-extrabold uppercase tracking-[0.06em] text-[#39463f]">
                    Slide {render.page}
                  </span>
                  <span
                    className="shrink-0 rounded-full px-1.5 py-0.5 text-[8.5px] font-extrabold"
                    style={render.issues.some((issue) => issue.severity === "critical") ? { background: "rgba(202,0,19,0.1)", color: "#8f000e" } : { background: "rgba(183,198,194,0.28)", color: "#39463f" }}
                  >
                    {render.score}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {openPage !== null && renders.find((render) => render.page === openPage) && (
        <div className={panel} style={border}>
          {(() => {
            const render = renders.find((entry) => entry.page === openPage)!;
            return (
              <>
                <span className={label}>Slide {render.page}</span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`data:image/png;base64,${render.png}`} alt={`Slide ${render.page} rendering`} className="mt-1 w-full rounded-[12px] border" style={border} />
                <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px] font-semibold text-[#39463f]">
                  <span>Text sizes: {render.metrics.smallestFont}–{render.metrics.largestFont} pt</span>
                  <span>Text running off: {render.metrics.overflowCount}</span>
                </div>
                {render.issues.length === 0 ? (
                  <p className="mt-2 rounded-[12px] px-2 py-1.5 text-[10.5px] font-semibold" style={{ background: "rgba(183,198,194,0.22)", color: "#39463f" }}>
                    This slide looks fine.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1">
                    {render.issues.map((issue, index) => (
                      <li key={`${issue.code}-${index}`} className="rounded-[12px] border bg-white p-1.5" style={border}>
                        <div className="flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ background: issue.severity === "critical" ? "#ca0013" : issue.severity === "major" ? "#8a5a1f" : "#b7c6c2" }} />
                          <span className="text-[9px] font-extrabold uppercase tracking-[0.06em] text-[#39463f]">{issue.code}</span>
                          <span className="text-[9px] font-bold uppercase tracking-[0.06em] text-[#8a978f]">{issue.severity}</span>
                        </div>
                        <p className="mt-0.5 text-[10px] font-semibold leading-snug text-[#171e19]">{issue.message}</p>
                        <p className="text-[9.5px] font-semibold leading-snug text-[#6d7a72]">{issue.fix}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
}
