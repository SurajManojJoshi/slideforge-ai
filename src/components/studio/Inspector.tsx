"use client";

import { TemplateStatus } from "./TemplateStatus";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CapabilityReport, LayoutId, SlideContent, ThemeOverrides } from "@/lib/types";
import type { ProjectBundle } from "@/lib/repo";
import { LAYOUTS, LAYOUT_GROUPS, LAYOUT_MAP } from "@/lib/layouts";
import { describeLayoutGap, recommendLayouts } from "@/lib/layout-intelligence";
import { THEMES } from "@/lib/themes";
import { TEMPLATE_MAP } from "@/lib/templates";
import { ContentEditor } from "@/components/studio/ContentEditor";
import { KnowledgePanel } from "@/components/studio/KnowledgePanel";
import { VisualPanel } from "@/components/studio/VisualPanel";
import { MatrixPanel } from "@/components/studio/MatrixPanel";
import type { DeckMatrix } from "@/lib/pptx/matrix";
import { AssetsPanel } from "@/components/studio/AssetsPanel";
import { EDIT_COMMANDS } from "@/lib/editor-commands";
import { apiFetch, formatBytes, timeAgo } from "@/lib/client-api";
import { Icon, type IconName } from "@/components/icons";

export type InspectorTab = "content" | "design" | "assets" | "knowledge" | "visual" | "quality" | "history";

const panelClass = "rounded-[24px] border border-[rgba(183,198,194,0.22)] bg-[rgba(255,255,255,0.045)] p-3";
const labelClass = "mb-1 block text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#b7c6c2]";
const inputClass =
  "w-full rounded-[16px] border border-[rgba(183,198,194,0.3)] bg-[rgba(0,0,0,0.28)] px-2.5 py-1.5 text-[12.5px] text-[#eeebe3] focus:border-[#ca0013] focus:outline-none";

