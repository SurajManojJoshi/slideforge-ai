"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { ProjectBundle } from "@/lib/repo";
import { SlideCanvas } from "@/components/SlideCanvas";
import { LAYOUT_MAP } from "@/lib/layouts";

export function PresentMode({ project }: { project: ProjectBundle }) {
  const [index, setIndex] = useState(0);
  const [showThumbs, setShowThumbs] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const shellRef = useRef<HTMLDivElement>(null);
  const total = project.slides.length;
  const slide = project.slides[index];

  const go = useCallback(
    (next: number) => setIndex(Math.min(Math.max(0, next), Math.max(0, total - 1))),
    [total],
  );

  useEffect(() => {
    const timer = setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight" || event.key === " " || event.key === "PageDown") {
        event.preventDefault();
        go(index + 1);
      }
      if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        go(index - 1);
      }
      if (event.key === "Home") go(0);
      if (event.key === "End") go(total - 1);
      if (event.key.toLowerCase() === "o") setShowThumbs((value) => !value);
      if (event.key.toLowerCase() === "f") {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void shellRef.current?.requestFullscreen?.();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [go, index, total]);

  const minutes = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const seconds = String(elapsed % 60).padStart(2, "0");

  return (
    <div ref={shellRef} className="flex h-screen flex-col bg-[#0e1410] lg:m-3 lg:h-[calc(100vh-24px)] lg:overflow-hidden lg:rounded-[40px] lg:border" style={{ borderColor: "rgba(183,198,194,0.35)" }}>
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#ca0013] text-[10px] font-bold text-white">SF</span>
          <span className="truncate text-[12px] text-[#c8cfd8]">{project.title}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => setShowThumbs((value) => !value)} className="rounded border border-white/15 px-2 py-1 text-[10px] uppercase tracking-wider text-[#c8cfd8]">
            Slides (O)
          </button>
          <a
            href={`/api/projects/${project.id}/export/${project.exports[0]?.id ?? ""}`}
            aria-disabled={!project.exports.length}
            onClick={(event) => {
              if (!project.exports.length) event.preventDefault();
            }}
            className="rounded border border-white/15 px-2 py-1 text-[10px] uppercase tracking-wider text-[#c8cfd8]"
          >
            {project.exports.length ? "PPTX" : "No export"}
          </a>
          <Link href={`/studio/${project.id}`} className="rounded-full bg-[#ca0013] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white">
            Studio
          </Link>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {showThumbs && (
          <aside className="scroll-thin w-[168px] shrink-0 overflow-y-auto border-r border-white/10 bg-[#131913] p-2">
            {project.slides.map((item, itemIndex) => (
              <button
                key={item.id}
                type="button"
                onClick={() => go(itemIndex)}
                className={`mb-1.5 block w-full overflow-hidden rounded border ${itemIndex === index ? "border-[#ca0013]" : "border-white/10 hover:border-white/30"}`}
              >
                <SlideCanvas slide={item} theme={project.theme} page={itemIndex + 1} total={total} deckTitle={project.title} />
              </button>
            ))}
          </aside>
        )}

        <main className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-4">
          <div className="w-full max-w-[1240px] overflow-hidden rounded shadow-[0_30px_100px_rgba(0,0,0,0.75)] ring-1 ring-white/10">
            {slide ? (
              <SlideCanvas slide={slide} theme={project.theme} page={index + 1} total={total} deckTitle={project.title} />
            ) : (
              <div className="grid aspect-video w-full place-items-center bg-[rgba(0,0,0,0.28)] text-[13px] text-[#b7c6c2]">This deck has no slides yet.</div>
            )}
          </div>

          <div className="flex w-full max-w-[1240px] items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => go(index - 1)} disabled={index === 0} className="rounded border border-white/15 px-3 py-1.5 text-[11px] text-[#c8cfd8] disabled:opacity-30">
                ←
              </button>
              <span className="text-[11px] text-[#b7c6c2]">
                {total ? index + 1 : 0} / {total} · {LAYOUT_MAP[slide?.layout ?? "bullets"]?.label ?? ""}
              </span>
              <button type="button" onClick={() => go(index + 1)} disabled={index >= total - 1} className="rounded border border-white/15 px-3 py-1.5 text-[11px] text-[#c8cfd8] disabled:opacity-30">
                →
              </button>
            </div>
            <div className="flex items-center gap-3 text-[10.5px] text-[#9aa8a2]">
              <span className="font-mono">{minutes}:{seconds}</span>
              <span>← → space · O slides · F fullscreen</span>
            </div>
          </div>

          <div className="h-0.5 w-full max-w-[1240px] overflow-hidden rounded bg-white/10">
            <div className="h-full bg-[#ca0013] transition-all" style={{ width: `${total ? ((index + 1) / total) * 100 : 0}%` }} />
          </div>

        </main>
      </div>
    </div>
  );
}
