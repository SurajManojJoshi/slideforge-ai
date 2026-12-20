"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { LayoutId } from "@/lib/types";
import { SlideCanvas } from "@/components/SlideCanvas";
import { getTheme } from "@/lib/themes";
import {
  TEMPLATE_CATEGORIES,
  allAudiences,
  filterTemplates,
  recommendedTemplate,
  templateStats,
  type TemplateCategoryId,
  type TemplateMeta,
} from "@/lib/templates";
import { PREVIEW_SLIDES } from "@/lib/preview-slides";
import { apiFetch } from "@/lib/client-api";
import { AppHeader, Avatar, Label } from "@/components/ui/kit";
import { ThemeToggle } from "@/components/ThemeToggle";

type Props = { projectId?: string; initialCategory?: string };

const field = "sf-input";
const chip = "rounded-full px-3 py-1.5 text-[10.5px] font-extrabold transition border";

const FAVOURITES_KEY = "slideforge.favourites";
const RECENT_KEY = "slideforge.recentTemplates";

function readList(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

const EMPTY: string[] = [];

/** Small external store so local preferences read cleanly during render (no setState-in-effect). */
function createLocalListStore(key: string) {
  let cache: string[] | null = null;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      if (cache === null) cache = readList(key);
      return cache;
    },
    getServerSnapshot() {
      return EMPTY;
    },
    set(next: string[]) {
      cache = next;
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* storage can be unavailable in private mode */
      }
      listeners.forEach((listener) => listener());
    },
  };
}

const favouritesStore = createLocalListStore(FAVOURITES_KEY);
const recentStore = createLocalListStore(RECENT_KEY);

const MIGRATED_KEY = "slideforge.usageMigrated";

/**
 * Favourites and recents now live on the server (workspace-wide). localStorage stays as a cache and offline fallback.
 * On first load the browser's existing values are imported ONCE (idempotent on the server), then the server's lists win.
 * Any failure leaves the local lists exactly as they were.
 */
async function syncUsageWithServer() {
  try {
    let migrated = false;
    try {
      migrated = window.localStorage.getItem(MIGRATED_KEY) === "1";
    } catch {
      /* private mode */
    }
    const body = migrated ? { action: "import", favourites: [], recents: [] } : { action: "import", favourites: favouritesStore.getSnapshot(), recents: recentStore.getSnapshot() };
    const result = await apiFetch<{ usage: { favourites: string[]; recents: string[] } }>("/api/templates/usage", { method: "POST", body: JSON.stringify(body) });
    favouritesStore.set(result.usage.favourites);
    recentStore.set(result.usage.recents.slice(0, 8));
    try {
      window.localStorage.setItem(MIGRATED_KEY, "1");
    } catch {
      /* ignore */
    }
  } catch {
    /* offline or not migrated: keep the local lists */
  }
}

function reportUsage(body: Record<string, unknown>) {
  void apiFetch("/api/templates/usage", { method: "POST", body: JSON.stringify(body) }).catch(() => undefined);
}

