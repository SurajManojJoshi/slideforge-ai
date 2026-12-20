"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { SlideCanvas } from "@/components/SlideCanvas";
import { apiFetch } from "@/lib/client-api";
import { THEMES } from "@/lib/themes";
import { EDITOR_SAMPLES } from "@/lib/template-samples";
import { templateTokens } from "@/lib/resolve-theme";
import type { ApplyReport } from "@/lib/template-report";
import type { TemplateSpecV1 } from "@/lib/template-spec";
import type { ProjectBundle } from "@/lib/repo";

type Summary = {
  id: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  baseThemeId: string | null;
  isDefault: boolean;
  currentVersion: number;
  updatedAt: string;
  spec: TemplateSpecV1 | null;
};
type Usage = { favourites: string[]; recents: string[] };
type AiResult = { name: string; description: string; spec: TemplateSpecV1; source: "model" | "fallback"; notes: string[] };
type Brand = { id: string; name: string };

const border = { borderColor: "rgba(183,198,194,0.5)" };
const lab = "mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-[#6d7a72]";
const small = { padding: "7px 11px", fontSize: 11 } as const;
const cover = EDITOR_SAMPLES[0];
const chartSample = EDITOR_SAMPLES.find((entry) => entry.id === "chart") ?? EDITOR_SAMPLES[1];

function Thumb({ summary }: { summary: Summary }) {
  if (!summary.spec) return <div className="flex aspect-video items-center justify-center bg-[#fdeaea] text-[11px] font-bold text-[#8f000e]">Needs repair</div>;
  const theme = templateTokens(summary.spec, { id: summary.id, name: summary.name });
  return <SlideCanvas slide={{ layout: cover.layout, title: summary.name, eyebrow: cover.content.eyebrow, content: { ...cover.content, title: summary.name } }} theme={theme} page={1} total={6} deckTitle={summary.name} />;
}

