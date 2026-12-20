"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ProjectBundle } from "@/lib/repo";
import type { CoverageReport } from "@/lib/types";
import { apiFetch, formatBytes, timeAgo } from "@/lib/client-api";

type Source = {
  id: string;
  filename: string;
  kind: string;
  sourceType: string;
  bytes: number;
  charCount: number;
  pageCount: number | null;
  chunkCount: number;
  numericSeries: number;
  status: string;
  ocrUsed: boolean;
  ocrConfidence: number | null;
  included: boolean;
  reviewed: boolean;
  warnings: string[];
  createdAt: string;
};

type SourceDetail = Source & { content: string; headings: string[]; chunks: { id: string }[]; corrections: { at: string; note: string }[] };

type SearchHit = { id: string; source: string; locator: string; text: string; score: number; methods: string[] };

const panel = "rounded-[24px] border bg-[#ffffff] p-3";
const border = { borderColor: "rgba(183,198,194,0.4)" } as const;
const label = "mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-[#b7c6c2]";
const input = "sf-input";

export function KnowledgePanel({ project, onProject }: { project: ProjectBundle; onProject: (project: ProjectBundle) => void }) {
  const [sources, setSources] = useState<Source[]>([]);
  const [totals, setTotals] = useState({ sources: 0, chunks: 0, words: 0, review: 0 });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [detail, setDetail] = useState<SourceDetail | null>(null);
  const [editText, setEditText] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteTitle, setPasteTitle] = useState("My notes");
  const [pasteText, setPasteText] = useState("");
  const [coverage, setCoverage] = useState<CoverageReport | null>((project.coverage as CoverageReport | null) ?? null);
  const [ask, setAsk] = useState("");
  const [answer, setAnswer] = useState<{ answer: string; citations: { source: string; locators: string[]; quotes: string[] }[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const response = await apiFetch<{ sources: Source[]; totals: typeof totals }>(`/api/projects/${project.id}/knowledge`);
      setSources(response.sources);
      setTotals(response.totals);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not load project knowledge");
    }
  }, [project.id]);

  // Initial/project-change load; state is set from promise callbacks and stale responses are ignored.
  useEffect(() => {
    let cancelled = false;
    apiFetch<{ sources: Source[]; totals: typeof totals }>(`/api/projects/${project.id}/knowledge`)
      .then((response) => {
        if (cancelled) return;
        setSources(response.sources);
        setTotals(response.totals);
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError instanceof Error ? requestError.message : "Could not load project knowledge");
      });
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  const upload = async (files: FileList) => {
    setBusy("upload");
    setError(null);
    try {
      const form = new FormData();
      Array.from(files).forEach((file) => form.append("files", file));
      const response = await apiFetch<{ sources: Source[]; errors: { filename: string; message: string }[] }>(`/api/projects/${project.id}/knowledge`, {
        method: "POST",
        body: form,
      });
      const duplicates = response.sources.filter((source) => source.status === "ready").length;
      setNotice(`${duplicates} source(s) stored in full text. ${response.errors.length ? `${response.errors.length} rejected.` : ""}`);
      if (response.errors.length) setError(response.errors.map((entry) => `${entry.filename}: ${entry.message}`).join(" · "));
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Upload failed");
    } finally {
      setBusy(null);
    }
  };

  const addPaste = async () => {
    if (pasteText.trim().length < 40) {
      setError("Paste a little more text — at least a couple of sentences.");
      return;
    }
    setBusy("paste");
    setError(null);
    try {
      await apiFetch(`/api/projects/${project.id}/knowledge`, {
        method: "POST",
        body: JSON.stringify({ title: pasteTitle, text: pasteText }),
      });
      setPasteText("");
      setPasteOpen(false);
      setNotice("Pasted text stored in the context store with chunking and locators.");
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not store the text");
    } finally {
      setBusy(null);
    }
  };

  const search = async () => {
    if (!query.trim()) {
      setHits([]);
      return;
    }
    setBusy("search");
    try {
      const response = await apiFetch<{ search: { results: SearchHit[] } }>(`/api/projects/${project.id}/knowledge?q=${encodeURIComponent(query)}`);
      setHits(response.search.results);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Search failed");
    } finally {
      setBusy(null);
    }
  };

  const openDetail = async (sourceId: string) => {
    setBusy(sourceId);
    try {
      const response = await apiFetch<{ source: SourceDetail }>(`/api/projects/${project.id}/knowledge/${sourceId}`);
      setDetail(response.source);
      setEditText(response.source.content);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not open the source");
    } finally {
      setBusy(null);
    }
  };

  const saveCorrection = async () => {
    if (!detail) return;
    setBusy("save");
    try {
      await apiFetch(`/api/projects/${project.id}/knowledge/${detail.id}`, {
        method: "PATCH",
        body: JSON.stringify({ content: editText, note: "Manual correction in Knowledge panel" }),
      });
      setNotice("Corrected text saved; chunks rebuilt from your version.");
      setDetail(null);
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not save the correction");
    } finally {
      setBusy(null);
    }
  };

  const toggleIncluded = async (source: Source) => {
    setBusy(source.id);
    try {
      await apiFetch(`/api/projects/${project.id}/knowledge/${source.id}`, {
        method: "PATCH",
        body: JSON.stringify({ included: !source.included }),
      });
      await load();
    } finally {
      setBusy(null);
    }
  };

  const remove = async (source: Source) => {
    setBusy(source.id);
    try {
      await apiFetch(`/api/projects/${project.id}/knowledge/${source.id}`, { method: "DELETE" });
      setNotice(`Removed “${source.filename}” and its extracted text, chunks and metadata.`);
      if (detail?.id === source.id) setDetail(null);
      await load();
    } finally {
      setBusy(null);
    }
  };

  const runCoverage = async () => {
    setBusy("coverage");
    try {
      const response = await apiFetch<{ coverage: CoverageReport }>(`/api/projects/${project.id}/coverage`);
      setCoverage(response.coverage);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Coverage check failed");
    } finally {
      setBusy(null);
    }
  };

  const askProject = async () => {
    if (!ask.trim()) return;
    setBusy("ask");
    try {
      const response = await apiFetch<{ answer: string; citations: { source: string; locators: string[]; quotes: string[] }[] }>(`/api/projects/${project.id}/ask`, {
        method: "POST",
        body: JSON.stringify({ question: ask }),
      });
      setAnswer(response);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Question failed");
    } finally {
      setBusy(null);
    }
  };

  const regenerate = async () => {
    setBusy("generate");
    setError(null);
    try {
      const response = await apiFetch<{ project: ProjectBundle; result: { engine: string; slideCount: number; qualityScore: number } }>(
        `/api/projects/${project.id}/generate`,
        { method: "POST", body: JSON.stringify({ mode: "full" }) },
      );
      onProject(response.project);
      setNotice(`Deck regenerated from the full context store: ${response.result.slideCount} slides, ${response.result.engine === "gemini" ? "Gemini" : "structured"} copy.`);
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Regeneration failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className={panel} style={border}>
        <div className="flex items-center justify-between">
          <span className={label}>Project knowledge</span>
          <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#6d7a72]">{totals.sources} sources · {totals.chunks} chunks</span>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {[
            ["Sources", String(totals.sources)],
            ["Chunks", String(totals.chunks)],
            ["Needs review", String(totals.review)],
          ].map(([title, value]) => (
            <div key={title} className="sf-bento">
              <p className="text-[9px] font-bold uppercase tracking-[0.1em] text-[#b7c6c2]">{title}</p>
              <p className="mt-0.5 text-[14px] font-extrabold text-[#171e19]">{value}</p>
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button type="button" onClick={() => fileRef.current?.click()} disabled={Boolean(busy)} className="sf-btn sf-btn-primary" style={{ padding: "9px 14px", fontSize: 11 }}>
            {busy === "upload" ? "Processing…" : "＋ Add documents"}
          </button>
          <button type="button" onClick={() => setPasteOpen((value) => !value)} className="sf-btn sf-btn-secondary" style={{ padding: "9px 14px", fontSize: 11 }}>
            Paste long text
          </button>
          <button type="button" onClick={() => void regenerate()} disabled={Boolean(busy)} className="sf-btn sf-btn-dark" style={{ padding: "9px 14px", fontSize: 11 }}>
            {busy === "generate" ? "Generating…" : "Regenerate from all sources"}
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          multiple
          className="hidden"
          accept=".pdf,.docx,.pptx,.xlsx,.xls,.csv,.md,.markdown,.txt"
          onChange={(event) => {
            if (event.target.files?.length) void upload(event.target.files);
          }}
        />
        <p className="mt-1.5 text-[10px] font-semibold leading-snug text-[#6d7a72]">
          Full text is kept, not just vectors. Files are parsed in memory; only extracted text and metadata are stored.
        </p>
        {pasteOpen && (
          <div className="mt-2 space-y-1.5">
            <input className={input} value={pasteTitle} onChange={(event) => setPasteTitle(event.target.value)} placeholder="Source title" />
            <textarea className={`${input} sf-textarea`} value={pasteText} onChange={(event) => setPasteText(event.target.value)} placeholder="Paste chapters, meeting notes, drafts — up to 400,000 characters." />
            <button type="button" onClick={() => void addPaste()} disabled={Boolean(busy)} className="sf-btn sf-btn-primary w-full" style={{ padding: "9px 14px", fontSize: 11 }}>
              {busy === "paste" ? "Storing…" : "Add to project knowledge"}
            </button>
          </div>
        )}
        {error && <p className="mt-2 rounded-[12px] px-2 py-1.5 text-[10.5px] font-semibold" style={{ background: "rgba(202,0,19,0.07)", color: "#8f000e" }}>{error}</p>}
        {notice && <p className="mt-2 rounded-[12px] px-2 py-1.5 text-[10.5px] font-semibold" style={{ background: "rgba(183,198,194,0.22)", color: "#39463f" }}>{notice}</p>}
      </div>

      <div className={panel} style={border}>
        <span className={label}>Search all sources</span>
        <div className="flex gap-1.5">
          <input className={input} value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void search(); }} placeholder="Search terms, figures, definitions…" />
          <button type="button" onClick={() => void search()} className="sf-btn sf-btn-secondary shrink-0" style={{ padding: "9px 12px", fontSize: 11 }}>
            {busy === "search" ? "…" : "Search"}
          </button>
        </div>
        <div className="mt-2 space-y-1.5">
          {hits.map((hit) => (
            <div key={hit.id} className="rounded-[12px] border bg-white p-2" style={border}>
              <div className="flex items-center justify-between">
                <span className="truncate text-[10.5px] font-extrabold text-[#171e19]">{hit.source}</span>
                <span className="shrink-0 text-[9px] font-bold uppercase tracking-[0.08em] text-[#6d7a72]">{hit.locator} · {hit.score}</span>
              </div>
              <p className="mt-1 line-clamp-3 text-[10.5px] font-semibold leading-snug text-[#4c5a53]">{hit.text}</p>
              <p className="mt-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-[#8a978f]">{hit.methods.join(" + ") || "keyword"}</p>
            </div>
          ))}
          {query && !hits.length && busy !== "search" && <p className="text-[10.5px] font-semibold text-[#6d7a72]">No passage matches — nothing is invented to fill the gap.</p>}
        </div>
      </div>

      <div className={panel} style={border}>
        <span className={label}>Sources ({sources.length})</span>
        <div className="space-y-1.5">
          {sources.map((source) => (
            <div key={source.id} className="rounded-[12px] border bg-white p-2" style={border}>
              <div className="flex items-start justify-between gap-1.5">
                <button type="button" onClick={() => void openDetail(source.id)} className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-[11px] font-extrabold text-[#171e19]">{source.filename}</span>
                  <span className="block text-[9px] font-bold uppercase tracking-[0.08em] text-[#6d7a72]">
                    {source.sourceType} · {source.kind} · {source.chunkCount} chunks · {formatBytes(source.bytes)} · {timeAgo(source.createdAt)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void toggleIncluded(source)}
                  title={source.included ? "Exclude from generation" : "Include in generation"}
                  className="shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-[0.06em]"
                  style={source.included ? { background: "rgba(23,30,25,0.08)", color: "#171e19" } : { background: "rgba(183,198,194,0.3)", color: "#6d7a72" }}
                >
                  {source.included ? "in use" : "excluded"}
                </button>
                <button type="button" onClick={() => void remove(source)} className="shrink-0 px-1 text-[11px] font-bold text-[#ca0013]" title="Remove source">
                  ✕
                </button>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1">
                <span className="rounded-full px-1.5 py-0.5 text-[8.5px] font-extrabold uppercase tracking-[0.06em]" style={{ background: source.status === "ready" ? "rgba(183,198,194,0.25)" : "rgba(202,0,19,0.08)", color: source.status === "ready" ? "#39463f" : "#8f000e" }}>
                  {source.status === "ready" ? "processed" : "needs review"}
                </span>
                {source.ocrUsed && <span className="rounded-full bg-[#eeebe3] px-1.5 py-0.5 text-[8.5px] font-extrabold uppercase tracking-[0.06em] text-[#4c5a53]">OCR {source.ocrConfidence ?? "?"}%</span>}
                {source.numericSeries > 0 && <span className="rounded-full bg-[#eeebe3] px-1.5 py-0.5 text-[8.5px] font-extrabold uppercase tracking-[0.06em] text-[#4c5a53]">{source.numericSeries} series</span>}
                {source.reviewed && <span className="rounded-full bg-[#eeebe3] px-1.5 py-0.5 text-[8.5px] font-extrabold uppercase tracking-[0.06em] text-[#4c5a53]">corrected</span>}
              </div>
              {source.warnings.length > 0 && (
                <ul className="mt-1 space-y-0.5">
                  {source.warnings.slice(0, 2).map((warning) => (
                    <li key={warning} className="text-[9.5px] font-semibold leading-snug text-[#8f000e]">⚠ {warning}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          {sources.length === 0 && <p className="text-[10.5px] font-semibold leading-snug text-[#6d7a72]">No sources yet. Add PDFs, documents or notes and the deck will be grounded in them.</p>}
        </div>
      </div>

      <div className={panel} style={border}>
        <div className="flex items-center justify-between">
          <span className={label}>Coverage check</span>
          <button type="button" onClick={() => void runCoverage()} className="rounded-full border px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-[0.08em] text-[#171e19]" style={border}>
            {busy === "coverage" ? "…" : "Run"}
          </button>
        </div>
        {coverage ? (
          <div className="mt-1.5">
            <div className="flex items-center justify-between text-[10.5px] font-extrabold text-[#171e19]">
              <span>{coverage.score}% of source sections reached the deck</span>
              <span className="text-[#6d7a72]">{coverage.slides} slides</span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#eeebe3]">
              <div className="h-full rounded-full" style={{ width: `${coverage.score}%`, background: "#ca0013" }} />
            </div>
            <ul className="mt-2 space-y-1">
              {coverage.rows.slice(0, 8).map((row, index) => (
                <li key={`${row.source}-${index}`} className="flex items-start justify-between gap-2 text-[10px] font-semibold">
                  <span className="min-w-0 truncate text-[#171e19]">{row.section}</span>
                  <span className="shrink-0 font-extrabold uppercase tracking-[0.06em]" style={{ color: row.status === "covered" ? "#171e19" : row.status === "partial" ? "#8a5a1f" : "#ca0013" }}>
                    {row.status}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-[9.5px] font-semibold leading-snug text-[#6d7a72]">{coverage.note}</p>
          </div>
        ) : (
          <p className="mt-1 text-[10.5px] font-semibold text-[#6d7a72]">Run a coverage check to see which source sections reached the slides.</p>
        )}
      </div>

      <div className={panel} style={border}>
        <span className={label}>Ask your sources</span>
        <div className="flex gap-1.5">
          <input className={input} value={ask} onChange={(event) => setAsk(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void askProject(); }} placeholder="What do my sources say about…" />
          <button type="button" onClick={() => void askProject()} className="sf-btn sf-btn-primary shrink-0" style={{ padding: "9px 12px", fontSize: 11 }}>
            {busy === "ask" ? "…" : "Ask"}
          </button>
        </div>
        {answer && (
          <div className="mt-2 space-y-1.5">
            <p className="text-[10.5px] font-semibold leading-snug text-[#39463f]">{answer.answer}</p>
            {answer.citations.map((citation, index) => (
              <div key={`${citation.source}-${index}`} className="rounded-[12px] bg-[#eeebe3] p-2">
                <p className="text-[10px] font-extrabold text-[#171e19]">{citation.source} · {citation.locators.join(", ")}</p>
                {citation.quotes.map((quote) => (
                  <p key={quote} className="mt-0.5 line-clamp-3 text-[9.5px] font-semibold leading-snug text-[#4c5a53]">“{quote}”</p>
                ))}
              </div>
            ))}
            <p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-[#8a978f]">Extractive answer: quotes only, no generated facts.</p>
          </div>
        )}
      </div>

      {detail && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/50" onClick={() => setDetail(null)}>
          <div className="max-h-[88vh] overflow-hidden rounded-t-[40px] bg-white" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between border-b px-4 py-2.5" style={border}>
              <div className="min-w-0">
                <p className="truncate text-[12px] font-extrabold text-[#171e19]">{detail.filename}</p>
                <p className="text-[9px] font-bold uppercase tracking-[0.08em] text-[#6d7a72]">{detail.headings.length} headings · {detail.chunks.length} chunks · {detail.charCount.toLocaleString()} chars</p>
              </div>
              <button type="button" onClick={() => setDetail(null)} className="sf-btn sf-btn-secondary" style={{ padding: "7px 12px", fontSize: 10.5 }}>Close</button>
            </div>
            <div className="space-y-2 p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#b7c6c2]">Extracted text — correct OCR mistakes here</p>
              <textarea className={`${input} sf-textarea min-h-[180px]`} value={editText} onChange={(event) => setEditText(event.target.value)} />
              {detail.corrections.length > 0 && (
                <p className="text-[9.5px] font-semibold text-[#6d7a72]">{detail.corrections.length} correction(s) recorded</p>
              )}
              <button type="button" onClick={() => void saveCorrection()} disabled={Boolean(busy)} className="sf-btn sf-btn-primary w-full">
                {busy === "save" ? "Saving…" : "Save correction & rebuild chunks"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
