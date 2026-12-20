"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CapabilityReport, LayoutId, SlideContent, ThemeOverrides } from "@/lib/types";
import type { ProjectBundle } from "@/lib/repo";
import { SlideCanvas, setAtPath, type EditPath } from "@/components/SlideCanvas";
import { BarButton, ShortcutsPanel, SlideMenu, StudioBrand, StudioTour, ToastStack, type Toast } from "@/components/studio/StudioChrome";
import { setPref, useMounted, usePref } from "@/lib/ui-prefs";
import { Inspector, type InspectorTab } from "@/components/studio/Inspector";
import { EditingAnimation } from "@/components/studio/EditingAnimation";
import { LAYOUT_MAP } from "@/lib/layouts";
import { convertContentForLayout } from "@/lib/layout-intelligence";
import { apiFetch, formatBytes, timeAgo } from "@/lib/client-api";
import { ScriptPanel } from "@/components/studio/ScriptPanel";
import { Icon } from "@/components/icons";

type ProjectSummary = {
  id: string;
  title: string;
  themeId: string;
  status: string;
  engine: string;
  qualityScore: number | null;
  slideCount: number;
  updatedAt: string;
};

type DocumentSummary = {
  id: string;
  filename: string;
  kind: string;
  bytes: number;
  chunkCount: number;
  createdAt: string;
  projectId: string | null;
};