export function MyTemplates({ projectId }: { projectId?: string }) {
  const router = useRouter();
  const [templates, setTemplates] = useState<Summary[] | null>(null);
  const [usage, setUsage] = useState<Usage>({ favourites: [], recents: [] });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<"recent" | "name">("recent");
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [applyFor, setApplyFor] = useState<Summary | null>(null);

  const reload = async () => {
    const data = await apiFetch<{ templates: Summary[]; usage: Usage }>("/api/templates");
    setTemplates(data.templates);
    setUsage(data.usage);
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await apiFetch<{ templates: Summary[]; usage: Usage }>("/api/templates");
        if (!alive) return;
        setTemplates(data.templates);
        setUsage(data.usage);
      } catch (loadError) {
        if (alive) {
          setTemplates([]);
          setError(loadError instanceof Error ? loadError.message : "Could not load your templates");
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await action();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "That did not work");
    } finally {
      setBusy(null);
    }
  };

  const categories = useMemo(() => ["all", ...Array.from(new Set((templates ?? []).map((entry) => entry.category)))], [templates]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (templates ?? [])
      .filter((entry) => (category === "all" || entry.category === category) && (!favouritesOnly || usage.favourites.includes(entry.id)))
      .filter((entry) => !q || `${entry.name} ${entry.description} ${entry.tags.join(" ")} ${entry.category}`.toLowerCase().includes(q))
      .sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : +new Date(b.updatedAt) - +new Date(a.updatedAt)));
  }, [templates, query, category, sort, favouritesOnly, usage.favourites]);

  const create = (body: Record<string, unknown>, key: string) =>
    run(key, async () => {
      const response = await apiFetch<{ template: Summary }>("/api/templates", { method: "POST", body: JSON.stringify(body) });
      router.push(`/templates/${response.template.id}/edit`);
    });

  return (
    <section id="my-templates" aria-labelledby="my-templates-title" className="mx-auto w-full max-w-[1400px] px-3 pt-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-[#8f000e]">Custom</p>
          <h2 id="my-templates-title" className="text-[22px] font-extrabold tracking-tight">My templates</h2>
          <p className="max-w-[640px] text-[12px] font-semibold text-[#6d7a72]">
            Design your own, start from a built-in, a brand kit, or describe a look. Templates are shared across this workspace; there is no sign-in yet, so per-user privacy is not enforced.
          </p>
        </div>
        <button type="button" className="sf-btn sf-btn-primary" style={small} onClick={() => setCreateOpen((open) => !open)} aria-expanded={createOpen}>
          {createOpen ? "Close" : "New template"}
        </button>
      </div>

      {error && <p role="alert" className="mt-3 rounded-xl bg-[#fdeaea] px-3 py-2 text-[12px] font-semibold text-[#8f000e]">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-xl bg-[#eaf6ef] px-3 py-2 text-[12px] font-semibold text-[#1f6b46]">{notice}</p>}

      {createOpen && <CreatePanel busy={busy} onCreate={create} onError={setError} />}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="tpl-search">Search my templates</label>
        <input id="tpl-search" className="sf-input !w-auto min-w-[200px] flex-1" placeholder="Search name, tag or description" value={query} onChange={(event) => setQuery(event.target.value)} />
        <label className="sr-only" htmlFor="tpl-cat-filter">Category</label>
        <select id="tpl-cat-filter" className="sf-input !w-auto" value={category} onChange={(event) => setCategory(event.target.value)}>
          {categories.map((entry) => <option key={entry} value={entry}>{entry === "all" ? "All categories" : entry}</option>)}
        </select>
        <label className="sr-only" htmlFor="tpl-sort">Sort</label>
        <select id="tpl-sort" className="sf-input !w-auto" value={sort} onChange={(event) => setSort(event.target.value as "recent" | "name")}>
          <option value="recent">Recently edited</option>
          <option value="name">Name</option>
        </select>
        <label className="flex items-center gap-1.5 text-[12px] font-semibold"><input type="checkbox" checked={favouritesOnly} onChange={(event) => setFavouritesOnly(event.target.checked)} /> Favourites only</label>
      </div>

      {templates === null ? (
        <p className="mt-4 text-[12px] font-semibold text-[#6d7a72]">Loading your templates…</p>
      ) : visible.length === 0 ? (
        <p className="mt-4 rounded-2xl border bg-white p-4 text-[12px] font-semibold text-[#6d7a72]" style={border}>
          {templates.length === 0 ? "You have no custom templates yet. Use “New template” to create one." : "No templates match those filters."}
        </p>
      ) : (
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="My templates">
          {visible.map((entry) => {
            const favourite = usage.favourites.includes(entry.id);
            return (
              <li key={entry.id} className="overflow-hidden rounded-[20px] border bg-white" style={border}>
                <Thumb summary={entry} />
                <div className="space-y-2 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-extrabold">{entry.name}</p>
                      <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#8f000e]">Custom · v{entry.currentVersion}{entry.isDefault ? " · default for new decks" : ""}</p>
                    </div>
                    <button
                      type="button"
                      aria-pressed={favourite}
                      aria-label={favourite ? `Remove ${entry.name} from favourites` : `Add ${entry.name} to favourites`}
                      onClick={() => run(`fav-${entry.id}`, async () => { setUsage(await apiFetch<Usage>("/api/templates/usage", { method: "POST", body: JSON.stringify({ action: "favourite", key: entry.id, on: !favourite }) })); })}
                      className="text-[18px] leading-none"
                    >
                      {favourite ? "★" : "☆"}
                    </button>
                  </div>
                  {entry.description && <p className="line-clamp-2 text-[11.5px] font-medium text-[#4c5a52]">{entry.description}</p>}
                  {entry.tags.length > 0 && <p className="text-[10px] font-bold text-[#8a978f]">{entry.tags.map((tag) => `#${tag}`).join(" ")}</p>}
                  <div className="flex flex-wrap gap-1.5">
                    <Link href={`/templates/${entry.id}/edit`} className="sf-btn sf-btn-secondary" style={small}>Edit</Link>
                    <button type="button" className="sf-btn sf-btn-primary" style={small} disabled={!entry.spec} onClick={() => setApplyFor(entry)}>Apply to a deck…</button>
                    <button type="button" className="sf-btn sf-btn-secondary" style={small} disabled={busy !== null} onClick={() => run(`dup-${entry.id}`, async () => { await apiFetch("/api/templates/" + entry.id + "/duplicate", { method: "POST" }); await reload(); setNotice(`Duplicated “${entry.name}”.`); })}>Duplicate</button>
                    <button type="button" className="sf-btn sf-btn-secondary" style={small} disabled={busy !== null} onClick={() => run(`def-${entry.id}`, async () => { await apiFetch(`/api/templates/${entry.id}/default`, { method: "POST", body: JSON.stringify({ on: !entry.isDefault }) }); await reload(); })}>
                      {entry.isDefault ? "Unset default" : "Make default"}
                    </button>
                    <button
                      type="button"
                      className="sf-btn sf-btn-secondary"
                      style={small}
                      disabled={busy !== null}
                      onClick={() => {
                        if (!window.confirm(`Archive “${entry.name}”? Decks that already use it keep their own copy and are not changed.`)) return;
                        void run(`arch-${entry.id}`, async () => { await apiFetch(`/api/templates/${entry.id}`, { method: "DELETE" }); await reload(); setNotice(`Archived “${entry.name}”. Existing decks are unaffected.`); });
                      }}
                    >
                      Archive
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {applyFor && <ApplyDialog template={applyFor} fixedProjectId={projectId} onClose={() => setApplyFor(null)} onApplied={(id) => router.push(`/studio/${id}`)} />}
    </section>
  );
}

/* ── Create ─────────────────────────────────────────────────────────────────────── */

function CreatePanel({ busy, onCreate, onError }: { busy: string | null; onCreate: (body: Record<string, unknown>, key: string) => Promise<void>; onError: (message: string | null) => void }) {
  const [mode, setMode] = useState<"blank" | "builtin" | "brand" | "ai">("blank");
  const [themeId, setThemeId] = useState(THEMES[0].id);
  const [brands, setBrands] = useState<Brand[] | null>(null);
  const [brandId, setBrandId] = useState("");
  const [description, setDescription] = useState("");
  const [instruction, setInstruction] = useState("");
  const [ai, setAi] = useState<AiResult | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [name, setName] = useState("");

  const chooseMode = (next: typeof mode) => {
    setMode(next);
    if (next === "brand" && brands === null) {
      void apiFetch<{ brands: Brand[] }>("/api/brands").then((data) => { setBrands(data.brands); setBrandId(data.brands[0]?.id ?? ""); }).catch(() => setBrands([]));
    }
  };

  const callAi = async (body: Record<string, unknown>) => {
    setAiBusy(true);
    onError(null);
    try {
      const response = await apiFetch<{ result: AiResult }>("/api/templates/ai", { method: "POST", body: JSON.stringify(body) });
      setAi(response.result);
      setName((current) => current || response.result.name);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Could not generate a template");
    } finally {
      setAiBusy(false);
    }
  };

  const aiTheme = ai ? templateTokens(ai.spec, { id: "preview", name: ai.name }) : null;
  const modes = [["blank", "Blank"], ["builtin", "From a built-in"], ["brand", "From a brand kit"], ["ai", "Describe a look"]] as const;
  return (
    <div className="mt-4 rounded-[20px] border bg-white p-4" style={border}>
      <div role="tablist" aria-label="How to start" className="flex flex-wrap gap-1.5">
        {modes.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => chooseMode(id)} className={`rounded-full border px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.06em] ${mode === id ? "border-[#171e19] bg-[#171e19] text-white" : "bg-white text-[#39463f]"}`} style={mode === id ? undefined : border}>{label}</button>
        ))}
      </div>

      {mode === "blank" && (
        <div className="mt-3">
          <p className="text-[12px] font-semibold text-[#4c5a52]">Start from a clean, readable design and edit every token.</p>
          <button type="button" className="sf-btn sf-btn-primary mt-2" style={small} disabled={busy !== null} onClick={() => void onCreate({ from: "blank" }, "create")}>Create blank template</button>
        </div>
      )}
      {mode === "builtin" && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="min-w-[240px] flex-1">
            <label className={lab} htmlFor="tpl-builtin">Built-in template</label>
            <select id="tpl-builtin" className="sf-input" value={themeId} onChange={(event) => setThemeId(event.target.value)}>{THEMES.map((theme) => <option key={theme.id} value={theme.id}>{theme.name}</option>)}</select>
          </div>
          <button type="button" className="sf-btn sf-btn-primary" style={small} disabled={busy !== null} onClick={() => void onCreate({ from: "builtin", themeId }, "create")}>Copy and customise</button>
          <p className="w-full text-[10.5px] font-semibold text-[#8a978f]">The copy is independent; the built-in itself never changes.</p>
        </div>
      )}
      {mode === "brand" && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="min-w-[240px] flex-1">
            <label className={lab} htmlFor="tpl-brand">Brand kit</label>
            <select id="tpl-brand" className="sf-input" value={brandId} onChange={(event) => setBrandId(event.target.value)} disabled={!brands?.length}>
              {brands === null ? <option>Loading…</option> : brands.length === 0 ? <option>No brand kits yet</option> : brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
            </select>
          </div>
          <button type="button" className="sf-btn sf-btn-primary" style={small} disabled={busy !== null || !brandId} onClick={() => void onCreate({ from: "brand", brandId }, "create")}>Promote to template</button>
        </div>
      )}
      {mode === "ai" && (
        <div className="mt-3 space-y-3">
          <div>
            <label className={lab} htmlFor="tpl-ai">Describe the look</label>
            <textarea id="tpl-ai" className="sf-input" rows={2} maxLength={600} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="e.g. A calm, dark navy deck with a warm amber accent, modern and minimal" />
            <button type="button" className="sf-btn sf-btn-primary mt-2" style={small} disabled={aiBusy || description.trim().length < 3} onClick={() => void callAi({ description })}>{aiBusy ? "Designing…" : ai ? "Regenerate" : "Generate a preview"}</button>
          </div>
          {ai && aiTheme && (
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,280px)]">
              <div className="grid grid-cols-2 gap-2">
                {[cover, chartSample].map((sample) => (
                  <div key={sample.id} className="overflow-hidden rounded-xl border" style={border}>
                    <SlideCanvas slide={{ layout: sample.layout, title: sample.title, eyebrow: sample.content.eyebrow, content: sample.content }} theme={aiTheme} page={1} total={4} deckTitle={ai.name} />
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                <p className={`rounded-lg px-2 py-1 text-[10.5px] font-extrabold uppercase tracking-[0.06em] ${ai.source === "model" ? "bg-[#eaf6ef] text-[#1f6b46]" : "bg-[#fff4dc] text-[#9a6a00]"}`}>
                  {ai.source === "model" ? "Designed by the AI model" : "Keyword fallback — no AI model was used"}
                </p>
                {ai.notes.length > 0 && <ul className="list-disc space-y-0.5 pl-4 text-[10.5px] font-semibold text-[#4c5a52]">{ai.notes.slice(0, 6).map((note) => <li key={note}>{note}</li>)}</ul>}
                <label className={lab} htmlFor="tpl-ai-name">Name</label>
                <input id="tpl-ai-name" className="sf-input" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
                <label className={lab} htmlFor="tpl-ai-revise">Change something (design only)</label>
                <div className="flex gap-1.5">
                  <input id="tpl-ai-revise" className="sf-input" maxLength={600} value={instruction} onChange={(event) => setInstruction(event.target.value)} placeholder="e.g. make the accent warmer" />
                  <button type="button" className="sf-btn sf-btn-secondary" style={small} disabled={aiBusy || instruction.trim().length < 3} onClick={() => void callAi({ instruction, spec: ai.spec }).then(() => setInstruction(""))}>Revise</button>
                </div>
                <button type="button" className="sf-btn sf-btn-primary w-full" style={small} disabled={busy !== null || name.trim().length < 2} onClick={() => void onCreate({ from: "ai", spec: ai.spec, meta: { name, description: ai.description || description.slice(0, 200) } }, "create")}>Save and open editor</button>
                <p className="text-[10px] font-semibold text-[#8a978f]">Nothing is saved until you click save. Revisions never touch slide content.</p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Apply ──────────────────────────────────────────────────────────────────────── */

function ApplyDialog({ template, fixedProjectId, onClose, onApplied }: { template: Summary; fixedProjectId?: string; onClose: () => void; onApplied: (projectId: string) => void }) {
  const [projects, setProjects] = useState<{ id: string; title: string }[] | null>(fixedProjectId ? [] : null);
  const [projectId, setProjectId] = useState(fixedProjectId ?? "");
  const [deck, setDeck] = useState<ProjectBundle | null>(null);
  const [report, setReport] = useState<ApplyReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (fixedProjectId) return;
    let alive = true;
    apiFetch<{ projects: { id: string; title: string }[] }>("/api/projects")
      .then((data) => { if (alive) setProjects(data.projects); })
      .catch(() => { if (alive) setProjects([]); });
    return () => { alive = false; };
  }, [fixedProjectId]);

  const preview = async (id: string) => {
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const [bundle, result] = await Promise.all([
        apiFetch<{ project: ProjectBundle }>(`/api/projects/${id}`),
        apiFetch<{ report: ApplyReport }>(`/api/projects/${id}/template`, { method: "POST", body: JSON.stringify({ action: "preview", templateId: template.id }) }),
      ]);
      setDeck(bundle.project);
      setReport(result.report);
    } catch (previewError) {
      setError(previewError instanceof Error ? previewError.message : "Could not preview");
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/projects/${projectId}/template`, { method: "POST", body: JSON.stringify({ action: "apply", templateId: template.id }) });
      onApplied(projectId);
    } catch (applyError) {
      setError(applyError instanceof Error ? applyError.message : "Could not apply");
      setBusy(false);
    }
  };

  const after = template.spec ? templateTokens(template.spec, { id: template.id, name: template.name }) : null;
  const strip = deck ? deck.slides.slice(0, 4) : [];
  return (
    <div role="dialog" aria-modal="true" aria-label={`Apply ${template.name}`} className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3" onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <div className="max-h-full w-full max-w-[960px] overflow-y-auto rounded-[22px] bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[18px] font-extrabold">Apply “{template.name}”</h3>
            <p className="text-[11.5px] font-semibold text-[#6d7a72]">Preview first. Nothing is deleted, no slide text changes, and a restorable version is saved before the design is applied.</p>
          </div>
          <button type="button" className="sf-btn sf-btn-secondary" style={small} onClick={onClose}>Close</button>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="min-w-[240px] flex-1">
            <label className={lab} htmlFor="apply-deck">Deck</label>
            <select id="apply-deck" className="sf-input" value={projectId} disabled={Boolean(fixedProjectId)} onChange={(event) => { setProjectId(event.target.value); setReport(null); setDeck(null); }}>
              <option value="">{projects === null ? "Loading decks…" : "Choose a deck"}</option>
              {fixedProjectId ? <option value={fixedProjectId}>This deck</option> : (projects ?? []).map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
            </select>
          </div>
          <button type="button" className="sf-btn sf-btn-secondary" style={small} disabled={!projectId || busy} onClick={() => void preview(projectId)}>{busy && !report ? "Checking…" : "Preview changes"}</button>
        </div>

        {error && <p role="alert" className="mt-3 rounded-xl bg-[#fdeaea] px-3 py-2 text-[12px] font-semibold text-[#8f000e]">{error}</p>}

        {report && deck && after && (
          <div className="mt-4 space-y-4">
            <div>
              <h4 className={lab}>Before → after (first {strip.length} slides)</h4>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {strip.map((slide) => (
                  <div key={`b-${slide.id}`} className="overflow-hidden rounded-lg border" style={border}>
                    <SlideCanvas slide={{ layout: slide.layout, title: slide.title, eyebrow: slide.eyebrow ?? undefined, content: slide.content }} theme={deck.theme} page={1} total={deck.slides.length} deckTitle={deck.title} />
                    <p className="bg-[#f3f5f4] px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-[#6d7a72]">Now</p>
                  </div>
                ))}
                {strip.map((slide) => (
                  <div key={`a-${slide.id}`} className="overflow-hidden rounded-lg border" style={border}>
                    <SlideCanvas slide={{ layout: slide.layout, title: slide.title, eyebrow: slide.eyebrow ?? undefined, content: slide.content }} theme={after} page={1} total={deck.slides.length} deckTitle={deck.title} />
                    <p className="bg-[#eaf6ef] px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-[#1f6b46]">With {template.name}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className={`rounded-xl px-3 py-2 text-[12px] font-bold ${report.blocking ? "bg-[#fdeaea] text-[#8f000e]" : "bg-[#f3f5f4] text-[#39463f]"}`} role="status">{report.summary}</div>

            <dl className="grid grid-cols-2 gap-2 text-[11.5px] font-semibold sm:grid-cols-4">
              {[
                ["Layout issues", `${report.geometry.before.total} → ${report.geometry.after.total}`],
                ["Critical", `${report.geometry.before.critical} → ${report.geometry.after.critical}`],
                ["Text overflow", `${report.geometry.before.overflow} → ${report.geometry.after.overflow}`],
                ["Review findings", `${report.review.before} → ${report.review.after}`],
              ].map(([term, value]) => (
                <div key={term} className="rounded-xl border p-2" style={border}><dt className="text-[9.5px] font-extrabold uppercase tracking-[0.08em] text-[#6d7a72]">{term}</dt><dd className="text-[14px] font-extrabold">{value}</dd></div>
              ))}
            </dl>

            {report.geometry.introduced.length > 0 && (
              <div><h4 className={lab}>New layout findings</h4><ul className="list-disc space-y-0.5 pl-4 text-[11.5px] font-semibold">{report.geometry.introduced.slice(0, 8).map((issue, index) => <li key={index}>Slide {issue.slide} “{issue.title}”: {issue.message}</li>)}</ul></div>
            )}
            {report.contrast.length > 0 && (
              <div><h4 className={lab}>Contrast</h4><ul className="list-disc space-y-0.5 pl-4 text-[11.5px] font-semibold">{report.contrast.map((issue) => <li key={issue.id} className={issue.severity === "block" ? "text-[#8f000e]" : "text-[#9a6a00]"}>{issue.message}</li>)}</ul></div>
            )}
            {report.ignoredVariants.length > 0 && (
              <div><h4 className={lab}>Falls back to the base design</h4><ul className="list-disc space-y-0.5 pl-4 text-[11.5px] font-semibold">{report.ignoredVariants.map((entry) => <li key={entry.layout}>{entry.layout}: {entry.options.join(", ")} not supported on this layout</li>)}</ul></div>
            )}
            {report.fonts.length > 0 && (
              <div><h4 className={lab}>Fonts</h4><ul className="list-disc space-y-0.5 pl-4 text-[11.5px] font-semibold text-[#9a6a00]">{report.fonts.map((line) => <li key={line}>{line}</li>)}</ul></div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="sf-btn sf-btn-secondary" style={small} onClick={onClose}>Cancel</button>
              <button type="button" className="sf-btn sf-btn-primary" style={small} disabled={report.blocking || busy} onClick={() => void apply()}>{busy ? "Applying…" : "Apply to this deck"}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
