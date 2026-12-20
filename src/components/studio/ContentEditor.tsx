"use client";

import type { ProjectBundle, SlideBundle } from "@/lib/repo";
import type { ChartSpec, SlideContent } from "@/lib/types";
import { LAYOUT_MAP } from "@/lib/layouts";
import { listToText, textToList } from "@/lib/client-api";

const fieldClass =
  "w-full rounded-[16px] border border-[rgba(183,198,194,0.3)] bg-[rgba(0,0,0,0.28)] px-2.5 py-1.5 text-[12.5px] text-[#eeebe3] placeholder:text-[#8a978f] focus:border-[#ca0013] focus:outline-none";
const labelClass = "mb-1 block text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#b7c6c2]";
const sectionClass = "rounded-[24px] border border-[rgba(183,198,194,0.22)] bg-[rgba(255,255,255,0.045)] p-3";

type Slide = ProjectBundle["slides"][number];

function parseRows(value: string): string[][] {
  return textToList(value).map((line) => line.split(/\s*\|\s*|\s*,\s*/).map((cell) => cell.trim()));
}

export function ContentEditor({
  slide,
  onPatch,
  onRegenerate,
  busy,
}: {
  slide: Slide;
  onPatch: (content: SlideContent, extra?: { title?: string; notes?: string }) => void;
  onRegenerate: () => void;
  busy: boolean;
}) {
  const content = slide.content;
  const update = (patch: Partial<SlideContent>) => onPatch({ ...content, ...patch });
  const updateChart = (patch: Partial<ChartSpec>) => update({ chart: { ...(content.chart ?? { type: "bar", data: [] }), ...patch } });

  const listEditor = (
    key: "bullets",
    label: string,
    placeholder: string,
  ) => (
    <div>
      <label className={labelClass}>{label}</label>
      <textarea
        className={`${fieldClass} min-h-[92px] leading-relaxed`}
        value={listToText(content[key])}
        placeholder={placeholder}
        onChange={(event) => update({ [key]: textToList(event.target.value) } as Partial<SlideContent>)}
      />
      <p className="mt-1 text-[10px] text-[#8a978f]">One point per line. Keep each under 26 words.</p>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className={sectionClass}>
        <div className="mb-2 flex items-center justify-between">
          <span className="mono-label text-[#ca0013]">{LAYOUT_MAP[slide.layout]?.label ?? "Custom"}</span>
          <button
            type="button"
            onClick={onRegenerate}
            disabled={busy}
            className="rounded-full border border-[rgba(183,198,194,0.32)] px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#d3ddd7] transition hover:border-[#ca0013] hover:text-white disabled:opacity-50"
          >
            {busy ? "Working…" : "Regenerate"}
          </button>
        </div>
        <label className={labelClass}>Slide title</label>
        <textarea
          className={`${fieldClass} min-h-[54px] font-medium`}
          value={content.title}
          onChange={(event) => onPatch({ ...content, title: event.target.value }, { title: event.target.value })}
        />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div>
            <label className={labelClass}>Eyebrow</label>
            <input
              className={fieldClass}
              value={content.eyebrow ?? slide.eyebrow ?? ""}
              onChange={(event) => update({ eyebrow: event.target.value })}
            />
          </div>
          <div>
            <label className={labelClass}>Slide purpose</label>
            <input className={fieldClass} value={slide.purpose ?? ""} readOnly title="Purpose is assigned by the narrative architect" />
          </div>
        </div>
      </div>

      {["title", "section", "image-focus", "qa"].includes(slide.layout) && (
        <div className={sectionClass}>
          <label className={labelClass}>Subtitle</label>
          <textarea className={`${fieldClass} min-h-[46px]`} value={content.subtitle ?? ""} onChange={(event) => update({ subtitle: event.target.value })} />
          <label className={`${labelClass} mt-2`}>Supporting statement</label>
          <textarea className={`${fieldClass} min-h-[60px]`} value={content.body ?? ""} onChange={(event) => update({ body: event.target.value })} />
        </div>
      )}

      {slide.layout === "bullets" && (
        <div className={sectionClass}>
          <label className={labelClass}>Thesis paragraph</label>
          <textarea className={`${fieldClass} mb-2 min-h-[64px]`} value={content.body ?? ""} onChange={(event) => update({ body: event.target.value })} />
          {listEditor("bullets", "Supporting points", "One per line")}
        </div>
      )}

      {(slide.layout === "two-column" || slide.layout === "problem-solution" || slide.layout === "agenda") && (
        <div className={sectionClass}>
          <div className="mb-2 flex items-center justify-between">
            <span className={labelClass}>{slide.layout === "agenda" ? "Agenda groups" : "Columns"}</span>
            <button
              type="button"
              className="text-[10px] uppercase tracking-wider text-[#ca0013]"
              onClick={() =>
                update({
                  columns: [...(content.columns ?? []), { title: "New column", body: "", points: ["First point"] }].slice(0, 4),
                })
              }
            >
              + Add
            </button>
          </div>
          <div className="space-y-2">
            {(content.columns ?? []).map((column, index) => (
              <div key={index} className="rounded-full border border-[rgba(183,198,194,0.24)] p-2">
                <input
                  className={fieldClass}
                  value={column.title}
                  onChange={(event) => {
                    const columns = [...(content.columns ?? [])];
                    columns[index] = { ...column, title: event.target.value };
                    update({ columns });
                  }}
                />
                <textarea
                  className={`${fieldClass} mt-1.5 min-h-[64px]`}
                  placeholder="One point per line"
                  value={listToText(column.points)}
                  onChange={(event) => {
                    const columns = [...(content.columns ?? [])];
                    columns[index] = { ...column, points: textToList(event.target.value) };
                    update({ columns });
                  }}
                />
                <button
                  type="button"
                  className="mt-1 text-[10px] text-[#b7c6c2] hover:text-[#ff8a96]"
                  onClick={() => update({ columns: (content.columns ?? []).filter((_, i) => i !== index) })}
                >
                  Remove column
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {(slide.layout === "cards" || slide.layout === "conclusion" || slide.layout === "product-showcase") && (
        <div className={sectionClass}>
          <div className="mb-2 flex items-center justify-between">
            <span className={labelClass}>Cards</span>
            <button
              type="button"
              className="text-[10px] uppercase tracking-wider text-[#ca0013]"
              onClick={() => update({ cards: [...(content.cards ?? []), { title: "New card", body: "Describe the idea" }].slice(0, 4) })}
            >
              + Add
            </button>
          </div>
          <div className="space-y-2">
            {(content.cards ?? []).map((card, index) => (
              <div key={index} className="rounded-full border border-[rgba(183,198,194,0.24)] p-2">
                <div className="flex gap-1.5">
                  <input
                    className={`${fieldClass} w-12 text-center`}
                    value={card.icon ?? String(index + 1)}
                    onChange={(event) => {
                      const cards = [...(content.cards ?? [])];
                      cards[index] = { ...card, icon: event.target.value };
                      update({ cards });
                    }}
                  />
                  <input
                    className={fieldClass}
                    value={card.title}
                    onChange={(event) => {
                      const cards = [...(content.cards ?? [])];
                      cards[index] = { ...card, title: event.target.value };
                      update({ cards });
                    }}
                  />
                </div>
                <textarea
                  className={`${fieldClass} mt-1.5 min-h-[52px]`}
                  value={card.body}
                  onChange={(event) => {
                    const cards = [...(content.cards ?? [])];
                    cards[index] = { ...card, body: event.target.value };
                    update({ cards });
                  }}
                />
                <input
                  className={`${fieldClass} mt-1.5`}
                  placeholder="Signal or metric (optional)"
                  value={card.metric ?? ""}
                  onChange={(event) => {
                    const cards = [...(content.cards ?? [])];
                    cards[index] = { ...card, metric: event.target.value };
                    update({ cards });
                  }}
                />
                <button
                  type="button"
                  className="mt-1 text-[10px] text-[#b7c6c2] hover:text-[#ff8a96]"
                  onClick={() => update({ cards: (content.cards ?? []).filter((_, i) => i !== index) })}
                >
                  Remove card
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {slide.layout === "timeline" && (
        <div className={sectionClass}>
          <span className={labelClass}>Phases</span>
          <div className="space-y-2">
            {(content.timeline ?? []).map((item, index) => (
              <div key={index} className="rounded-full border border-[rgba(183,198,194,0.24)] p-2">
                <div className="flex gap-1.5">
                  <input
                    className={`${fieldClass} w-24`}
                    value={item.period}
                    onChange={(event) => {
                      const timeline = [...(content.timeline ?? [])];
                      timeline[index] = { ...item, period: event.target.value };
                      update({ timeline });
                    }}
                  />
                  <input
                    className={fieldClass}
                    value={item.title}
                    onChange={(event) => {
                      const timeline = [...(content.timeline ?? [])];
                      timeline[index] = { ...item, title: event.target.value };
                      update({ timeline });
                    }}
                  />
                </div>
                <textarea
                  className={`${fieldClass} mt-1.5 min-h-[44px]`}
                  value={item.detail ?? ""}
                  onChange={(event) => {
                    const timeline = [...(content.timeline ?? [])];
                    timeline[index] = { ...item, detail: event.target.value };
                    update({ timeline });
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {slide.layout === "process" && (
        <div className={sectionClass}>
          <span className={labelClass}>Process steps (max 5)</span>
          <div className="space-y-2">
            {(content.steps ?? []).map((step, index) => (
              <div key={index} className="rounded-full border border-[rgba(183,198,194,0.24)] p-2">
                <input
                  className={fieldClass}
                  value={step.title}
                  onChange={(event) => {
                    const steps = [...(content.steps ?? [])];
                    steps[index] = { ...step, title: event.target.value };
                    update({ steps });
                  }}
                />
                <textarea
                  className={`${fieldClass} mt-1.5 min-h-[44px]`}
                  value={step.detail ?? ""}
                  onChange={(event) => {
                    const steps = [...(content.steps ?? [])];
                    steps[index] = { ...step, detail: event.target.value };
                    update({ steps });
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {slide.layout === "table" && content.table && (
        <div className={sectionClass}>
          <label className={labelClass}>Headers (comma separated)</label>
          <input
            className={fieldClass}
            value={content.table.headers.join(", ")}
            onChange={(event) => update({ table: { ...content.table!, headers: parseRows(event.target.value)[0] ?? [] } })}
          />
          <label className={`${labelClass} mt-2`}>Rows (one per line, cells comma separated)</label>
          <textarea
            className={`${fieldClass} min-h-[110px] font-mono text-[11px]`}
            value={content.table.rows.map((row) => row.join(", ")).join("\n")}
            onChange={(event) => update({ table: { ...content.table!, rows: parseRows(event.target.value) } })}
          />
          <label className={`${labelClass} mt-2`}>Caption</label>
          <input
            className={fieldClass}
            value={content.table.caption ?? ""}
            onChange={(event) => update({ table: { ...content.table!, caption: event.target.value } })}
          />
        </div>
      )}

      {slide.layout === "chart" && content.chart && (
        <div className={sectionClass}>
          <div className="mb-2 grid grid-cols-2 gap-2">
            <div>
              <label className={labelClass}>Chart type</label>
              <select className={fieldClass} value={content.chart.type} onChange={(event) => updateChart({ type: event.target.value as ChartSpec["type"] })}>
                {["bar", "line", "area", "pie", "donut"].map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Units</label>
              <input className={fieldClass} value={content.chart.unit ?? ""} onChange={(event) => updateChart({ unit: event.target.value })} />
            </div>
          </div>
          <label className={labelClass}>Data (label, value per line)</label>
          <textarea
            className={`${fieldClass} min-h-[96px] font-mono text-[11px]`}
            value={content.chart.data.map((point) => `${point.label}, ${point.value}`).join("\n")}
            onChange={(event) =>
              updateChart({
                data: textToList(event.target.value)
                  .map((line) => {
                    const [label, value] = line.split(/\s*,\s*/);
                    return { label: label ?? "", value: Number(value) };
                  })
                  .filter((point) => point.label && Number.isFinite(point.value)),
              })
            }
          />
          <p className="mt-1 text-[10px] text-[#8a978f]">
            {content.chart.origin === "source" ? "Source data — values are preserved exactly as extracted." : "Illustrative data — mark the caption accordingly."}
          </p>
          <label className={`${labelClass} mt-2`}>Caption</label>
          <input className={fieldClass} value={content.chart.caption ?? ""} onChange={(event) => updateChart({ caption: event.target.value })} />
        </div>
      )}

      {slide.layout === "kpi" && (
        <div className={sectionClass}>
          <span className={labelClass}>Metrics</span>
          <div className="space-y-2">
            {(content.metrics ?? []).map((metric, index) => (
              <div key={index} className="rounded-full border border-[rgba(183,198,194,0.24)] p-2">
                <input
                  className={fieldClass}
                  value={metric.label}
                  onChange={(event) => {
                    const metrics = [...(content.metrics ?? [])];
                    metrics[index] = { ...metric, label: event.target.value };
                    update({ metrics });
                  }}
                />
                <div className="mt-1.5 flex gap-1.5">
                  <input
                    className={fieldClass}
                    value={metric.value}
                    onChange={(event) => {
                      const metrics = [...(content.metrics ?? [])];
                      metrics[index] = { ...metric, value: event.target.value };
                      update({ metrics });
                    }}
                  />
                  <input
                    className={fieldClass}
                    placeholder="note"
                    value={metric.note ?? ""}
                    onChange={(event) => {
                      const metrics = [...(content.metrics ?? [])];
                      metrics[index] = { ...metric, note: event.target.value };
                      update({ metrics });
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {slide.layout === "research-findings" && (
        <div className={sectionClass}>
          <span className={labelClass}>Findings with evidence locators</span>
          <div className="space-y-2">
            {(content.findings ?? []).map((finding, index) => (
              <div key={index} className="rounded-full border border-[rgba(183,198,194,0.24)] p-2">
                <textarea
                  className={`${fieldClass} min-h-[52px]`}
                  value={finding.finding}
                  onChange={(event) => {
                    const findings = [...(content.findings ?? [])];
                    findings[index] = { ...finding, finding: event.target.value };
                    update({ findings });
                  }}
                />
                <div className="mt-1.5 flex gap-1.5">
                  <input
                    className={fieldClass}
                    placeholder="locator"
                    value={finding.evidence ?? ""}
                    onChange={(event) => {
                      const findings = [...(content.findings ?? [])];
                      findings[index] = { ...finding, evidence: event.target.value };
                      update({ findings });
                    }}
                  />
                  <select
                    className={`${fieldClass} w-24`}
                    aria-label="Confidence"
                    value={finding.confidence ?? ""}
                    onChange={(event) => {
                      const findings = [...(content.findings ?? [])];
                      findings[index] = { ...finding, confidence: (event.target.value || undefined) as "high" | "medium" | "low" | undefined };
                      update({ findings });
                    }}
                  >
                    <option value="">none</option>
                    <option value="high">high</option>
                    <option value="medium">medium</option>
                    <option value="low">low</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {slide.layout === "quote" && (
        <div className={sectionClass}>
          <label className={labelClass}>Quotation</label>
          <textarea
            className={`${fieldClass} min-h-[80px]`}
            value={content.quote?.text ?? ""}
            onChange={(event) => update({ quote: { text: event.target.value, attribution: content.quote?.attribution } })}
          />
          <label className={`${labelClass} mt-2`}>Attribution (only if real)</label>
          <input
            className={fieldClass}
            value={content.quote?.attribution ?? ""}
            onChange={(event) => update({ quote: { text: content.quote?.text ?? "", attribution: event.target.value } })}
          />
        </div>
      )}

      {["architecture", "org-chart", "before-after", "case-study", "code", "math", "references", "image-focus"].includes(slide.layout) && (
        <details className={sectionClass}>
          <summary className={`${labelClass} cursor-pointer select-none`}>Advanced (for experts)</summary>
          <textarea
            className={`${fieldClass} min-h-[120px] font-mono text-[10.5px]`}
            defaultValue={JSON.stringify(
              {
                tiers: content.tiers,
                hierarchy: content.hierarchy,
                comparison: content.comparison,
                metrics: content.metrics,
                code: content.code,
                formula: content.formula,
                references: content.references,
                image: content.image,
              },
              null,
              1,
            )}
            onBlur={(event) => {
              try {
                const parsed = JSON.parse(event.target.value) as Partial<SlideContent>;
                onPatch({ ...content, ...parsed });
              } catch {
                event.currentTarget.style.borderColor = "#ffb3bd";
              }
            }}
          />
          <p className="mt-1 text-[10px] text-[#8a978f]">Changes apply when you click outside the box. If the text isn&apos;t valid, nothing changes.</p>
        </details>
      )}

      <div className={sectionClass}>
        <label className={labelClass}>Small print or source</label>
        <input className={fieldClass} value={content.footnote ?? ""} onChange={(event) => update({ footnote: event.target.value })} />
      </div>
    </div>
  );
}
