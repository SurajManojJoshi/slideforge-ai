"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ProjectBundle } from "@/lib/repo";
import type { SlideContent } from "@/lib/types";
import { apiFetch } from "@/lib/client-api";
import { readDiagram } from "@/lib/visuals/diagram";
import { carryCropIntent, slotAspectFor, type Crop, type Focal } from "@/lib/visuals/image-crop";
import { ImageCropper } from "./ImageCropper";
import { ImageStudio } from "./ImageStudio";

// Client-only, loaded on demand: React Flow is never part of the studio's initial bundle.
const DiagramEditor = dynamic(() => import("./DiagramEditor"), { ssr: false, loading: () => null });

type Asset = {
  id: string;
  filename: string;
  width: number | null;
  height: number | null;
  orientation: string;
  origin: string;
  credit: string | null;
  licence: string | null;
  altText: string;
  url: string;
  createdAt: string;
};

type SearchHit = {
  id: string;
  title: string;
  url: string;
  thumbnail: string;
  creator: string | null;
  licence: string;
  orientation: string | null;
  source: string;
};

type DeckSuggestion = {
  slideId: string;
  position: number;
  title: string;
  layout: string;
  searched: boolean;
  intent: { kind: string; reason: string; query?: string; alt: string; diagramType?: string; actionable: boolean; source: string };
  hits: (SearchHit & { attribution?: string | null })[];
};

const panel = "rounded-[24px] border bg-[#ffffff] p-3";
const border = { borderColor: "rgba(183,198,194,0.4)" } as const;
const label = "mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-[#b7c6c2]";
const field = "sf-input";