export function TemplateGallery({ projectId, initialCategory }: Props) {
  const router = useRouter();
  const stats = useMemo(() => templateStats(), []);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<TemplateCategoryId | "all">((initialCategory as TemplateCategoryId) ?? "all");
  const [mode, setMode] = useState<"all" | "light" | "dark">("all");
  const [formality, setFormality] = useState<"all" | "formal" | "balanced" | "expressive">("all");
  const [density, setDensity] = useState<"all" | "low" | "medium" | "high">("all");
  const [audience, setAudience] = useState("all");
  const [onlyFavourites, setOnlyFavourites] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const favourites = useSyncExternalStore(favouritesStore.subscribe, favouritesStore.getSnapshot, favouritesStore.getServerSnapshot);
  const recent = useSyncExternalStore(recentStore.subscribe, recentStore.getSnapshot, recentStore.getServerSnapshot);

  useEffect(() => {
    void syncUsageWithServer();
  }, []);

  const toggleFavourite = (id: string) => {
    const turningOn = !favourites.includes(id);
    const next = turningOn ? [...favourites, id] : favourites.filter((value) => value !== id);
    favouritesStore.set(next);
    reportUsage({ action: "favourite", key: id, on: turningOn });
  };

  const pushRecent = (id: string) => {
    recentStore.set([id, ...recent.filter((value) => value !== id)].slice(0, 8));
    reportUsage({ action: "recent", key: id });
  };

  const results = useMemo(() => {
    const base = filterTemplates({ query, category, mode, formality, density, audience });
    return onlyFavourites ? base.filter((template) => favourites.includes(template.id)) : base;
  }, [query, category, mode, formality, density, audience, onlyFavourites, favourites]);

  const recommendation = useMemo(() => (query.trim().length > 3 ? recommendedTemplate({ topic: query, slideTarget: 10 }) : null), [query]);
  const preview = previewId ? results.find((template) => template.id === previewId) ?? null : null;
  const audiences = useMemo(() => allAudiences(), []);

  const applyTemplate = async (template: TemplateMeta) => {
    setBusy(template.id);
    setError(null);
    try {
      pushRecent(template.id);
      if (projectId) {
        await apiFetch(`/api/projects/${projectId}`, { method: "PATCH", body: JSON.stringify({ themeId: template.id, themeOverrides: {} }) });
        router.push(`/studio/${projectId}`);
        return;
      }
      const response = await apiFetch<{ project: { id: string } }>("/api/projects", {
        method: "POST",
        body: JSON.stringify({
          topic: query.trim() || "New deck with the selected template",
          audience: audience === "all" ? "Cross-functional leadership team" : audience,
          purpose: "Inform and align",
          tone: "professional",
          slideTarget: 10,
          themeId: template.id,
          documentIds: [],
        }),
      });
      router.push(`/studio/${response.project.id}`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not create the deck");
      setBusy(null);
    }
  };

  return (
    <div className="sf-site min-h-screen bg-offwhite pb-28">
      <div className="mx-auto w-full max-w-[1320px]">
        <AppHeader
          greeting="Original template library"
          name="Templates"
          right={
            <>
              <span className="hidden sm:inline-flex">
                <Link href={projectId ? `/studio/${projectId}` : "/"} className="sf-btn sf-btn-secondary" style={{ padding: "10px 16px", fontSize: 11.5 }}>
                ← {projectId ? "Back to deck" : "Studio"}
              </Link>
              </span>
              <ThemeToggle />
              <Avatar label="SF" badge={stats.total} />
            </>
          }
        />
        <div className="px-5">
          <div className="sf-snap">
            <span className="sf-badge" style={{ height: 30, borderRadius: 999, padding: "0 12px", fontSize: 10, background: "#171e19", border: "1px solid rgba(183,198,194,0.4)" }}>
              {stats.total} systems
            </span>
            {TEMPLATE_CATEGORIES.slice(0, 6).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setCategory(item.id)}
                className={`h-[30px] rounded-full px-3 text-[10px] font-extrabold transition ${category === item.id ? "bg-[#ca0013] text-white" : "bg-white text-[#4c5a53]"}`}
                style={category === item.id ? undefined : { border: "1px solid rgba(183,198,194,0.4)" }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      <main className="mx-auto max-w-[1320px] px-5 pb-16">
        <section className="sf-card p-4 sm:p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <Label>Template discovery</Label>
              <h1 className="sf-heading">Find a system, preview it, apply it</h1>
              <p className="mt-1 max-w-[70ch] text-[11px] leading-relaxed text-[#4c5a53]">
                Every system is original SlideForge work, not a bundled third-party template file: {stats.light} light and {stats.dark} dark
                systems across {stats.categories} categories. Each one drives all 25 layout archetypes from the same token contract, so
                applying a template changes the design and never rewrites your content.
              </p>
            </div>
            {projectId ? (
              <p className="rounded-[16px] border border-[rgba(183,198,194,0.4)] bg-[#f3f0e9] px-2.5 py-1.5 text-[10.5px] text-[#4c5a53]">
                Applying here restyles the open deck in place.
              </p>
            ) : (
              <p className="rounded-[16px] border border-[rgba(183,198,194,0.4)] bg-[#f3f0e9] px-2.5 py-1.5 text-[10.5px] text-[#4c5a53]">
                Choosing a template generates a 10-slide starter deck you can edit.
              </p>
            )}
          </div>

          <div className="mt-3 grid gap-2 md:grid-cols-[1.4fr_repeat(4,minmax(0,0.6fr))]">
            <input className={field} placeholder="Search: board, pitch, lecture, dashboard, minimal…" value={query} onChange={(event) => setQuery(event.target.value)} />
            <select className={field} value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>
              <option value="all">Any light/dark</option>
              <option value="light">Light only</option>
              <option value="dark">Dark only</option>
            </select>
            <select className={field} value={formality} onChange={(event) => setFormality(event.target.value as typeof formality)}>
              <option value="all">Any formality</option>
              <option value="formal">Formal (4–5)</option>
              <option value="balanced">Balanced (3–4)</option>
              <option value="expressive">Expressive (1–2)</option>
            </select>
            <select className={field} value={density} onChange={(event) => setDensity(event.target.value as typeof density)}>
              <option value="all">Any density</option>
              <option value="low">Low density</option>
              <option value="medium">Medium</option>
              <option value="high">High density</option>
            </select>
            <select className={field} value={audience} onChange={(event) => setAudience(event.target.value)}>
              <option value="all">Any audience</option>
              {audiences.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </div>

          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setCategory("all")} className={`${chip} ${category === "all" ? "border-[#171e19] bg-[#171e19] text-[#f7f3ea]" : "border-[rgba(183,198,194,0.45)] bg-white text-[#4c5a53] hover:border-[#ca0013]"}`}>
              All categories
            </button>
            {TEMPLATE_CATEGORIES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setCategory(item.id)}
                className={`${chip} ${category === item.id ? "border-[#171e19] bg-[#171e19] text-[#f7f3ea]" : "border-[rgba(183,198,194,0.45)] bg-white text-[#4c5a53] hover:border-[#ca0013]"}`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setOnlyFavourites((value) => !value)}
              className={`${chip} ${onlyFavourites ? "border-[#8f000e] bg-[rgba(202,0,19,0.07)] text-[#8f000e]" : "border-[rgba(183,198,194,0.45)] bg-white text-[#4c5a53] hover:border-[#ca0013]"}`}
            >
              ★ Favourites ({favourites.length})
            </button>
          </div>

          {recommendation && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-[16px] border border-[rgba(183,198,194,0.4)] bg-[rgba(183,198,194,0.25)] px-3 py-2">
              <span className="mono-label text-[#171e19]">Smart match</span>
              <span className="text-[11.5px] text-[#39463f]">
                <strong>{recommendation.template.name}</strong> — {recommendation.reason}
              </span>
              <button type="button" onClick={() => setPreviewId(recommendation.template.id)} className="rounded border border-[rgba(183,198,194,0.5)] px-2 py-0.5 text-[10px] text-[#171e19]">
                Preview
              </button>
              <span className="text-[10px] text-[#6d7a72]">Matched on topic, audience, purpose, tone and length.</span>
            </div>
          )}

          {recent.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="mono-label text-[#8a978f]">Recent</span>
              {recent.map((id) => {
                const template = results.find((item) => item.id === id) ?? null;
                if (!template) return null;
                return (
                  <button key={id} type="button" onClick={() => setPreviewId(id)} className="rounded-full border bg-white px-2 py-0.5 text-[10px] font-bold text-[#4c5a53]">
                    {template.name}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {error && <p className="mt-3 rounded border border-[rgba(202,0,19,0.28)] bg-[rgba(202,0,19,0.06)] p-2 text-[11px] text-[#8f000e]">{error}</p>}

        <section className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[11px] text-[#8a978f]">{results.length} template{results.length === 1 ? "" : "s"}</p>
            <p className="text-[10.5px] font-semibold text-[#6d7a72]">16:9 slides you can edit in PowerPoint</p>
          </div>
          {results.length === 0 && (
            <p className="rounded-[24px] border border-dashed border-[rgba(183,198,194,0.5)] bg-white p-6 text-center text-[12px] text-[#4c5a53]">
              No templates match those filters. Clear the search or change a filter.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {results.map((template) => {
              const theme = getTheme(template.id);
              const isFavourite = favourites.includes(template.id);
              return (
                <article key={template.id} className="group overflow-hidden rounded-[40px] border bg-white transition hover:shadow-[0_20px_50px_-12px_rgba(0,0,0,0.12)]" style={{ borderColor: "rgba(183,198,194,0.45)" }}>
                  <button type="button" onClick={() => { setPreviewId(template.id); setSlideIndex(0); }} className="block w-full text-left">
                    <div className="overflow-hidden border-b border-[rgba(183,198,194,0.35)]">
                      <SlideCanvas
                        slide={{ layout: "title" as LayoutId, title: PREVIEW_SLIDES[0].content.title, eyebrow: PREVIEW_SLIDES[0].content.eyebrow, content: PREVIEW_SLIDES[0].content }}
                        theme={theme}
                        page={1}
                        total={10}
                        deckTitle="Platform modernisation"
                      />
                    </div>
                  </button>
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="truncate text-[13px] font-semibold text-[#171e19]">{template.name}</h2>
                        <p className="flex flex-wrap gap-x-3 text-[11.5px] text-[#6d7a72]">
                          <span>{TEMPLATE_CATEGORIES.find((item) => item.id === template.category)?.label}</span>
                          <span>{theme.mode === "dark" ? "Dark" : "Light"}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleFavourite(template.id)}
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[12px] ${isFavourite ? "text-[#6d7a72]" : "text-[#c9c2b4] hover:text-[#6d7a72]"}`}
                        title={isFavourite ? "Remove from favourites" : "Add to favourites"}
                      >
                        ★
                      </button>
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-[#4c5a53]">{template.description}</p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {template.tags.slice(0, 3).map((tag) => (
                        <span key={tag} className="rounded-full bg-[#eeebe3] px-2 py-0.5 text-[11px] text-[#4c5a53]">{tag}</span>
                      ))}
                    </div>
                    <div className="mt-2.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => { setPreviewId(template.id); setSlideIndex(0); }}
                        className="rounded border border-[rgba(183,198,194,0.5)] px-2 py-1 text-[10.5px] text-[#4c5a53] hover:border-[#ca0013]"
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => void applyTemplate(template)}
                        disabled={Boolean(busy)}
                        className="sf-btn sf-btn-primary flex-1" style={{ padding: "9px 14px", fontSize: 10.5 }}
                      >
                        {busy === template.id ? "Applying…" : projectId ? "Apply to deck" : "Use template"}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

      </main>
      </div>

      {preview && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#07090c]/95 p-4 backdrop-blur">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3">
            <div>
              <p className="mono-label text-[#6d7785]">{TEMPLATE_CATEGORIES.find((item) => item.id === preview.category)?.label}</p>
              <p className="text-[15px] font-semibold text-[#f3ede2]">{preview.name}</p>
              <p className="text-[11px] text-[#9aa3b0]">{preview.description}</p>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => void applyTemplate(preview)}
                className="rounded bg-[#ca0013] px-3 py-1.5 text-[11px] font-semibold text-white"
              >
                {projectId ? "Apply to deck" : "Use template"}
              </button>
              <button type="button" onClick={() => setPreviewId(null)} className="rounded border border-[#38414d] px-3 py-1.5 text-[11px] text-[#eeebe3]">
                Close
              </button>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3">
            <div className="w-full max-w-[1100px] overflow-hidden rounded shadow-[0_30px_90px_rgba(0,0,0,0.7)] ring-1 ring-white/10">
              <SlideCanvas
                slide={{ layout: PREVIEW_SLIDES[slideIndex].layout, title: PREVIEW_SLIDES[slideIndex].content.title, eyebrow: PREVIEW_SLIDES[slideIndex].content.eyebrow, content: PREVIEW_SLIDES[slideIndex].content }}
                theme={getTheme(preview.id)}
                page={slideIndex + 1}
                total={PREVIEW_SLIDES.length}
                deckTitle="Template preview"
              />
            </div>
            <div className="flex w-full max-w-[1100px] items-center justify-between">
              <div className="flex gap-1">
                {PREVIEW_SLIDES.map((slide, index) => (
                  <button
                    key={slide.title}
                    type="button"
                    onClick={() => setSlideIndex(index)}
                    className={`rounded px-2 py-1 text-[10px] ${index === slideIndex ? "bg-[#ca0013] text-white" : "border border-[#38414d] text-[#9aa3b0]"}`}
                  >
                    {["Cover", "Content", "Chart", "Closing"][index]}
                  </button>
                ))}
              </div>
              <p className="flex flex-wrap gap-x-3 text-[10.5px] text-[#79828f]"><span>{preview.license}</span><span>{preview.aspect}</span><span>{preview.layouts}</span></p>
            </div>
            <div className="grid w-full max-w-[1100px] gap-2 sm:grid-cols-2">
              <p className="rounded border border-[#2a323c] bg-[#12161c] p-2 text-[11px] text-[#c3cad4]"><span className="text-[#86efac]">Best for:</span> {preview.bestFor}</p>
              <p className="rounded border border-[#2a323c] bg-[#12161c] p-2 text-[11px] text-[#c3cad4]"><span className="text-[#b7c6c2]">Avoid when:</span> {preview.avoidWhen}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