export function Studio({ initialProject, capabilities, initialOpen = null }: { initialProject: ProjectBundle; capabilities: CapabilityReport | null; initialOpen?: "script" | null }) {
  const router = useRouter();
  const [project, setProject] = useState<ProjectBundle>(initialProject);
  const [selectedId, setSelectedId] = useState<string | null>(initialProject.slides[0]?.id ?? null);
  const [tab, setTab] = useState<InspectorTab>("content");
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [allDocuments, setAllDocuments] = useState<DocumentSummary[]>([]);
  const [busy, setBusy] = useState<null | "generate" | "slide" | "export" | "validate">(null);
  const [status, setStatus] = useState<"saved" | "saving" | "dirty">("saved");
  const [error, setError] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  // ?open=script (from the script writer tool) lands with the full speech open.
  const [scriptOpen, setScriptOpen] = useState(initialOpen === "script");
  const closeScript = useCallback(() => setScriptOpen(false), []);

  // Light / dark is always the choice made on the home page (no switch here): the colours come from CSS keyed on
  // <html data-theme>, which is set before the first paint (globals.css, "Studio").
  const tourSeen = usePref("sf-studio-tour-v1", "0") === "1";
  const mounted = useMounted();
  const [tourOpen, setTourOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const showTour = mounted && (tourOpen || !tourSeen);
  const finishTour = useCallback(() => {
    setPref("sf-studio-tour-v1", "1");
    setTourOpen(false);
  }, []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);

  // Short, self-dismissing confirmations ("Saved ✓", "Exported ✓", "Slide deleted · Undo").
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);
  const dismissToast = useCallback((id: number) => setToasts((current) => current.filter((toast) => toast.id !== id)), []);
  const pushToast = useCallback(
    (message: string, options?: { tone?: Toast["tone"]; action?: Toast["action"]; duration?: number }) => {
      const id = ++toastSeq.current;
      setToasts((current) => [...current.slice(-2), { id, message, tone: options?.tone ?? "ok", action: options?.action }]);
      window.setTimeout(() => dismissToast(id), options?.duration ?? 4500);
    },
    [dismissToast],
  );
  const setNotice = useCallback((message: string | null) => {
    if (message) pushToast(message);
  }, [pushToast]);
  const [mobilePanel, setMobilePanel] = useState(false);
  const [editorBusy, setEditorBusy] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [history, setHistory] = useState<ProjectBundle["slides"][]>([]);
  const [future, setFuture] = useState<ProjectBundle["slides"][]>([]);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const titleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedSlide = useMemo(
    () => project.slides.find((slide) => slide.id === selectedId) ?? project.slides[0] ?? null,
    [project.slides, selectedId],
  );
  const selectedIndex = selectedSlide ? project.slides.findIndex((slide) => slide.id === selectedSlide.id) : -1;

  const refreshLists = useCallback(async () => {
    try {
      const [projectsResponse, documentsResponse] = await Promise.all([
        apiFetch<{ projects: ProjectSummary[] }>("/api/projects"),
        apiFetch<{ documents: DocumentSummary[] }>("/api/documents"),
      ]);
      setProjects(projectsResponse.projects);
      setAllDocuments(documentsResponse.documents);
    } catch {
      /* lists are non-critical */
    }
  }, []);

  // Initial list load; state is set from promise callbacks and ignored if the studio unmounted first.
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch<{ projects: ProjectSummary[] }>("/api/projects"),
      apiFetch<{ documents: DocumentSummary[] }>("/api/documents"),
    ])
      .then(([projectsResponse, documentsResponse]) => {
        if (cancelled) return;
        setProjects(projectsResponse.projects);
        setAllDocuments(documentsResponse.documents);
      })
      .catch(() => {
        /* lists are non-critical */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = useCallback(async () => {
    const response = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${project.id}`);
    setProject(response.project);
    if (!response.project.slides.some((slide) => slide.id === selectedId)) {
      setSelectedId(response.project.slides[0]?.id ?? null);
    }
    return response.project;
  }, [project.id, selectedId]);

  const applyProject = (next: ProjectBundle) => {
    setProject(next);
    setStatus("saved");
  };

  const pushHistory = () => {
    setHistory((previous) => [...previous.slice(-19), project.slides]);
    setFuture([]);
  };

  const persistSlide = useCallback(
    (slideId: string, content: SlideContent, extra?: { title?: string; notes?: string }) => {
      setStatus("saving");
      if (timers.current[slideId]) clearTimeout(timers.current[slideId]);
      timers.current[slideId] = setTimeout(async () => {
        try {
          const response = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${project.id}/slides/${slideId}`, {
            method: "PATCH",
            // The slide label (eyebrow) is stored on the slide too; send it so an on-slide edit is not lost on reload.
            body: JSON.stringify({ content, title: extra?.title ?? content.title, notes: extra?.notes, ...(content.eyebrow !== undefined ? { eyebrow: content.eyebrow || null } : {}) }),
          });
          setProject((current) => ({ ...current, slides: response.project.slides, revisions: response.project.revisions }));
          setStatus("saved");
        } catch (requestError) {
          setError(requestError instanceof Error ? requestError.message : "Autosave failed");
          setStatus("dirty");
        }
      }, 650);
    },
    [project.id],
  );

  const patchSelected = (content: SlideContent, extra?: { title?: string; notes?: string }) => {
    if (!selectedSlide) return;
    pushHistory();
    setStatus("dirty");
    setProject((current) => ({
      ...current,
      slides: current.slides.map((slide) =>
        slide.id === selectedSlide.id
          ? {
              ...slide,
              content,
              title: extra?.title ?? content.title,
              notes: extra?.notes ?? slide.notes,
              eyebrow: content.eyebrow ?? slide.eyebrow,
            }
          : slide,
      ),
    }));
    persistSlide(selectedSlide.id, content, extra);
  };

  /** Text edited directly on the slide. Empty list items are removed; an empty title is refused (a slide needs one). */
  const editOnCanvas = (path: EditPath, value: string) => {
    if (!selectedSlide) return;
    const [head] = path;
    if (head === "title") {
      if (!value) {
        setError("A slide needs a title — the previous title was kept.");
        return;
      }
      patchSelected({ ...selectedSlide.content, title: value }, { title: value });
      return;
    }
    const last = path[path.length - 1];
    let content: SlideContent;
    if (!value && typeof last === "number") {
      const parentPath = path.slice(0, -1);
      const parent = parentPath.reduce<unknown>((node, key) => (node as Record<string | number, unknown> | undefined)?.[key], selectedSlide.content);
      content = Array.isArray(parent) ? setAtPath(selectedSlide.content, parentPath, parent.filter((_, index) => index !== last)) : selectedSlide.content;
    } else {
      content = setAtPath(selectedSlide.content, path, value);
    }
    patchSelected(content);
  };

  const patchLayout = async (layout: LayoutId) => {
    if (!selectedSlide) return;
    // Content-aware switch: derive the structure the new layout renders from the text already on the
    // slide (existing fields are never removed, so switching back loses nothing). Without this, most
    // layouts rendered an empty body. Data-heavy layouts (chart, diagram, …) are never auto-filled.
    const conversion = convertContentForLayout(selectedSlide.content, layout, selectedSlide.layout);
    const content = conversion.converted ? conversion.content : undefined;
    pushHistory();
    setProject((current) => ({
      ...current,
      slides: current.slides.map((slide) => (slide.id === selectedSlide.id ? { ...slide, layout, ...(content ? { content } : {}) } : slide)),
    }));
    try {
      const response = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${project.id}/slides/${selectedSlide.id}`, {
        method: "PATCH",
        body: JSON.stringify(content ? { layout, content } : { layout }),
      });
      setProject(response.project);
      if (conversion.notes.length) setNotice(`${LAYOUT_MAP[layout]?.label ?? layout}: ${conversion.notes.join(" ")}`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not change layout");
    }
  };

  const updateProject = async (patch: Record<string, unknown>, message?: string) => {
    try {
      const response = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${project.id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      setProject(response.project);
      if (message) setNotice(message);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not update deck");
    }
  };

  const changeTheme = (themeId: string) => {
    const theme = { ...project.theme };
    void theme;
    setProject((current) => {
      const overrides = current.themeOverrides as ThemeOverrides;
      return { ...current, themeId, themeOverrides: overrides, theme: { ...current.theme } };
    });
    void updateProject({ themeId, themeOverrides: project.themeOverrides }, `Theme switched to ${themeId}.`);
    void refresh();
  };

  const changeOverrides = (overrides: ThemeOverrides) => {
    setProject((current) => ({ ...current, themeOverrides: overrides as Record<string, unknown> }));
    void updateProject({ themeOverrides: overrides });
    void refresh();
  };

  const addSlide = async () => {
    await flushPendingDelete();
    pushHistory();
    try {
      const response = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${project.id}/slides`, {
        method: "POST",
        body: JSON.stringify({ action: "add" }),
      });
      setProject(response.project);
      setSelectedId(response.project.slides[response.project.slides.length - 1]?.id ?? null);
      setNotice("Slide added. Edit it in the Content panel.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not add a slide");
    }
  };

  const duplicateSlide = async () => {
    if (!selectedSlide) return;
    await flushPendingDelete();
    pushHistory();
    try {
      const response = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${project.id}/slides`, {
        method: "POST",
        body: JSON.stringify({ action: "duplicate", slideId: selectedSlide.id }),
      });
      setProject(response.project);
      setNotice("Slide duplicated.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not duplicate the slide");
    }
  };

  /**
   * Delete with Undo: the slide disappears at once, and the server delete is only sent after the Undo window (6 s),
   * or immediately before any other deck-wide action, page exit or a second delete — so Undo always really restores it.
   */
  const pendingDelete = useRef<{ slideId: string; slides: ProjectBundle["slides"]; timer: ReturnType<typeof setTimeout> } | null>(null);

  const commitDelete = useCallback(
    async (slideId: string) => {
      try {
        const response = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${project.id}/slides/${slideId}`, { method: "DELETE" });
        setProject((current) => ({ ...response.project, slides: response.project.slides.length ? response.project.slides : current.slides }));
      } catch (requestError) {
        setError(requestError instanceof Error ? requestError.message : "Could not delete the slide");
        void refresh();
      }
    },
    [project.id, refresh],
  );

  const flushPendingDelete = useCallback(async () => {
    const pending = pendingDelete.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingDelete.current = null;
    await commitDelete(pending.slideId);
  }, [commitDelete]);

  // Leaving the page within the Undo window still deletes the slide (keepalive request survives navigation).
  useEffect(() => {
    const onLeave = () => {
      const pending = pendingDelete.current;
      if (!pending) return;
      void fetch(`/api/projects/${project.id}/slides/${pending.slideId}`, { method: "DELETE", keepalive: true });
      pendingDelete.current = null;
    };
    window.addEventListener("pagehide", onLeave);
    return () => {
      window.removeEventListener("pagehide", onLeave);
      onLeave();
    };
  }, [project.id]);

  const deleteSlide = async () => {
    if (!selectedSlide) return;
    if (project.slides.length <= 1) {
      setError("A deck needs at least one slide.");
      return;
    }
    await flushPendingDelete();
    const removed = selectedSlide;
    const before = project.slides;
    const remaining = before.filter((slide) => slide.id !== removed.id);
    setProject((current) => ({ ...current, slides: current.slides.filter((slide) => slide.id !== removed.id) }));
    setSelectedId(remaining[Math.max(0, selectedIndex - 1)]?.id ?? remaining[0]?.id ?? null);
    const timer = setTimeout(() => {
      if (pendingDelete.current?.slideId === removed.id) {
        pendingDelete.current = null;
        void commitDelete(removed.id);
      }
    }, 6000);
    pendingDelete.current = { slideId: removed.id, slides: before, timer };
    pushToast(`Deleted “${removed.title.slice(0, 48)}”`, {
      tone: "info",
      duration: 6000,
      action: {
        label: "Undo",
        onClick: () => {
          const pending = pendingDelete.current;
          if (!pending || pending.slideId !== removed.id) return;
          clearTimeout(pending.timer);
          pendingDelete.current = null;
          setProject((current) => ({ ...current, slides: pending.slides }));
          setSelectedId(removed.id);
          pushToast("Slide restored");
        },
      },
    });
  };

  const moveSlide = async (direction: -1 | 1) => {
    if (!selectedSlide) return;
    const target = selectedIndex + direction;
    if (target < 0 || target >= project.slides.length) return;
    await flushPendingDelete();
    pushHistory();
    const reordered = [...project.slides];
    const [moved] = reordered.splice(selectedIndex, 1);
    reordered.splice(target, 0, moved);
    setProject((current) => ({ ...current, slides: reordered.map((slide, index) => ({ ...slide, position: index })) }));
    try {
      const response = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${project.id}/slides`, {
        method: "PUT",
        body: JSON.stringify({ order: reordered.map((slide) => slide.id) }),
      });
      setProject(response.project);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not reorder slides");
    }
  };

  const runGeneration = async (mode: "full" | "slides") => {
    if (busy) return;
    await flushPendingDelete();
    setBusy("generate");
    setError(null);
    setNotice(null);
    try {
      const response = await apiFetch<{
        project: ProjectBundle;
        result: { engine: string; slideCount: number; qualityScore: number; warnings: string[]; aiMessage: string | null };
      }>(`/api/projects/${project.id}/generate`, {
        method: "POST",
        body: JSON.stringify({ mode, slideIds: mode === "slides" && selectedSlide ? [selectedSlide.id] : [] }),
      });
      applyProject(response.project);
      setSelectedId(response.project.slides[0]?.id ?? null);
      setNotice(
        `${mode === "full" ? "Deck rewritten" : "Slide rewritten"} · ${response.result.slideCount} slides · quality ${response.result.qualityScore}/100`,
      );
      if (response.result.warnings.length) setError(response.result.warnings.slice(0, 2).join(" "));
      void refreshLists();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Generation failed");
      void refresh();
    } finally {
      setBusy(null);
    }
  };

  const regenerateSelected = async () => {
    if (!selectedSlide) return;
    setBusy("slide");
    setError(null);
    try {
      const response = await apiFetch<{ project: ProjectBundle; result: { engine: string; qualityScore: number } }>(
        `/api/projects/${project.id}/slides/${selectedSlide.id}`,
        { method: "POST" },
      );
      applyProject(response.project);
      setNotice("Slide rewritten. Other slides were not changed.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Slide regeneration failed");
    } finally {
      setBusy(null);
    }
  };

  const exportDeck = async () => {
    if (busy) return;
    await flushPendingDelete();
    setBusy("export");
    setError(null);
    try {
      const response = await apiFetch<{
        export: { exportId: string; filename: string; bytes: number; slideCount: number; validation: { score: number; integrity?: { ok: boolean } } };
        project: ProjectBundle;
      }>(`/api/projects/${project.id}/export`, { method: "POST" });
      applyProject(response.project);
      setNotice(`Exported ${response.export.filename} · ${response.export.slideCount} editable slides · ${formatBytes(response.export.bytes)} · ${response.export.validation.integrity?.ok ? "archive verified" : "archive attention"}.`);
      void refreshLists();
      // Success only: the download page starts the download itself and hosts the (optional) ad area.
      router.push(`/download/${project.id}/${response.export.exportId}?auto=1`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Export failed");
    } finally {
      setBusy(null);
    }
  };

  const runSlideEdit = async (command: string, scope: "slide" | "selected" | "all", instruction?: string) => {
    if (!selectedSlide || editorBusy) return;
    setEditorBusy(true);
    setError(null);
    try {
      const response = await apiFetch<{ project: ProjectBundle; results: { title: string; changed: boolean; message: string; engine: string }[] }>(
        `/api/projects/${project.id}/slides/${selectedSlide.id}/edit`,
        { method: "POST", body: JSON.stringify({ command, scope, instruction }) },
      );
      setProject(response.project);
      const changed = response.results.filter((result) => result.changed).length;
      setNotice(`${changed} slide(s) updated · ${response.results[0]?.message ?? ""}`);
      void refreshLists();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Slide edit failed");
    } finally {
      setEditorBusy(false);
    }
  };

  const validateDeck = async () => {
    if (busy) return;
    await flushPendingDelete();
    setBusy("validate");
    setError(null);
    try {
      const response = await apiFetch<{ project: ProjectBundle; issues: unknown[]; repaired: number }>(`/api/projects/${project.id}/validate`, {
        method: "POST",
        body: JSON.stringify({ repair: true }),
      });
      applyProject(response.project);
      setNotice(`Inspection complete: ${response.issues.length} issue(s), ${response.repaired} slide(s) repaired, export rebuilt.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Inspection failed");
    } finally {
      setBusy(null);
    }
  };

  const uploadDocuments = async (files: FileList) => {
    const form = new FormData();
    Array.from(files).forEach((file) => form.append("files", file));
    form.append("projectId", project.id);
    setStatus("saving");
    try {
      const response = await apiFetch<{ documents: unknown[]; errors: { filename: string; message: string }[] }>("/api/documents", {
        method: "POST",
        body: form,
      });
      await refresh();
      void refreshLists();
      setNotice(`${response.documents.length} document(s) extracted. Regenerate the deck to ground it in this evidence.`);
      if (response.errors.length) setError(response.errors.map((entry) => `${entry.filename}: ${entry.message}`).join(" · "));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Upload failed");
    } finally {
      setStatus("saved");
    }
  };

  const undo = async () => {
    const previous = history[history.length - 1];
    if (!previous) return;
    await flushPendingDelete();
    setFuture((current) => [project.slides, ...current]);
    setHistory((current) => current.slice(0, -1));
    setProject((current) => ({ ...current, slides: previous }));
    try {
      const response = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${project.id}/slides`, {
        method: "PATCH",
        body: JSON.stringify({
          updates: previous.map((slide) => ({ id: slide.id, title: slide.title, notes: slide.notes, content: slide.content, layout: slide.layout })),
        }),
      });
      setProject(response.project);
      setNotice("Undone.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Undo failed");
    }
  };

  const redo = async () => {
    const next = future[0];
    if (!next) return;
    await flushPendingDelete();
    setHistory((current) => [...current, project.slides]);
    setFuture((current) => current.slice(1));
    setProject((current) => ({ ...current, slides: next }));
    try {
      const response = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${project.id}/slides`, {
        method: "PATCH",
        body: JSON.stringify({
          updates: next.map((slide) => ({ id: slide.id, title: slide.title, notes: slide.notes, content: slide.content, layout: slide.layout })),
        }),
      });
      setProject(response.project);
      setNotice("Redone.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Redo failed");
    }
  };

  // Keyboard shortcuts. Always ignored while the user is typing (inputs, text areas, on-slide text).
  const shortcutActions = useRef({ undo, redo, duplicateSlide, deleteSlide, moveSlide });
  useEffect(() => {
    shortcutActions.current = { undo, redo, duplicateSlide, deleteSlide, moveSlide };
  });
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewOpen(false);
      if (previewOpen) {
        if (event.key === "ArrowRight") setPreviewIndex((index) => Math.min(project.slides.length - 1, index + 1));
        if (event.key === "ArrowLeft") setPreviewIndex((index) => Math.max(0, index - 1));
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (busy || scriptOpen || helpOpen) return;
      const mod = event.ctrlKey || event.metaKey;
      const actions = shortcutActions.current;
      const key = event.key.toLowerCase();
      if (mod && key === "z" && !event.shiftKey) {
        event.preventDefault();
        void actions.undo();
      } else if (mod && (key === "y" || (key === "z" && event.shiftKey))) {
        event.preventDefault();
        void actions.redo();
      } else if (mod && key === "d") {
        event.preventDefault();
        void actions.duplicateSlide();
      } else if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        event.preventDefault();
        void actions.moveSlide(event.key === "ArrowUp" ? -1 : 1);
      } else if (!mod && !event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        event.preventDefault();
        const next = project.slides[Math.min(project.slides.length - 1, Math.max(0, selectedIndex + (event.key === "ArrowUp" ? -1 : 1)))];
        if (next) setSelectedId(next.id);
      } else if (event.key === "Delete" && !mod) {
        event.preventDefault();
        void actions.deleteSlide();
      } else if (event.key === "?") {
        event.preventDefault();
        setHelpOpen(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [previewOpen, project.slides, selectedIndex, busy, scriptOpen, helpOpen]);

  const latestExport = project.exports[0];

  return (
    <div className="sf-studio flex h-screen flex-col gap-2 overflow-hidden p-2 text-[#eeebe3] lg:gap-3 lg:p-3">
      <header className="st-card flex shrink-0 flex-wrap items-center gap-2 rounded-[28px] px-3 py-2">
        <StudioBrand compact />
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <input
            className="min-w-0 flex-1 rounded-full border border-transparent bg-transparent px-3 py-1.5 text-[14px] font-extrabold text-[#ffffff] hover:border-[rgba(183,198,194,0.3)] focus:border-[#ca0013] focus:outline-none"
            value={project.title}
            onChange={(event) => {
              const title = event.target.value;
              setProject((current) => ({ ...current, title }));
              if (titleTimer.current) clearTimeout(titleTimer.current);
              titleTimer.current = setTimeout(() => {
                void updateProject({ title });
              }, 700);
            }}
          />
          <span className="hidden rounded-full bg-[rgba(255,255,255,0.07)] px-2.5 py-1 text-[10.5px] font-extrabold text-[#d3ddd7] xl:block">
            {project.slides.length} slides · quality {project.qualityScore ?? "—"}/100
          </span>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] font-extrabold ${status === "saved" ? "text-[#8ad4a8]" : status === "saving" ? "text-[#d3ddd7]" : "text-[#f3d3a4]"}`}
            aria-live="polite"
          >
            {status === "saving" ? (
              <>
                <span className="h-2.5 w-2.5 rounded-full border-2 border-[#d3ddd7] border-t-transparent spin-slow" aria-hidden /> Saving…
              </>
            ) : status === "dirty" ? (
              "● Not saved yet"
            ) : (
              "✓ Saved"
            )}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <BarButton icon="↶" label="Undo" tip="Undo (Ctrl+Z)" hideLabel onClick={() => void undo()} disabled={!history.length || Boolean(busy)} />
          <BarButton icon="↷" label="Redo" tip="Redo (Ctrl+Y)" hideLabel onClick={() => void redo()} disabled={!future.length || Boolean(busy)} />
          <SlideMenu
            disabled={Boolean(busy)}
            items={[
              { icon: "＋", label: "Add a slide", onClick: () => void addSlide() },
              { icon: "⧉", label: "Duplicate slide", shortcut: "Ctrl+D", onClick: () => void duplicateSlide(), disabled: !selectedSlide },
              { icon: "↑", label: "Move up", shortcut: "Alt+↑", onClick: () => void moveSlide(-1), disabled: selectedIndex <= 0 },
              { icon: "↓", label: "Move down", shortcut: "Alt+↓", onClick: () => void moveSlide(1), disabled: selectedIndex < 0 || selectedIndex >= project.slides.length - 1 },
              { icon: "✕", label: "Delete slide", shortcut: "Del", onClick: () => void deleteSlide(), disabled: !selectedSlide || project.slides.length <= 1, danger: true },
            ]}
          />
          <BarButton
            icon="↻"
            label={busy === "generate" ? "Rewriting…" : "Rewrite deck"}
            tip="Write the whole deck again from your topic and sources"
            onClick={() => void runGeneration("full")}
            disabled={Boolean(busy)}
          />
          <BarButton
            icon="⛶"
            label="Preview"
            tip="Look through the slides full-size"
            onClick={() => {
              setPreviewIndex(Math.max(0, selectedIndex));
              setPreviewOpen(true);
            }}
          />
          <span className="mx-0.5 hidden h-6 w-px bg-[rgba(183,198,194,0.3)] sm:block" aria-hidden />
          <BarButton icon={<Icon name="play" size={14} strokeWidth={2.2} />} label="Present" tip="Show your slides full-screen" variant="strong" href={`/present/${project.id}`} />
          <BarButton icon={<Icon name="script" size={14} strokeWidth={2.2} />} label="Script" tip="The complete speech for this deck, with timings" variant="strong" onClick={() => setScriptOpen(true)} />
          <button
            type="button"
            onClick={() => setMobilePanel(true)}
            className="rounded-full border border-[rgba(183,198,194,0.32)] px-3 py-[7px] text-[12.5px] font-extrabold text-[#eeebe3] lg:hidden"
          >
            Edit
          </button>
          <BarButton
            icon={<Icon name="download" size={14} strokeWidth={2.4} />}
            label={busy === "export" ? "Exporting…" : "Export PPTX"}
            tip="Download an editable PowerPoint file"
            variant="primary"
            onClick={() => void exportDeck()}
            disabled={Boolean(busy)}
          />
          <BarButton icon={<Icon name="help" size={15} strokeWidth={2.2} />} label="Help" tip="Keyboard shortcuts and the quick tour" hideLabel onClick={() => setHelpOpen(true)} />
        </div>
      </header>

      {error && (
        <div className="flex shrink-0 items-center justify-between gap-3 rounded-[20px] border border-[rgba(202,0,19,0.45)] bg-[rgba(202,0,19,0.16)] px-4 py-2 text-[12px] font-semibold text-[#ffb3bd]" role="alert">
          <span className="min-w-0 flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-[11px] font-semibold uppercase tracking-wider opacity-80 hover:opacity-100">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 lg:grid-cols-[224px_168px_minmax(0,1fr)_332px] lg:gap-3">
        <aside className="st-card hidden min-h-0 flex-col overflow-hidden rounded-[28px] lg:flex">
          <div className="scroll-thin flex-1 overflow-y-auto p-3">
            <Link
              href="/"
              className="mb-3 flex items-center justify-center gap-1.5 rounded-full border-2 border-[rgba(202,0,19,0.55)] px-2 py-2 text-[12px] font-black text-[#ffb3bd] transition hover:-translate-y-px hover:bg-[rgba(202,0,19,0.08)]"
            >
              + New presentation
            </Link>
            <p className="mono-label mb-1.5 px-1 text-[#8a978f]">Your decks</p>
            <div className="mb-4 space-y-1">
              {projects.slice(0, 8).map((item) => (
                <Link
                  key={item.id}
                  href={`/studio/${item.id}`}
                  className={`block rounded-[14px] px-2.5 py-2 text-[11.5px] font-bold transition ${item.id === project.id ? "bg-[rgba(255,255,255,0.07)] text-[#ffffff]" : "text-[#b7c6c2] hover:bg-[rgba(255,255,255,0.035)]"}`}
                >
                  <span className="line-clamp-2 leading-snug">{item.title}</span>
                  <span className="mt-0.5 block text-[9px] font-bold uppercase tracking-wider text-[#8a978f]">
                    {item.slideCount} slides · {timeAgo(item.updatedAt)}
                  </span>
                </Link>
              ))}
              {projects.length === 0 && <p className="px-1 text-[10.5px] text-[#8a978f]">No decks yet.</p>}
            </div>

            <p className="mono-label mb-1.5 px-1 text-[#8a978f]">Downloads</p>
            <div className="mb-4 space-y-1">
              {project.exports.slice(0, 5).map((item) => (
                <a
                  key={item.id}
                  href={`/api/projects/${project.id}/export/${item.id}`}
                  className="block rounded-[14px] px-2.5 py-1.5 text-[10.5px] font-bold text-[#b7c6c2] hover:bg-[rgba(255,255,255,0.035)] hover:text-[#eeebe3]"
                >
                  <span className="block truncate">{item.filename}</span>
                  <span className="text-[9px] uppercase tracking-wider text-[#8a978f]">
                    {item.slideCount} slides · {formatBytes(item.bytes)}
                  </span>
                </a>
              ))}
              {project.exports.length === 0 && <p className="px-1 text-[10.5px] text-[#8a978f]">Nothing downloaded yet.</p>}
            </div>

          </div>
          <div className="shrink-0 border-t border-[rgba(183,198,194,0.26)] p-3">
            <p className="text-[10.5px] font-semibold leading-relaxed text-[#8a978f]">Your changes save automatically.</p>
          </div>
        </aside>

        <div className="st-card flex min-h-0 flex-col overflow-hidden rounded-[28px]">
          <div className="flex shrink-0 items-center justify-between px-3.5 pb-2 pt-3">
            <span className="mono-label text-[#8a978f]">Slides</span>
            <button type="button" onClick={() => void addSlide()} className="grid h-6 w-6 place-items-center rounded-full bg-[#ca0013] text-[14px] font-black leading-none text-white transition hover:bg-[#a80010]" title="Add slide" aria-label="Add slide">
              +
            </button>
          </div>
          <div className="scroll-thin flex min-h-0 flex-1 gap-2 overflow-x-auto overflow-y-auto px-2.5 pb-3 lg:flex-col lg:overflow-x-hidden">
            {project.slides.map((slide, index) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => setSelectedId(slide.id)}
                className={`group relative w-40 shrink-0 overflow-hidden rounded-[12px] border text-left transition lg:w-full ${slide.id === selectedSlide?.id ? "border-[#ca0013] ring-2 ring-[rgba(202,0,19,0.22)]" : "border-[rgba(183,198,194,0.22)] hover:border-[#ca0013]"}`}
              >
                <div className="overflow-hidden">
                  <SlideCanvas slide={slide} theme={project.theme} page={index + 1} total={project.slides.length} deckTitle={project.title} />
                </div>
                <div className="flex items-center gap-1 px-2 py-1">
                  <span className="text-[9px] font-bold text-[#8a978f]">{String(index + 1).padStart(2, "0")}</span>
                  <span className="truncate text-[9.5px] font-bold text-[#b7c6c2]">{LAYOUT_MAP[slide.layout]?.label ?? slide.layout}</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        <main className="st-stage flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[28px]">
          <div className="scroll-thin flex min-h-0 flex-1 flex-col items-center overflow-y-auto p-4 lg:p-6">
            <div className="flex w-full max-w-[1000px] items-center justify-between pb-2">
              <span className="mono-label text-[#8a978f]">
                {selectedSlide ? `Slide ${selectedIndex + 1} of ${project.slides.length}` : "No slide selected"}
                {selectedSlide && <span className="ml-2 normal-case tracking-normal text-[#9aa8a2]">· Click any text to change it</span>}
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-[#8a978f]">{project.theme.name}</span>
              </div>
            </div>
            <div className="relative w-full max-w-[1000px] overflow-hidden rounded-[16px] shadow-[0_28px_60px_-22px_rgba(0,0,0,0.45)] ring-1 ring-[rgba(183,198,194,0.3)]">
              {(busy === "generate" || busy === "slide" || editorBusy) && (
                <div className="absolute inset-0 z-10 grid place-items-center" style={{ background: "rgba(23,30,25,0.42)", backdropFilter: "blur(2px)" }}>
                  <div className="rounded-[16px] bg-[#171e19] p-1.5 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.6)]">
                    <EditingAnimation label={busy === "generate" ? "Rewriting your deck…" : busy === "slide" ? "Rewriting this slide…" : "Applying your change…"} />
                  </div>
                </div>
              )}
              {selectedSlide ? (
                <SlideCanvas
                  // Remount per slide so an unfinished on-slide edit never carries over to another slide.
                  key={selectedSlide.id}
                  slide={selectedSlide}
                  theme={project.theme}
                  page={selectedIndex + 1}
                  total={project.slides.length}
                  deckTitle={project.title}
                  onEdit={busy ? undefined : editOnCanvas}
                />
              ) : (
                <div className="grid aspect-video w-full place-items-center bg-[#151a20] text-[12px] text-[#8a978f]">Generate or add a slide to begin.</div>
              )}
            </div>
            {error && <p className="mt-3 w-full max-w-[1000px] rounded-full border border-[rgba(202,0,19,0.45)] bg-[rgba(202,0,19,0.16)] p-2 text-[11px] text-[#ffb3bd]">{error}</p>}
          </div>
          {busy && (
            <div className="flex shrink-0 items-center gap-3 border-t border-[rgba(183,198,194,0.26)] bg-[#1f2a23] px-4 py-2 text-[11px] text-[#d3ddd7]">
              <span className="h-3 w-3 rounded-full border-2 border-[#ca0013] border-t-transparent spin-slow" />
              {busy === "generate"
                ? "Rewriting your deck: reading sources, writing slides, designing, checking… this takes a few seconds."
                : busy === "slide"
                  ? "Rewriting this slide only — the rest of the deck stays as it is."
                  : busy === "export"
                    ? "Building your PowerPoint file and checking it opens correctly…"
                    : "Checking every slide for layout problems and fixing them…"}
            </div>
          )}
        </main>

        <div className="st-card hidden min-h-0 overflow-hidden rounded-[28px] lg:block">
          <Inspector
            project={project}
            selectedSlide={selectedSlide}
            capabilities={capabilities}
            tab={tab}
            setTab={setTab}
            busy={Boolean(busy)}
            onPatchSlide={patchSelected}
            onRegenerateSlide={() => void regenerateSelected()}
            onThemeChange={changeTheme}
            onThemeOverride={changeOverrides}
            onLayoutChange={(layout) => void patchLayout(layout)}
            onValidate={() => void validateDeck()}
            onUpload={(files) => void uploadDocuments(files)}
            onProjectReload={(next) => {
              setProject(next);
              setNotice("Deck restored from history.");
              void refreshLists();
            }}
            onEditSlide={(command, scope, instruction) => void runSlideEdit(command, scope, instruction)}
            editorBusy={editorBusy}
            onSelectSlide={(slideId) => setSelectedId(slideId)}
            onPatchSlideRaw={(content) => {
              if (!selectedSlide) return;
              setProject((current) => ({
                ...current,
                slides: current.slides.map((slide) => (slide.id === selectedSlide.id ? { ...slide, content, title: content.title } : slide)),
              }));
            }}
          />
        </div>
      </div>

      {mobilePanel && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/50 lg:hidden" onClick={() => setMobilePanel(false)}>
          <div className="max-h-[86vh] overflow-hidden rounded-t-[40px] bg-[#171e19]" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[rgba(183,198,194,0.26)] px-4 py-2.5">
              <span className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#b7c6c2]">Slide controls</span>
              <button type="button" onClick={() => setMobilePanel(false)} className="rounded-full border border-[rgba(183,198,194,0.32)] px-3 py-1 text-[11px] font-bold text-[#eeebe3]">
                Done
              </button>
            </div>
            <div className="h-[70vh]">
              <Inspector
                project={project}
                selectedSlide={selectedSlide}
                capabilities={capabilities}
                tab={tab}
                setTab={setTab}
                busy={Boolean(busy)}
                onPatchSlide={patchSelected}
                onRegenerateSlide={() => void regenerateSelected()}
                onThemeChange={changeTheme}
                onThemeOverride={changeOverrides}
                onLayoutChange={(layout) => void patchLayout(layout)}
                onValidate={() => void validateDeck()}
                onUpload={(files) => void uploadDocuments(files)}
                onProjectReload={(next) => {
                  setProject(next);
                  setNotice("Deck restored from history.");
                  void refreshLists();
                }}
                onEditSlide={(command, scope, instruction) => void runSlideEdit(command, scope, instruction)}
                editorBusy={editorBusy}
                onSelectSlide={(slideId) => setSelectedId(slideId)}
                onPatchSlideRaw={(content) => {
                  if (!selectedSlide) return;
                  setProject((current) => ({
                    ...current,
                    slides: current.slides.map((slide) => (slide.id === selectedSlide.id ? { ...slide, content, title: content.title } : slide)),
                  }));
                }}
              />
            </div>
          </div>
        </div>
      )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      {showTour && <StudioTour onDone={finishTour} />}
      {helpOpen && <ShortcutsPanel onClose={closeHelp} onTour={() => setTourOpen(true)} />}

      {scriptOpen && (
        <ScriptPanel
          projectId={project.id}
          onClose={closeScript}
          onJump={(index) => {
            const target = project.slides[index];
            if (target) setSelectedId(target.id);
            setScriptOpen(false);
          }}
        />
      )}

      {previewOpen && (
        <div className="studio-keep-dark fixed inset-0 z-50 flex flex-col bg-[#0e1410]/96 p-4 backdrop-blur">
          <div className="flex items-center justify-between pb-3">
            <div>
              <p className="mono-label text-[#8a978f]">Presentation preview</p>
              <p className="text-[13px] text-[#ffffff]">{project.title}</p>
            </div>
            <div className="flex items-center gap-2">
              <a href={`/present/${project.id}`} target="_blank" rel="noreferrer" className="rounded-full border border-[rgba(183,198,194,0.32)] px-2.5 py-1.5 text-[11px] text-[#eeebe3]">
                Presenter mode
              </a>
              <a
                href={latestExport ? `/api/projects/${project.id}/export/${latestExport.id}` : "#"}
                onClick={(event) => {
                  if (!latestExport) event.preventDefault();
                }}
                className="rounded-full border border-[rgba(183,198,194,0.32)] px-2.5 py-1.5 text-[11px] text-[#eeebe3]"
              >
                {latestExport ? `Download ${latestExport.filename}` : "Export first"}
              </a>
              <button type="button" onClick={() => setPreviewOpen(false)} className="rounded-full bg-[#ca0013] px-3 py-1.5 text-[11px] font-semibold text-white">
                Close (Esc)
              </button>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3">
            {project.slides[previewIndex] && (
              <div className="w-full max-w-[1180px] overflow-hidden rounded shadow-[0_30px_90px_rgba(0,0,0,0.7)] ring-1 ring-white/10">
                <SlideCanvas
                  slide={project.slides[previewIndex]}
                  theme={project.theme}
                  page={previewIndex + 1}
                  total={project.slides.length}
                  deckTitle={project.title}
                />
              </div>
            )}
            <div className="flex w-full max-w-[1180px] items-center justify-between">
              <button
                type="button"
                onClick={() => setPreviewIndex((index) => Math.max(0, index - 1))}
                className="rounded-full border border-[rgba(183,198,194,0.32)] px-3 py-1.5 text-[11px] text-[#eeebe3]"
              >
                ← Previous
              </button>
              <span className="text-[11px] text-[#b7c6c2]">
                {previewIndex + 1} / {project.slides.length} · {LAYOUT_MAP[project.slides[previewIndex]?.layout ?? "bullets"]?.label}
              </span>
              <button
                type="button"
                onClick={() => setPreviewIndex((index) => Math.min(project.slides.length - 1, index + 1))}
                className="rounded-full border border-[rgba(183,198,194,0.32)] px-3 py-1.5 text-[11px] text-[#eeebe3]"
              >
                Next →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