export function Inspector({
  project,
  selectedSlide,
  capabilities,
  tab,
  setTab,
  busy,
  onPatchSlide,
  onRegenerateSlide,
  onThemeChange,
  onThemeOverride,
  onLayoutChange,
  onValidate,
  onUpload,
  onProjectReload,
  onEditSlide,
  editorBusy,
  onSelectSlide,
  onPatchSlideRaw,
}: {
  project: ProjectBundle;
  selectedSlide: ProjectBundle["slides"][number] | null;
  capabilities: CapabilityReport | null;
  tab: InspectorTab;
  setTab: (tab: InspectorTab) => void;
  busy: boolean;
  onPatchSlide: (content: SlideContent, extra?: { title?: string; notes?: string }) => void;
  onRegenerateSlide: () => void;
  onThemeChange: (themeId: string) => void;
  onThemeOverride: (overrides: ThemeOverrides) => void;
  onLayoutChange: (layout: LayoutId) => void;
  onValidate: () => void;
  onUpload: (files: FileList) => void;
  onProjectReload: (project: ProjectBundle) => void;
  onEditSlide: (command: string, scope: "slide" | "selected" | "all", instruction?: string) => void;
  editorBusy: boolean;
  onSelectSlide: (slideId: string) => void;
  onPatchSlideRaw: (content: SlideContent) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [themeFilter, setThemeFilter] = useState("");
  const [versions, setVersions] = useState<{ id: string; label: string; slideCount: number; createdAt: string; action: string }[]>([]);
  const [brands, setBrands] = useState<{ id: string; name: string; description: string; themeId: string; logoText: string }[]>([]);
  const [brandName, setBrandName] = useState("");
  const [historyBusy, setHistoryBusy] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const loadBrands = useCallback(async () => {
    try {
      const response = await apiFetch<{ brands: typeof brands }>("/api/brands");
      setBrands(response.brands);
    } catch {
      /* brands are non-critical */
    }
  }, []);

  // Tab-specific loading: fetch when the History / Design tab opens (or the project changes).
  // State is set from promise callbacks and stale responses are ignored.
  useEffect(() => {
    let cancelled = false;
    if (tab === "history") {
      apiFetch<{ versions: typeof versions }>(`/api/projects/${project.id}/versions`)
        .then((response) => {
          if (!cancelled) setVersions(response.versions);
        })
        .catch(() => {
          /* history is non-critical */
        });
    }
    if (tab === "design") {
      apiFetch<{ brands: typeof brands }>("/api/brands")
        .then((response) => {
          if (!cancelled) setBrands(response.brands);
        })
        .catch(() => {
          /* brands are non-critical */
        });
    }
    return () => {
      cancelled = true;
    };
  }, [tab, project.id]);

  const snapshot = async (label?: string) => {
    setHistoryBusy("snapshot");
    setHistoryError(null);
    try {
      const response = await apiFetch<{ versions: typeof versions }>(`/api/projects/${project.id}/versions`, {
        method: "POST",
        body: JSON.stringify(label ? { label } : {}),
      });
      setVersions(response.versions);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "Snapshot failed");
    } finally {
      setHistoryBusy(null);
    }
  };

  const restore = async (versionId: string) => {
    setHistoryBusy(versionId);
    setHistoryError(null);
    try {
      const response = await apiFetch<{ project: ProjectBundle; restored: number; versions: typeof versions }>(
        `/api/projects/${project.id}/versions`,
        { method: "POST", body: JSON.stringify({ action: "restore", versionId }) },
      );
      setVersions(response.versions);
      onProjectReload(response.project);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "Restore failed");
    } finally {
      setHistoryBusy(null);
    }
  };

  const saveBrand = async () => {
    setHistoryBusy("brand");
    setHistoryError(null);
    try {
      await apiFetch("/api/brands", {
        method: "POST",
        body: JSON.stringify({
          name: brandName.trim() || `${project.theme.name} kit`,
          description: `${project.theme.mood} · saved from ${project.title.slice(0, 60)}`,
          themeId: project.themeId,
          overrides: project.themeOverrides,
        }),
      });
      setBrandName("");
      await loadBrands();
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "Could not save brand");
    } finally {
      setHistoryBusy(null);
    }
  };

  const applyBrand = async (brandId: string) => {
    setHistoryBusy(brandId);
    setHistoryError(null);
    try {
      const response = await apiFetch<{ project: ProjectBundle }>(`/api/brands/${brandId}`, {
        method: "POST",
        body: JSON.stringify({ projectId: project.id }),
      });
      onProjectReload(response.project);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "Could not apply brand");
    } finally {
      setHistoryBusy(null);
    }
  };
  const overrides = (project.themeOverrides ?? {}) as ThemeOverrides;
  const validation = project.validation as
    | {
        score: number;
        issues: { id?: string; code: string; severity: string; message: string; fix?: string; slideIndex?: number; resolved?: boolean }[];
        repaired: number;
        integrity?: { ok: boolean; slideCount: number; bytes: number; problems: string[] };
        renderer?: { available: boolean; name: string; detail: string };
        matrix?: DeckMatrix;
      }
    | null;

  // Line icon + short label; the tooltip says what each tab holds. "Visual" checks now live inside "Check".
  const tabs: { id: InspectorTab; label: string; icon: IconName; tip: string }[] = [
    { id: "content", label: "Edit", icon: "pencil", tip: "Change the text on this slide" },
    { id: "design", label: "Design", icon: "palette", tip: "Style, colours, fonts and layout" },
    { id: "assets", label: "Media", icon: "image", tip: "Pictures and diagrams" },
    { id: "knowledge", label: "Sources", icon: "book", tip: "Documents and research this deck uses" },
    { id: "quality", label: "Check", icon: "check", tip: "Find and fix problems on your slides" },
    { id: "history", label: "History", icon: "clock", tip: "Go back to an earlier version" },
  ];
  const activeTab: InspectorTab = tab === "visual" ? "quality" : tab;

  return (
    <aside className="flex h-full min-h-0 w-full flex-col">
      <div className="grid shrink-0 grid-cols-6 border-b border-[rgba(183,198,194,0.26)] px-1" role="tablist" aria-label="Slide tools">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={activeTab === item.id}
            onClick={() => setTab(item.id)}
            title={item.tip}
            className={`flex min-w-0 flex-col items-center gap-0.5 px-0.5 pb-2 pt-3 text-[10.5px] font-extrabold transition ${
              activeTab === item.id ? "border-b-2 border-[#ca0013] text-[#ffffff]" : "border-b-2 border-transparent text-[#9aa8a2] hover:text-[#c8cfd8]"
            }`}
          >
            <Icon name={item.icon} size={17} strokeWidth={1.8} />
            <span className="w-full truncate text-center">{item.label}</span>
          </button>
        ))}
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
        {tab === "content" &&
          (selectedSlide ? (
            <div className="space-y-3">
              <div className={panelClass}>
                <div className="flex items-center justify-between">
                  <span className={labelClass}>AI slide editor</span>
                  <span className="text-[9px] font-bold uppercase tracking-[0.08em] text-[#8a978f]">{editorBusy ? "working…" : "ready"}</span>
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  {EDIT_COMMANDS.map((command) => (
                    <button
                      key={command.id}
                      type="button"
                      disabled={editorBusy}
                      data-tip={command.detail}
                      aria-label={`${command.label}: ${command.detail}`}
                      onClick={() => onEditSlide(command.id, "slide")}
                      className="sf-tip sf-tip-below rounded-[12px] border border-[rgba(183,198,194,0.3)] bg-[#12161c] px-1.5 py-1.5 text-left text-[10.5px] font-bold text-[#d3ddd7] transition hover:border-[#ca0013] hover:text-white disabled:opacity-40"
                    >
                      {command.label}
                    </button>
                  ))}
                </div>
                <input
                  className="mt-2 w-full rounded-[12px] border border-[rgba(183,198,194,0.3)] bg-[#12161c] px-2 py-1.5 text-[11px] font-semibold text-[#eeebe3] placeholder:text-[#8a978f] focus:border-[#ca0013] focus:outline-none"
                  placeholder="Or describe the change, then press Enter…"
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && event.currentTarget.value.trim()) {
                      onEditSlide("professional", "slide", event.currentTarget.value.trim());
                      event.currentTarget.value = "";
                    }
                  }}
                />
                <div className="mt-1.5 flex gap-1.5">
                  <button type="button" disabled={editorBusy} onClick={() => onEditSlide("shorten", "selected")} className="flex-1 rounded-full border border-[rgba(183,198,194,0.3)] px-1.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.06em] text-[#b7c6c2] disabled:opacity-40">
                    Selected slides
                  </button>
                  <button type="button" disabled={editorBusy} onClick={() => onEditSlide("professional", "all")} className="flex-1 rounded-full border border-[rgba(183,198,194,0.3)] px-1.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.06em] text-[#b7c6c2] disabled:opacity-40">
                    Whole deck
                  </button>
                </div>
                <p className="mt-1.5 text-[9.5px] font-semibold leading-snug text-[#8a978f]">
                  Commands apply to this slide by default. Other slides are never rewritten silently.
                </p>
              </div>
              <ContentEditor slide={selectedSlide} onPatch={onPatchSlide} onRegenerate={onRegenerateSlide} busy={busy} />
            </div>
          ) : (
            <p className="text-[12px] text-[#9aa8a2]">Select a slide to edit its content.</p>
          ))}

        {tab === "assets" && <AssetsPanel project={project} slide={selectedSlide} onPatchSlide={onPatchSlideRaw} onReload={onProjectReload} />}

        {tab === "knowledge" && <KnowledgePanel project={project} onProject={onProjectReload} />}

        {tab === "design" && (
          <div className="space-y-3">
            <div className={panelClass}>
              <label className={labelClass}>Slide layout</label>
              <select className={inputClass} value={selectedSlide?.layout ?? "bullets"} onChange={(event) => onLayoutChange(event.target.value as LayoutId)} disabled={!selectedSlide}>
                {LAYOUT_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.ids.map((id) => (
                      <option key={id} value={id}>
                        {LAYOUT_MAP[id].label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              {selectedSlide && (
                <p className="mt-1.5 text-[10.5px] leading-relaxed text-[#9aa8a2]">
                  {LAYOUT_MAP[selectedSlide.layout]?.purpose}
                </p>
              )}
              {selectedSlide && (() => {
                // Content-aware guidance (lib/layout-intelligence): warn when this layout would render empty,
                // and offer layouts that genuinely fit the slide's text. Purely advisory — nothing changes until clicked.
                const gap = describeLayoutGap(selectedSlide.layout, selectedSlide.content);
                const picks = recommendLayouts(selectedSlide.content, selectedSlide.layout, 3);
                return (
                  <>
                    {gap && (
                      <p className="mt-2 rounded-xl border border-[rgba(255,196,120,0.35)] px-2 py-1.5 text-[10.5px] leading-relaxed text-[#f3d3a4]">
                        {gap} The slide will look empty until that content is added.
                      </p>
                    )}
                    {picks.length > 0 && (
                      <div className="mt-2">
                        <span className={labelClass}>Suggested for this content</span>
                        <div className="flex flex-wrap gap-1.5">
                          {picks.map((pick) => (
                            <button
                              key={pick.layout}
                              type="button"
                              title={pick.reason + (pick.needsInput ? " (needs a little editing afterwards)" : "")}
                              onClick={() => onLayoutChange(pick.layout)}
                              className="rounded-full border border-[rgba(183,198,194,0.3)] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.06em] text-[#b7c6c2]"
                            >
                              {LAYOUT_MAP[pick.layout].label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
              <p className="mt-2 text-[10px] text-[#8a978f]">{LAYOUTS.length} layout archetypes available in the registry.</p>
            </div>

            <div className={panelClass}>
              <div className="flex items-center justify-between">
                <label className={labelClass}>Look &amp; style ({THEMES.length})</label>
                <a href={`/templates?projectId=${project.id}`} target="_blank" rel="noreferrer" className="text-[9.5px] uppercase tracking-wider text-[#ca0013] hover:text-[#ff8a96]">
                  Browse gallery →
                </a>
              </div>
              <TemplateStatus project={project} onReload={onProjectReload} />
              <input
                className={`${inputClass} mb-1.5`}
                placeholder="Filter systems…"
                value={themeFilter}
                onChange={(event) => setThemeFilter(event.target.value)}
              />
              <div className="scroll-thin grid max-h-[240px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
                {THEMES.filter((theme) => {
                  const meta = TEMPLATE_MAP[theme.id];
                  const haystack = `${theme.name} ${meta?.category ?? ""} ${(meta?.tags ?? []).join(" ")} ${theme.mood}`.toLowerCase();
                  return haystack.includes(themeFilter.trim().toLowerCase());
                }).map((theme) => (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => onThemeChange(theme.id)}
                    className={`rounded-[16px] border p-1.5 text-left transition ${
                      project.themeId === theme.id ? "border-[#ca0013] bg-[rgba(202,0,19,0.18)]" : "border-[rgba(183,198,194,0.24)] hover:border-[#4a5563]"
                    }`}
                  >
                    <div className="mb-1 flex gap-1">
                      {[theme.colors.bg, theme.colors.ink, theme.colors.accent].map((color) => (
                        <span key={color} className="h-3 w-3 rounded-sm border border-white/10" style={{ background: color }} />
                      ))}
                    </div>
                    <span className="block text-[10.5px] font-medium leading-tight text-[#d6dbe2]">{theme.name}</span>
                    <span className="block text-[9px] text-[#8a978f]">{theme.mode}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className={panelClass}>
              <label className={labelClass}>Theme tokens (live)</label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["primary", "Primary", overrides.primary ?? project.theme.colors.primary],
                    ["accent", "Accent", overrides.accent ?? project.theme.colors.accent],
                    ["background", "Background", overrides.background ?? project.theme.colors.bg],
                    ["ink", "Body ink", overrides.ink ?? project.theme.colors.ink],
                  ] as const
                ).map(([key, label, value]) => (
                  <div key={key}>
                    <label className="text-[9.5px] uppercase tracking-wider text-[#8a978f]">{label}</label>
                    <input
                      type="color"
                      value={value.startsWith("#") ? value : "#000000"}
                      onChange={(event) => onThemeOverride({ ...overrides, [key]: event.target.value })}
                      className="mt-0.5 h-7 w-full cursor-pointer rounded-full border border-[rgba(183,198,194,0.3)] bg-transparent"
                    />
                  </div>
                ))}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[9.5px] uppercase tracking-wider text-[#8a978f]">Heading font</label>
                  <select
                    className={`${inputClass} mt-0.5`}
                    value={overrides.headingFont ?? ""}
                    onChange={(event) => onThemeOverride({ ...overrides, headingFont: event.target.value || undefined })}
                  >
                    <option value="">Theme default</option>
                    <option value="Georgia, serif">Georgia Serif</option>
                    <option value="Inter, Arial, sans-serif">Inter Sans</option>
                    <option value="Helvetica Neue, Arial, sans-serif">Helvetica</option>
                  </select>
                </div>
                <div>
                  <label className="text-[9.5px] uppercase tracking-wider text-[#8a978f]">Body font</label>
                  <select
                    className={`${inputClass} mt-0.5`}
                    value={overrides.bodyFont ?? ""}
                    onChange={(event) => onThemeOverride({ ...overrides, bodyFont: event.target.value || undefined })}
                  >
                    <option value="">Theme default</option>
                    <option value="Inter, Arial, sans-serif">Inter Sans</option>
                    <option value="Georgia, serif">Georgia Serif</option>
                    <option value="Helvetica Neue, Arial, sans-serif">Helvetica</option>
                  </select>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[9.5px] uppercase tracking-wider text-[#8a978f]">Margin ({overrides.margin ?? project.theme.spacing.margin}px)</label>
                  <input
                    type="range"
                    min={30}
                    max={90}
                    value={overrides.margin ?? project.theme.spacing.margin}
                    onChange={(event) => onThemeOverride({ ...overrides, margin: Number(event.target.value) })}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="text-[9.5px] uppercase tracking-wider text-[#8a978f]">Radius ({overrides.radius ?? project.theme.spacing.radius}px)</label>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    value={overrides.radius ?? project.theme.spacing.radius}
                    onChange={(event) => onThemeOverride({ ...overrides, radius: Number(event.target.value) })}
                    className="w-full"
                  />
                </div>
              </div>
              <label className="mt-2 flex items-center gap-2 text-[11px] text-[#d3ddd7]">
                <input
                  type="checkbox"
                  checked={overrides.footer ?? project.theme.chrome.footer}
                  onChange={(event) => onThemeOverride({ ...overrides, footer: event.target.checked })}
                />
                Show footer + page numbers
              </label>
              <button
                type="button"
                onClick={() => onThemeOverride({})}
                className="mt-2 text-[10px] uppercase tracking-wider text-[#ca0013] hover:text-[#ff8a96]"
              >
                Reset overrides
              </button>
            </div>

            <div className={panelClass}>
              <label className={labelClass}>Brand kits ({brands.length})</label>
              <div className="flex gap-1.5">
                <input
                  className={inputClass}
                  placeholder="Name this kit"
                  value={brandName}
                  onChange={(event) => setBrandName(event.target.value)}
                />
                <button
                  type="button"
                  onClick={() => void saveBrand()}
                  disabled={historyBusy === "brand"}
                  className="shrink-0 rounded-full bg-[#ca0013] px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-white disabled:opacity-50"
                >
                  Save
                </button>
              </div>
              <p className="mt-1 text-[10px] text-[#8a978f]">Saves this deck&apos;s theme and token overrides for reuse.</p>
              {brands.length === 0 && <p className="mt-2 text-[10.5px] text-[#9aa8a2]">No saved kits yet.</p>}
              <ul className="mt-2 space-y-1">
                {brands.map((brand) => (
                  <li key={brand.id} className="flex items-center justify-between gap-1 rounded-full border border-[rgba(183,198,194,0.24)] px-1.5 py-1">
                    <span className="min-w-0">
                      <span className="block truncate text-[11px] text-[#d6dbe2]">{brand.name}</span>
                      <span className="block truncate text-[9px] uppercase tracking-wider text-[#8a978f]">{brand.themeId}</span>
                    </span>
                    <span className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => void applyBrand(brand.id)}
                        disabled={Boolean(historyBusy)}
                        className="rounded-full border border-[rgba(183,198,194,0.32)] px-1.5 py-0.5 text-[9.5px] uppercase tracking-wider text-[#d3ddd7] hover:border-[#ca0013] disabled:opacity-40"
                      >
                        Apply
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void apiFetch(`/api/brands/${brand.id}`, { method: "DELETE" }).then(loadBrands).catch(() => undefined);
                        }}
                        className="px-1 text-[10px] text-[#b7c6c2] hover:text-[#ffb3bd]"
                        title="Delete kit"
                      >
                        ✕
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
              {historyError && <p className="mt-1 text-[10px] text-[#ffb3bd]">{historyError}</p>}
            </div>
            <p className="px-1 text-[10.5px] leading-relaxed text-[#8a978f]">
              The same theme tokens drive both the browser preview and the native PowerPoint export, so exports match the canvas.
            </p>
          </div>
        )}



        {activeTab === "quality" && (
          <div className="space-y-3">
            <div className={panelClass}>
              <div className="flex items-center justify-between">
                <span className={labelClass}>Quality score</span>
                <span className="text-[20px] font-semibold text-[#ffffff]">{validation?.score ?? project.qualityScore ?? "—"}<span className="text-[11px] text-[#8a978f]">/100</span></span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#242b34]">
                <div className="h-full rounded-full bg-[#ca0013]" style={{ width: `${validation?.score ?? project.qualityScore ?? 0}%` }} />
              </div>
              <button
                type="button"
                onClick={onValidate}
                disabled={busy}
                className="mt-2 w-full rounded-[16px] bg-[#ca0013] px-2 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#a80010] disabled:opacity-50"
              >
                {busy ? "Checking…" : "Check and fix my slides"}
              </button>
              <p className="mt-1.5 text-[10px] leading-relaxed text-[#8a978f]">
                Finds text that doesn’t fit, crowded slides, hard-to-read colours and missing sources, and fixes only the slides that need it.
              </p>
            </div>

            <div className={panelClass}>
              <span className={labelClass}>Things to fix ({validation?.issues.filter((issue) => !issue.resolved).length ?? 0})</span>
              {(validation?.issues ?? []).length === 0 && <p className="text-[11px] text-[#9aa8a2]">Nothing to fix right now.</p>}
              <ul className="space-y-1.5">
                {(validation?.issues ?? []).slice(0, 14).map((issue, index) => (
                  <li key={`${issue.code}-${index}`} className="rounded-full border border-[rgba(183,198,194,0.24)] bg-[rgba(0,0,0,0.28)] p-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className={`h-1.5 w-1.5 rounded-full ${issue.severity === "critical" ? "bg-[#ffb3bd]" : issue.severity === "major" ? "bg-[#e0cba1]" : "bg-[#8a978f]"}`} />
                      <span className="text-[10px] font-semibold text-[#b7c6c2]">{issue.slideIndex ? `Slide ${issue.slideIndex}` : "Whole deck"}</span>
                    </div>
                    <p className="mt-1 text-[10.5px] leading-snug text-[#d3ddd7]">{issue.message}</p>
                    {issue.fix && <p className="mt-0.5 text-[10px] leading-snug text-[#8a978f]">How to fix: {issue.fix}</p>}
                  </li>
                ))}
              </ul>
            </div>

            <MatrixPanel matrix={validation?.matrix} slideIds={project.slides.map((slide) => slide.id)} onSelectSlide={onSelectSlide} />

            <VisualPanel project={project} onSelectSlide={onSelectSlide} />
          </div>
        )}

        {tab === "history" && (
          <div className="space-y-3">
            <div className={panelClass}>
              <div className="flex items-center justify-between">
                <span className={labelClass}>Saved versions ({versions.length})</span>
                <button
                  type="button"
                  onClick={() => void snapshot()}
                  disabled={Boolean(historyBusy)}
                  className="rounded-full border border-[rgba(183,198,194,0.32)] px-2 py-0.5 text-[9.5px] uppercase tracking-wider text-[#d3ddd7] hover:border-[#ca0013] disabled:opacity-50"
                >
                  {historyBusy === "snapshot" ? "Saving…" : "Save a version"}
                </button>
              </div>
              <p className="mt-1 text-[10px] leading-relaxed text-[#8a978f]">
                Go back to any saved version. Your current slides are saved first, so you can always undo a restore.
              </p>
              {versions.length === 0 && <p className="mt-2 text-[10.5px] text-[#9aa8a2]">No versions yet. One is saved automatically each time slides are written.</p>}
              <ul className="mt-2 space-y-1">
                {versions.map((version) => (
                  <li key={version.id} className="rounded-full border border-[rgba(183,198,194,0.24)] bg-[rgba(0,0,0,0.28)] p-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block truncate text-[11px] text-[#d6dbe2]">{version.label}</span>
                        <span className="block text-[9.5px] uppercase tracking-wider text-[#8a978f]">
                          {version.slideCount} slides · {version.action} · {timeAgo(version.createdAt)}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void restore(version.id)}
                        disabled={Boolean(historyBusy)}
                        className="shrink-0 rounded-full border border-[rgba(183,198,194,0.32)] px-1.5 py-0.5 text-[9.5px] uppercase tracking-wider text-[#d3ddd7] hover:border-[#ca0013] disabled:opacity-40"
                      >
                        {historyBusy === version.id ? "…" : "Restore"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {historyError && <p className="mt-1.5 text-[10px] text-[#ffb3bd]">{historyError}</p>}
            </div>
            <div className={panelClass}>
              <span className={labelClass}>Edit log</span>
              <ul className="space-y-1">
                {project.revisions.map((revision) => (
                  <li key={revision.id} className="text-[10.5px] leading-snug text-[#b7c6c2]">
                    <span className="text-[#d6dbe2]">{revision.action}</span>
                    <span className="ml-1 text-[#8a978f]">{timeAgo(revision.createdAt)}</span>
                    <p className="text-[10px] text-[#9aa8a2]">{revision.summary}</p>
                  </li>
                ))}
                {project.revisions.length === 0 && <li className="text-[10.5px] text-[#9aa8a2]">No edits recorded yet.</li>}
              </ul>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
