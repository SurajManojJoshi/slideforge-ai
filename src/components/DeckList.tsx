"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/client-api";
import { ToastStack, type Toast } from "@/components/studio/StudioChrome";

type Project = { id: string; title: string; topic: string; slideCount: number; qualityScore: number | null; updatedAt: string };

function shortAgo(iso: string) {
  const minutes = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

export function DeckList({ initial }: { initial: Project[] }) {
  const router = useRouter();
  const [decks, setDecks] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const duplicate = async (deck: Project) => {
    setBusy(deck.id);
    setError(null);
    try {
      const response = await apiFetch<{ project: { id: string; title: string; slideCount: number } }>(`/api/projects/${deck.id}/duplicate`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setDecks((current) => [
        {
          id: response.project.id,
          title: response.project.title,
          topic: deck.topic,
          slideCount: response.project.slideCount,
          qualityScore: deck.qualityScore,
          updatedAt: new Date().toISOString(),
        },
        ...current,
      ]);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not duplicate the deck");
    } finally {
      setBusy(null);
    }
  };

  // Delete = confirm in place, then a 6-second Undo window before the deck is really removed on the server.
  const [confirming, setConfirming] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const pending = useRef(new Map<string, { deck: Project; index: number; timer: ReturnType<typeof setTimeout> }>());

  const commitRemove = useCallback(async (deck: Project, index: number) => {
    pending.current.delete(deck.id);
    try {
      await apiFetch(`/api/projects/${deck.id}`, { method: "DELETE" });
    } catch (requestError) {
      // The deck still exists: put it back and say so.
      setDecks((current) => (current.some((entry) => entry.id === deck.id) ? current : [...current.slice(0, index), deck, ...current.slice(index)]));
      setError(requestError instanceof Error ? requestError.message : "Could not delete the deck");
    }
  }, []);

  // Leaving the page during the Undo window still completes the delete.
  useEffect(() => {
    const queued = pending.current;
    const flush = () => {
      for (const [id, entry] of queued) {
        clearTimeout(entry.timer);
        void fetch(`/api/projects/${id}`, { method: "DELETE", keepalive: true });
      }
      queued.clear();
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  const remove = (deck: Project) => {
    setConfirming(null);
    setError(null);
    const index = decks.findIndex((entry) => entry.id === deck.id);
    setDecks((current) => current.filter((entry) => entry.id !== deck.id));
    const timer = setTimeout(() => void commitRemove(deck, index), 6000);
    pending.current.set(deck.id, { deck, index, timer });
    const id = Date.now();
    setToasts((current) => [
      ...current,
      {
        id,
        message: `Deleted “${deck.title.slice(0, 40)}”`,
        tone: "info",
        action: {
          label: "Undo",
          onClick: () => {
            const entry = pending.current.get(deck.id);
            if (!entry) return;
            clearTimeout(entry.timer);
            pending.current.delete(deck.id);
            setDecks((current) => [...current.slice(0, entry.index), entry.deck, ...current.slice(entry.index)]);
          },
        },
      },
    ]);
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 6000);
  };

  const rename = async (deck: Project) => {
    if (!draft.trim()) {
      setRenaming(null);
      return;
    }
    setBusy(deck.id);
    setError(null);
    try {
      const response = await apiFetch<{ project: { title: string } }>(`/api/projects/${deck.id}/rename`, {
        method: "POST",
        body: JSON.stringify({ title: draft }),
      });
      setDecks((current) => current.map((entry) => (entry.id === deck.id ? { ...entry, title: response.project.title } : entry)));
      setRenaming(null);
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not rename the deck");
    } finally {
      setBusy(null);
    }
  };

  if (!decks.length) {
    return (
      <>
        <div className="sf-nested p-4 text-[12.5px] font-semibold text-[#5c6a63]">
          No presentations yet. Type a topic above and press “Create presentation”.
        </div>
        {/* Still mounted when the last deck was just deleted, so its Undo stays available. */}
        <ToastStack toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />
      </>
    );
  }

  return (
    <div className="space-y-2">
      {error && (
        <p className="rounded-[12px] px-3 py-2 text-[11px] font-semibold" style={{ background: "rgba(202,0,19,0.07)", color: "var(--sf-red-text)" }}>
          {error}
        </p>
      )}
      {decks.map((deck) => (
        // Phones: count + title on the first line, the buttons on a second line (they used to squeeze the title to nothing).
        <div key={deck.id} className="sf-nested flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
          <span
            className="grid h-14 w-14 shrink-0 place-items-center rounded-[16px] text-[13px] font-black"
            style={{ background: "rgba(183,198,194,0.25)", color: "var(--sf-charcoal)" }}
            aria-hidden
          >
            {deck.slideCount}
          </span>
          <div className="min-w-0 flex-1 basis-[calc(100%-68px)] sm:basis-auto">
            {renaming === deck.id ? (
              <div className="flex gap-1.5">
                <input
                  className="sf-input"
                  value={draft}
                  autoFocus
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void rename(deck);
                    if (event.key === "Escape") setRenaming(null);
                  }}
                />
                <button type="button" onClick={() => void rename(deck)} disabled={busy === deck.id} className="sf-btn sf-btn-primary shrink-0" style={{ padding: "8px 14px", fontSize: 11 }}>
                  Save
                </button>
              </div>
            ) : (
              <Link href={`/studio/${deck.id}`} className="block min-w-0">
                {/* Phones show up to three lines of the title instead of cutting it after a few words. */}
                <span title={deck.title} className="line-clamp-3 break-words text-[17px] font-extrabold leading-tight text-charcoal sm:line-clamp-1">
                  {deck.title}
                </span>
                <span className="mt-0.5 block truncate text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#8a978f]">
                  {deck.slideCount} slides{deck.qualityScore !== null ? ` · score ${deck.qualityScore}` : ""} · {shortAgo(deck.updatedAt)}
                </span>
                {/* The topic only when it says more than the title (they are often the same words). */}
                {deck.topic.trim().toLowerCase() !== deck.title.trim().toLowerCase() && (
                  <span className="mt-1 block line-clamp-1 text-[11px] font-semibold text-[#5c6a63]">{deck.topic}</span>
                )}
              </Link>
            )}
          </div>
          <div className="flex w-full flex-wrap items-center gap-1 pl-[68px] sm:w-auto sm:shrink-0 sm:justify-end sm:pl-0">
            <Link href={`/studio/${deck.id}`} className="sf-check" title="Open deck" aria-label="Open deck">
              →
            </Link>
            <button
              type="button"
              onClick={() => {
                setRenaming(deck.id);
                setDraft(deck.title);
              }}
              className="rounded-full border px-2 py-1 text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[#4c5a53] transition hover:border-[#171e19]"
              style={{ borderColor: "rgba(183,198,194,0.45)" }}
            >
              Rename
            </button>
            <button
              type="button"
              onClick={() => void duplicate(deck)}
              disabled={busy === deck.id}
              className="rounded-full border px-2 py-1 text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-[#4c5a53] transition hover:border-[#171e19] disabled:opacity-40"
              style={{ borderColor: "rgba(183,198,194,0.45)" }}
            >
              {busy === deck.id ? "…" : "Duplicate"}
            </button>
            {confirming === deck.id ? (
              <span className="flex items-center gap-1 rounded-full px-1.5 py-0.5" style={{ background: "rgba(202,0,19,0.07)" }} role="group" aria-label="Confirm delete">
                <span className="px-1 text-[11px] font-bold text-[#8f000e]">Delete this deck?</span>
                <button type="button" onClick={() => remove(deck)} className="rounded-full bg-[#ca0013] px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-[#a80010]">
                  Delete
                </button>
                <button type="button" onClick={() => setConfirming(null)} className="rounded-full px-2 py-1 text-[11px] font-bold text-[#4c5a53] hover:text-charcoal">
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(deck.id)}
                disabled={busy === deck.id}
                className="rounded-full border px-2 py-1 text-[10.5px] font-extrabold uppercase tracking-[0.06em] text-[#ca0013] transition hover:bg-[rgba(202,0,19,0.08)] disabled:opacity-40"
                style={{ borderColor: "rgba(202,0,19,0.28)" }}
              >
                Delete
              </button>
            )}
          </div>
        </div>
      ))}
      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />
    </div>
  );
}
