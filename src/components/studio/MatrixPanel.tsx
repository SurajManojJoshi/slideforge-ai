"use client";

import type { DeckMatrix } from "@/lib/pptx/matrix";

const panelClass = "rounded-[24px] border border-[rgba(183,198,194,0.22)] bg-[rgba(255,255,255,0.045)] p-3";
const labelClass = "mb-1 block text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#b7c6c2]";

const cell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;

function downloadCsv(matrix: DeckMatrix) {
  const head = ["Slide", "Layout", "Headline", "Headline placement", "Content type", "Visual", "Images", "Fonts", "Font sizes (pt)", "Words", "Verdict", "Failed checks", "Fixed automatically"];
  const lines = matrix.rows.map((row) =>
    [
      row.slide,
      row.layout,
      row.headline,
      row.headlinePlacement,
      row.contentType,
      row.visual,
      row.images.map((image) => `${image.alt || "no description"} (${image.position})`).join("; "),
      row.fonts.join(", "),
      row.fontSizes ? `${row.fontSizes.min}-${row.fontSizes.max}` : "",
      row.words,
      row.pass ? "pass" : "attention",
      row.checks.filter((check) => !check.pass).map((check) => `${check.label}${check.detail ? `: ${check.detail}` : ""}`).join("; "),
      (row.fixed ?? []).join("; "),
    ].map(cell).join(","),
  );
  const blob = new Blob([[head.map(cell).join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "deck-matrix.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}

/** The verified deck matrix: what each slide of the exported file holds, and which checks it passed. */
export function MatrixPanel({ matrix, slideIds, onSelectSlide }: { matrix?: DeckMatrix | null; slideIds: string[]; onSelectSlide: (slideId: string) => void }) {
  if (!matrix) {
    return (
      <div className={panelClass}>
        <span className={labelClass}>Deck matrix</span>
        <p className="text-[11px] text-[#9aa8a2]">Export or check the deck to build its matrix.</p>
      </div>
    );
  }
  return (
    <div className={panelClass}>
      <div className="flex items-center justify-between gap-2">
        <span className={labelClass}>Deck matrix</span>
        <button type="button" onClick={() => downloadCsv(matrix)} className="rounded-full border border-[rgba(183,198,194,0.32)] px-2 py-0.5 text-[9.5px] font-semibold text-[#d3ddd7] hover:border-[#ca0013] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ca0013]">
          Download CSV
        </button>
      </div>
      <p className={`text-[12px] font-semibold ${matrix.verdict === "pass" ? "text-[#8ad4a8]" : "text-[#ffb3bd]"}`}>
        {matrix.passed}/{matrix.slides} slides pass · {matrix.verdict === "pass" ? "verified" : "needs attention"}
      </p>
      <p className="mt-1 text-[10.5px] leading-snug text-[#d3ddd7]">
        Fonts: {matrix.fonts.join(", ") || "none"} · Images: {matrix.images} · Layouts: {matrix.layouts.length}
      </p>
      {matrix.visuals.length > 0 && <p className="text-[10.5px] leading-snug text-[#d3ddd7]">Visuals: {matrix.visuals.join(" · ")}</p>}
      <ul className="mt-1.5 space-y-0.5">
        {matrix.deckChecks.map((check) => (
          <li key={check.id} className={`text-[10.5px] ${check.pass ? "text-[#9aa8a2]" : "text-[#ffb3bd]"}`}>
            {check.pass ? "✓" : "✗"} {check.label}
            {check.detail ? ` (${check.detail})` : ""}
          </li>
        ))}
      </ul>
      <ol className="mt-2 space-y-1.5">
        {matrix.rows.map((row) => {
          const failed = row.checks.filter((check) => !check.pass);
          return (
            <li key={row.slideId} className="rounded-[14px] border border-[rgba(183,198,194,0.24)] bg-[rgba(0,0,0,0.28)] p-1.5">
              <button
                type="button"
                onClick={() => slideIds.includes(row.slideId) && onSelectSlide(row.slideId)}
                className="flex w-full items-center justify-between gap-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ca0013]"
              >
                <span className="text-[10px] font-semibold text-[#b7c6c2]">
                  Slide {row.slide} · {row.layout}
                </span>
                <span className={`text-[10px] font-semibold ${row.pass ? "text-[#8ad4a8]" : "text-[#ffb3bd]"}`}>{row.pass ? "✓ pass" : `✗ ${failed.length} to fix`}</span>
              </button>
              <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-[10px] leading-snug">
                <dt className="text-[#8a978f]">Headline</dt>
                <dd className="text-[#d3ddd7]">
                  {row.headline || "—"} <span className="text-[#8a978f]">({row.headlinePlacement})</span>
                </dd>
                <dt className="text-[#8a978f]">Content</dt>
                <dd className="text-[#d3ddd7]">{row.contentType}</dd>
                <dt className="text-[#8a978f]">Visual</dt>
                <dd className="text-[#d3ddd7]">{row.visual}</dd>
                {row.images.length > 0 && (
                  <>
                    <dt className="text-[#8a978f]">Images</dt>
                    <dd className="text-[#d3ddd7]">{row.images.map((image) => `${image.alt || "no description"} (${image.position})`).join("; ")}</dd>
                  </>
                )}
                <dt className="text-[#8a978f]">Type</dt>
                <dd className="text-[#d3ddd7]">
                  {row.fonts.join(", ") || "—"}
                  {row.fontSizes ? `, ${row.fontSizes.min}–${row.fontSizes.max} pt` : ""} · {row.words} words
                </dd>
              </dl>
              {(row.fixed ?? []).length > 0 && (
                <ul className="mt-1">
                  {(row.fixed ?? []).map((action, index) => (
                    <li key={index} className="text-[10px] leading-snug text-[#8ad4a8]">
                      Fixed automatically: {action}
                    </li>
                  ))}
                </ul>
              )}
              {failed.length > 0 && (
                <ul className="mt-1">
                  {failed.map((check) => (
                    <li key={check.id} className="text-[10px] leading-snug text-[#ffb3bd]">
                      ✗ {check.label}
                      {check.detail ? `: ${check.detail}` : ""}
                    </li>
                  ))}
                </ul>
              )}
              <details className="mt-1">
                <summary className="cursor-pointer text-[9.5px] text-[#8a978f]">Positions ({row.positions.length})</summary>
                <ul className="mt-0.5 space-y-0.5">
                  {row.positions.map((shape, index) => (
                    <li key={index} className="text-[9.5px] leading-snug text-[#9aa8a2]">
                      {shape.kind} at x {shape.x}%, y {shape.y}%, {shape.w}×{shape.h}%{shape.text ? `: “${shape.text}”` : ""}
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