export function AssetsPanel({
  project,
  slide,
  onPatchSlide,
  onReload,
}: {
  project: ProjectBundle;
  slide: ProjectBundle["slides"][number] | null;
  onPatchSlide: (content: SlideContent) => void;
  onReload: (project: ProjectBundle) => void;
}) {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [orientation, setOrientation] = useState("all");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searchNote, setSearchNote] = useState<string | null>(null);
  const [diagramSource, setDiagramSource] = useState("");
  const [diagramOpen, setDiagramOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<DeckSuggestion[] | null>(null);
  const [suggestNote, setSuggestNote] = useState<string | null>(null);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [pendingAlt, setPendingAlt] = useState<{ asset: Asset; text: string } | null>(null);
  const [mermaidPreview, setMermaidPreview] = useState<{ svg: string; source: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const response = await apiFetch<{ assets: Asset[] }>(`/api/projects/${project.id}/assets`);
      setAssets(response.assets);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not load assets");
    }
  }, [project.id]);

  // Initial/project-change load. State is only set from promise callbacks, and a stale response
  // (project switched or panel unmounted before it returned) is ignored.
  useEffect(() => {
    let cancelled = false;
    apiFetch<{ assets: Asset[] }>(`/api/projects/${project.id}/assets`)
      .then((response) => {
        if (!cancelled) setAssets(response.assets);
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError instanceof Error ? requestError.message : "Could not load assets");
      });
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  const upload = async (file: File) => {
    setBusy("upload");
    setError(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("alt", file.name.replace(/\.[^.]+$/, ""));
      const response = await apiFetch<{ asset: Asset }>(`/api/projects/${project.id}/assets`, { method: "POST", body: form });
      await load();
      setNotice(`“${response.asset.filename}” stored (${response.asset.orientation}, ${response.asset.width ?? "?"}×${response.asset.height ?? "?"}).`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Upload failed");
    } finally {
      setBusy(null);
    }
  };

  const search = async () => {
    if (query.trim().length < 2) return;
    setBusy("search");
    setError(null);
    setSearchNote(null);
    try {
      const params = new URLSearchParams({ q: query });
      if (orientation !== "all") params.set("orientation", orientation);
      const response = await apiFetch<{ results: SearchHit[]; error?: string; note?: string }>(`/api/assets/search?${params.toString()}`);
      setHits(response.results);
      setSearchNote(response.error ?? response.note ?? null);
      if (!response.results.length && !response.error) setSearchNote("No images matched. Try a broader phrase or upload your own.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Image search failed");
    } finally {
      setBusy(null);
    }
  };

  const insertFromSearch = async (hit: SearchHit) => {
    if (!slide) {
      setError("Select a slide first.");
      return;
    }
    setBusy(`import-${hit.id}`);
    setError(null);
    try {
      const imported = await apiFetch<{ asset: Asset }>(`/api/projects/${project.id}/assets`, {
        method: "POST",
        body: JSON.stringify({ url: hit.url, credit: hit.creator, licence: hit.licence, alt: hit.title, filename: `${hit.title}.jpg` }),
      });
      // Openverse title is a sensible, editable default alt text; fall back to a generic label rather than leave it empty.
      const content = withImage(imported.asset, hit.title.trim().length >= 3 ? hit.title.trim() : "Photograph", hit.creator ?? undefined, hit.licence);
      await persist(content);
      await load();
      setNotice(`Inserted “${hit.title}” · ${hit.licence}${hit.creator ? ` · © ${hit.creator}` : ""}`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not import that image");
    } finally {
      setBusy(null);
    }
  };

  const suggestVisuals = async (offset = 0) => {
    setBusy("suggest");
    setError(null);
    try {
      const response = await apiFetch<{ suggestions: DeckSuggestion[]; nextOffset: number | null; searchError: string | null; note: string }>(`/api/projects/${project.id}/visuals/suggest`, {
        method: "POST",
        body: JSON.stringify({ offset }),
      });
      setSuggestions((previous) => (offset === 0 || !previous ? response.suggestions : response.suggestions.map((item) => ({ ...item, hits: item.hits.length ? item.hits : previous.find((old) => old.slideId === item.slideId)?.hits ?? [], searched: item.searched || Boolean(previous.find((old) => old.slideId === item.slideId)?.searched) }))));
      setNextOffset(response.nextOffset);
      setSuggestNote(response.searchError ?? response.note);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not suggest visuals");
    } finally {
      setBusy(null);
    }
  };

  /** Confirmation step: the person clicked Insert on one specific image for one specific slide. */
  const insertSuggestion = async (suggestion: DeckSuggestion, hit: SearchHit) => {
    const target = project.slides.find((entry) => entry.id === suggestion.slideId);
    if (!target) return;
    setBusy(`import-${hit.id}`);
    setError(null);
    try {
      const imported = await apiFetch<{ asset: Asset }>(`/api/projects/${project.id}/assets`, {
        method: "POST",
        body: JSON.stringify({ url: hit.url, credit: hit.creator, licence: hit.licence, alt: hit.title, filename: `${hit.title}.jpg` }),
      });
      const alt = suggestion.intent.alt.trim().length >= 3 ? suggestion.intent.alt : hit.title;
      const content = withImage(imported.asset, alt, hit.creator ?? undefined, hit.licence, target);
      const response = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${project.id}/slides/${target.id}`, { method: "PATCH", body: JSON.stringify({ content, title: content.title }) });
      onReload(response.project);
      await load();
      setNotice(`Inserted “${hit.title}” on slide ${suggestion.position} · ${hit.licence}${hit.creator ? ` · © ${hit.creator}` : ""}`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not import that image");
    } finally {
      setBusy(null);
    }
  };

  const persist = async (content: SlideContent) => {
    if (!slide) return;
    onPatchSlide(content);
    const response = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${project.id}/slides/${slide.id}`, {
      method: "PATCH",
      body: JSON.stringify({ content, title: content.title }),
    });
    onReload(response.project);
  };

  /**
   * Builds slide content with `asset` as the image. Replacing a picture keeps the author's intent (how tight the crop was)
   * but re-centres it on the new picture; the old rectangle and focal point are never reused as-is.
   */
  const withImage = (asset: Asset, alt: string, credit?: string, licence?: string, target: ProjectBundle["slides"][number] = slide!): SlideContent => {
    const old = target.content.image;
    const aspect = slotAspectFor(target.layout);
    const oldAsset = old?.assetId ? assets.find((entry) => entry.id === old.assetId) : undefined;
    const intent =
      old?.crop && aspect && asset.width && asset.height && old.assetId !== asset.id
        ? carryCropIntent(old, oldAsset?.width && oldAsset.height ? { w: oldAsset.width, h: oldAsset.height } : null, { w: asset.width, h: asset.height }, aspect, null)
        : {};
    const { crop: _crop, focal: _focal, ...rest } = old ?? {};
    void _crop;
    void _focal;
    return {
      ...target.content,
      image: {
        ...rest,
        assetId: asset.id,
        url: asset.url,
        alt,
        credit: credit ?? asset.credit ?? undefined,
        licence: licence ?? asset.licence ?? undefined,
        fit: "cover",
        ...(old?.assetId === asset.id ? { crop: old.crop, focal: old.focal } : intent),
      },
    };
  };

  const attachAsset = async (asset: Asset, alt: string) => {
    if (!slide) return;
    try {
      await persist(withImage(asset, alt));
      setPendingAlt(null);
      setNotice("Image attached to the slide. It will be embedded in the exported PowerPoint.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not attach the image");
    }
  };

  const insertAsset = async (asset: Asset) => {
    if (!slide) {
      setError("Select a slide first.");
      return;
    }
    setError(null);
    // Alt text is required before an image goes on a slide. Uploads default to the filename stem, which is not a description.
    const alt = asset.altText.trim();
    if (alt.length < 3 || alt === asset.filename.replace(/\.[^.]+$/, "")) {
      setPendingAlt({ asset, text: alt.length >= 3 ? alt : "" });
      return;
    }
    await attachAsset(asset, alt);
  };

  const patchImage = async (patch: { crop?: Crop; focal?: Focal; clear?: boolean; fit?: "cover" | "contain"; alt?: string }) => {
    if (!slide?.content.image) return;
    const { crop: _crop, focal: _focal, ...rest } = slide.content.image;
    void _crop;
    void _focal;
    const next = {
      ...rest,
      ...(patch.fit ? { fit: patch.fit } : {}),
      ...(patch.alt !== undefined ? { alt: patch.alt } : {}),
      ...(patch.clear ? {} : { crop: patch.crop ?? slide.content.image.crop, focal: patch.focal ?? slide.content.image.focal }),
    };
    try {
      await persist({ ...slide.content, image: next });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not update the image");
    }
  };

  const removeImage = async () => {
    if (!slide) return;
    const { image: _removed, ...rest } = slide.content;
    void _removed;
    await persist(rest as SlideContent);
    setNotice("Image removed from the slide.");
  };

  const buildDiagram = async (action: "from-content" | "from-source") => {
    if (!slide) {
      setError("Select a slide first.");
      return;
    }
    setBusy("diagram");
    setError(null);
    setNotice(null);
    try {
      const response = await apiFetch<{ project: ProjectBundle; diagram: { nodes: unknown[]; type: string }; note: string; mermaid: string }>(
        `/api/projects/${project.id}/diagram`,
        { method: "POST", body: JSON.stringify(action === "from-content" ? { slideId: slide.id, action: "from-content" } : { slideId: slide.id, source: diagramSource }) },
      );
      onReload(response.project);
      setDiagramOpen(false);
      setNotice(`${response.diagram.type} diagram with ${response.diagram.nodes.length} nodes. ${response.note}`);
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : "Could not build the diagram";
      if (action === "from-source" && /could not be parsed/i.test(message)) {
        // The native subset parser cannot express this. Offer real Mermaid as a *picture* (never silently).
        await previewWithMermaid(diagramSource);
      } else {
        setError(message);
      }
    } finally {
      setBusy(null);
    }
  };

  /** Mermaid runs only in the browser and is loaded on demand; any failure falls back to the plain error. */
  const previewWithMermaid = async (source: string) => {
    try {
      const mermaid = (await import("mermaid")).default;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        // HTML labels use <foreignObject>, which the server-side rasteriser cannot draw. Plain SVG text only.
        htmlLabels: false,
        flowchart: { htmlLabels: false },
        theme: "neutral",
      });
      await mermaid.parse(source);
      const { svg } = await mermaid.render(`sf-mermaid-${Date.now()}`, source);
      setMermaidPreview({ svg, source });
      setNotice(null);
      setError(null);
    } catch (mermaidError) {
      setMermaidPreview(null);
      setError(
        `That definition is not supported as editable shapes, and Mermaid could not render it either: ${
          mermaidError instanceof Error ? mermaidError.message.split("\n")[0].slice(0, 160) : "unknown error"
        }. Check the syntax, or use the supported subset (flowchart/graph, sequenceDiagram, timeline, mindmap).`,
      );
    }
  };

  const acceptMermaidPicture = async () => {
    if (!slide || !mermaidPreview) return;
    setBusy("diagram");
    setError(null);
    try {
      const response = await apiFetch<{ project: ProjectBundle; note: string }>(`/api/projects/${project.id}/diagram`, {
        method: "POST",
        body: JSON.stringify({ slideId: slide.id, action: "image-from-svg", svg: mermaidPreview.svg, mermaid: mermaidPreview.source }),
      });
      onReload(response.project);
      setMermaidPreview(null);
      setDiagramOpen(false);
      setNotice(response.note);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not save the diagram picture");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      <ImageStudio project={project} slide={slide} onReload={onReload} />
      <div className={panel} style={border}>
        <div className="flex items-center justify-between">
          <span className={label}>Images &amp; assets</span>
          <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#6d7a72]">{assets.length} stored</span>
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <button type="button" onClick={() => fileRef.current?.click()} disabled={Boolean(busy)} className="sf-btn sf-btn-primary" style={{ padding: "9px 13px", fontSize: 11 }}>
            {busy === "upload" ? "Uploading…" : "＋ Upload image"}
          </button>
          {slide?.content.image && (
            <button type="button" onClick={() => void removeImage()} className="sf-btn sf-btn-secondary" style={{ padding: "9px 13px", fontSize: 11 }}>
              Remove image
            </button>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          className="hidden"
          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <p className="mt-1.5 text-[10px] font-semibold leading-snug text-[#6d7a72]">
          PNG · JPEG · WebP · GIF · SVG, up to 4MB. Images are embedded into the exported PowerPoint, so the file stays self-contained.
        </p>
        {error && <p className="mt-2 rounded-[12px] px-2 py-1.5 text-[10.5px] font-semibold" style={{ background: "rgba(202,0,19,0.07)", color: "#8f000e" }}>{error}</p>}
        {notice && <p className="mt-2 rounded-[12px] px-2 py-1.5 text-[10.5px] font-semibold" style={{ background: "rgba(183,198,194,0.22)", color: "#39463f" }}>{notice}</p>}
        {assets.length > 0 && (
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {assets.slice(0, 9).map((asset) => (
              <button
                key={asset.id}
                type="button"
                onClick={() => void insertAsset(asset)}
                title={`${asset.filename} · ${asset.orientation}${asset.licence ? ` · ${asset.licence}` : ""}`}
                className="overflow-hidden rounded-[12px] border bg-[#eeebe3] transition hover:border-[#ca0013]"
                style={border}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={asset.url} alt={asset.altText || asset.filename} className="h-16 w-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className={panel} style={border}>
        <span className={label}>Search licensed images (Openverse)</span>
        <div className="flex gap-1.5">
          <input className={field} value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void search(); }} placeholder="electric vehicle charging" />
          <button type="button" onClick={() => void search()} disabled={Boolean(busy)} className="sf-btn sf-btn-secondary shrink-0" style={{ padding: "9px 12px", fontSize: 11 }}>
            {busy === "search" ? "…" : "Search"}
          </button>
        </div>
        <div className="mt-1.5 flex gap-1">
          {["all", "landscape", "portrait", "square"].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setOrientation(value)}
              className={`rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-[0.06em] ${orientation === value ? "bg-[#171e19] text-white" : "border text-[#4c5a53]"}`}
              style={orientation === value ? undefined : border}
            >
              {value}
            </button>
          ))}
        </div>
        {hits.length > 0 && (
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {hits.slice(0, 8).map((hit) => (
              <button
                key={hit.id}
                type="button"
                onClick={() => void insertFromSearch(hit)}
                disabled={Boolean(busy)}
                className="overflow-hidden rounded-[12px] border bg-white text-left transition hover:border-[#ca0013] disabled:opacity-50"
                style={border}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={hit.thumbnail} alt={hit.title} className="h-16 w-full object-cover" loading="lazy" />
                <span className="block px-1 py-0.5">
                  <span className="block truncate text-[8.5px] font-extrabold uppercase tracking-[0.05em] text-[#39463f]">{hit.licence}</span>
                  <span className="block truncate text-[8px] font-semibold text-[#8a978f]">{hit.creator ?? hit.source}</span>
                </span>
              </button>
            ))}
          </div>
        )}
        {searchNote && <p className="mt-1.5 text-[9.5px] font-semibold leading-snug text-[#6d7a72]">{searchNote}</p>}
      </div>

      <div className={panel} style={border}>
        <div className="flex items-center justify-between">
          <span className={label}>Suggest visuals for the deck</span>
          <button type="button" onClick={() => void suggestVisuals(0)} disabled={Boolean(busy)} className="text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[#8f000e] disabled:opacity-50">
            {busy === "suggest" ? "Working…" : suggestions ? "Refresh" : "Suggest"}
          </button>
        </div>
        <p className="text-[10px] font-semibold leading-snug text-[#6d7a72]">Slides with charts, tables, code or dense text get no imagery. Nothing is added until you click Insert on a specific image.</p>
        {suggestions && (
          <ul className="mt-2 space-y-2" aria-label="Visual suggestions by slide">
            {suggestions.map((item) => (
              <li key={item.slideId} className="rounded-xl border p-2" style={border}>
                <p className="text-[10.5px] font-extrabold text-[#171e19]">
                  {item.position}. {item.title}
                </p>
                <p className="text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[#39463f]">
                  {item.intent.kind === "none" ? "No visual" : item.intent.kind}
                  {item.intent.kind === "diagram" && item.intent.diagramType ? ` · ${item.intent.diagramType}` : ""}
                  {item.intent.query ? ` · “${item.intent.query}”` : ""}
                </p>
                <p className="text-[9.5px] font-semibold leading-snug text-[#6d7a72]">{item.intent.reason}</p>
                {item.intent.kind === "photo" && !item.searched && <p className="text-[9.5px] font-semibold text-[#8a978f]">Not searched yet.</p>}
                {item.hits.length > 0 && (
                  <div className="mt-1.5 grid grid-cols-3 gap-1">
                    {item.hits.map((hit) => (
                      <div key={hit.id} className="overflow-hidden rounded-lg border bg-white" style={border}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={hit.thumbnail} alt={hit.title} className="h-12 w-full object-cover" loading="lazy" />
                        <span className="block truncate px-1 text-[8px] font-extrabold uppercase text-[#39463f]" title={hit.attribution ?? `${hit.title} — ${hit.licence}`}>{hit.licence}</span>
                        <span className="block truncate px-1 text-[8px] font-semibold text-[#8a978f]">{hit.creator ?? hit.source}</span>
                        <button type="button" onClick={() => void insertSuggestion(item, hit)} disabled={Boolean(busy)} className="w-full border-t py-0.5 text-[9px] font-extrabold uppercase text-[#8f000e] disabled:opacity-50" style={border}>
                          Insert
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {nextOffset !== null && (
          <button type="button" onClick={() => void suggestVisuals(nextOffset)} disabled={Boolean(busy)} className="sf-btn sf-btn-secondary mt-2 w-full" style={{ padding: "7px 10px", fontSize: 11 }}>
            Search the next slides
          </button>
        )}
        {suggestNote && <p className="mt-1.5 text-[9.5px] font-semibold leading-snug text-[#6d7a72]">{suggestNote}</p>}
      </div>

      {pendingAlt && (
        <div className={panel} style={border} role="group" aria-label="Describe the image">
          <label className={label} htmlFor="pending-alt">Describe this image (required)</label>
          <input id="pending-alt" className={field} value={pendingAlt.text} maxLength={200} onChange={(event) => setPendingAlt({ ...pendingAlt, text: event.target.value })} placeholder="e.g. Engineers inspecting a wind turbine blade" />
          <p className="mt-1 text-[9.5px] font-semibold text-[#8a978f]">Alt text is read aloud by screen readers and embedded in the PowerPoint.</p>
          <div className="mt-1.5 flex gap-1.5">
            <button type="button" className="sf-btn sf-btn-primary" style={{ padding: "7px 10px", fontSize: 11 }} disabled={pendingAlt.text.trim().length < 3} title={pendingAlt.text.trim().length < 3 ? "Enter at least 3 characters" : undefined} onClick={() => void attachAsset(pendingAlt.asset, pendingAlt.text.trim())}>
              Attach image
            </button>
            <button type="button" className="sf-btn sf-btn-secondary" style={{ padding: "7px 10px", fontSize: 11 }} onClick={() => setPendingAlt(null)}>Cancel</button>
          </div>
        </div>
      )}

      {slide?.content.image && (() => {
        const image = slide.content.image!;
        const aspect = slotAspectFor(slide.layout);
        const imageAsset = image.assetId ? assets.find((entry) => entry.id === image.assetId) : undefined;
        const size = imageAsset?.width && imageAsset.height ? { w: imageAsset.width, h: imageAsset.height } : null;
        const reason = !aspect ? "This layout has no image slot to crop. Use the Bullets or Image focus layout." : !size ? "Image dimensions are unknown, so it cannot be cropped." : null;
        return (
          <div className={panel} style={border}>
            <span className={label}>Image on this slide</span>
            <label className={label} htmlFor="image-alt">Alt text (required)</label>
            <input
              id="image-alt"
              key={image.assetId}
              className={field}
              defaultValue={image.alt ?? ""}
              maxLength={200}
              aria-invalid={(image.alt ?? "").trim().length < 3}
              onBlur={(event) => {
                const value = event.target.value.trim();
                if (value.length < 3) {
                  setError("Alt text is required (at least 3 characters).");
                  event.target.value = image.alt ?? "";
                } else if (value !== image.alt) {
                  void patchImage({ alt: value });
                }
              }}
            />
            <div className="mt-2 flex items-center gap-2">
              <label className={`${label} mb-0`} htmlFor="image-fit">Fit</label>
              <select id="image-fit" className={`${field} !w-auto`} value={image.fit ?? "cover"} onChange={(event) => void patchImage({ fit: event.target.value as "cover" | "contain" })}>
                <option value="cover">Fill (crop to fit)</option>
                <option value="contain">Show whole image</option>
              </select>
            </div>
            <div className="mt-2">
              {reason ? (
                <p className="text-[10px] font-semibold text-[#8a978f]">{reason}</p>
              ) : (
                <ImageCropper key={`${image.assetId}-${image.fit}`} image={image} size={size!} slotAspect={aspect!} onChange={(patch) => void patchImage(patch)} />
              )}
            </div>
          </div>
        );
      })()}

      <div className={panel} style={border}>
        <div className="flex items-center justify-between">
          <span className={label}>Diagram (native shapes)</span>
          <button type="button" onClick={() => setDiagramOpen((value) => !value)} className="text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[#8f000e]">
            {diagramOpen ? "Hide" : "Open"}
          </button>
        </div>
        {(() => {
          const current = readDiagram(slide?.content.diagram);
          if (!current) return null;
          return (
            <p className="mb-1 text-[10px] font-extrabold uppercase tracking-[0.06em] text-[#39463f]" data-testid="diagram-render-kind">
              {current.render === "image" ? "This slide: picture (not editable shapes)" : "This slide: native editable shapes"}
            </p>
          );
        })()}
        <p className="text-[10px] font-semibold leading-snug text-[#6d7a72]">
          Nodes become real PowerPoint shapes and connectors become real arrows, so the diagram stays editable — not a flat image.
        </p>
        {diagramOpen && (
          <div className="mt-2 space-y-1.5">
            {(() => {
              const existing = readDiagram(slide?.content.diagram);
              const reason = !slide ? "Select a slide first." : !existing ? "Build or paste a diagram on this slide first." : existing.render !== "native" ? "This diagram is a picture; edit its Mermaid source instead." : null;
              return (
                <>
                  <button type="button" onClick={() => setEditorOpen(true)} disabled={Boolean(reason) || Boolean(busy)} title={reason ?? "Drag, connect and style nodes"} className="sf-btn sf-btn-primary w-full" style={{ padding: "9px 12px", fontSize: 11 }}>
                    Edit diagram…
                  </button>
                  {reason && <p className="text-[9.5px] font-semibold leading-snug text-[#8a978f]">{reason}</p>}
                </>
              );
            })()}
            <button type="button" onClick={() => void buildDiagram("from-content")} disabled={Boolean(busy) || !slide} className="sf-btn sf-btn-primary w-full" style={{ padding: "9px 12px", fontSize: 11 }}>
              {busy === "diagram" ? "Building…" : "Build from this slide's content"}
            </button>
            <textarea
              className={`${field} sf-textarea font-mono text-[10.5px]`}
              value={diagramSource}
              onChange={(event) => setDiagramSource(event.target.value)}
              placeholder={"flowchart LR\n  intake[Intake] --> review[Design review]\n  review --> build[Provisioning]\n  build --> operate[Operate]"}
            />
            <button type="button" onClick={() => void buildDiagram("from-source")} disabled={Boolean(busy) || !slide || diagramSource.trim().length < 8} className="sf-btn sf-btn-secondary w-full" style={{ padding: "9px 12px", fontSize: 11 }}>
              Build from definition
            </button>
            <p className="text-[9.5px] font-semibold leading-snug text-[#8a978f]">
              Editable shapes: flowchart/graph with <code>--&gt;</code> edges, sequenceDiagram, timeline, mindmap. Other valid Mermaid can be added as a picture after a preview. Invalid syntax is rejected, never guessed.
            </p>
            {mermaidPreview && (
              <div className="rounded-xl border p-2" style={border} role="group" aria-label="Mermaid picture preview">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  alt="Preview of the rendered Mermaid diagram"
                  src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(mermaidPreview.svg)}`}
                  className="max-h-40 w-full rounded bg-white object-contain"
                />
                <p className="mt-1.5 text-[10px] font-extrabold uppercase tracking-[0.06em] text-[#8f000e]">Exported as a picture, not editable shapes.</p>
                <p className="text-[9.5px] font-semibold leading-snug text-[#6d7a72]">
                  The editable-shape parser could not express this diagram, so it was rendered by Mermaid in your browser. The Mermaid source is kept so it can be regenerated.
                </p>
                <div className="mt-1.5 flex gap-1.5">
                  <button type="button" onClick={() => void acceptMermaidPicture()} disabled={Boolean(busy)} className="sf-btn sf-btn-primary flex-1" style={{ padding: "7px 10px", fontSize: 11 }}>
                    Use as picture
                  </button>
                  <button type="button" onClick={() => setMermaidPreview(null)} className="sf-btn sf-btn-secondary" style={{ padding: "7px 10px", fontSize: 11 }}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      {editorOpen && slide && readDiagram(slide.content.diagram) && (
        <DiagramEditor
          project={project}
          slide={slide}
          diagram={readDiagram(slide.content.diagram)!}
          theme={project.theme}
          onSaved={onReload}
          onClose={() => setEditorOpen(false)}
        />
      )}
    </div>
  );
}
