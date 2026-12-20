"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@/components/icons";

/* ── Brand mark, as on the home page (label + heavy name) ─────────────── */

/** `compact`: the name shows only on very wide screens (the editor's header needs the room for the deck title). */
export function StudioBrand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="flex shrink-0 items-center gap-2 pr-1" title="SlideForge AI home">
      <span className="grid h-9 w-9 place-items-center rounded-full bg-[#ca0013] text-[12.5px] font-black text-white shadow-[0_10px_22px_-10px_rgba(202,0,19,0.75)]">SF</span>
      <span className={`hidden leading-none ${compact ? "2xl:block" : "sm:block"}`}>
        <span className="block text-[8.5px] font-bold uppercase tracking-[0.16em] text-[#8a978f]">AI presentation maker</span>
        <span className="mt-[3px] block text-[16px] font-black tracking-[-0.02em] text-[#ffffff]">SlideForge AI</span>
      </span>
    </Link>
  );
}

/* ── Toolbar button with an instant tooltip ─────────────────────────────── */

export function BarButton({
  icon,
  label,
  tip,
  onClick,
  disabled,
  variant = "ghost",
  hideLabel = false,
  href,
}: {
  icon?: ReactNode;
  label: string;
  tip: string;
  onClick?: () => void;
  disabled?: boolean;
  variant?: "ghost" | "primary" | "strong";
  hideLabel?: boolean;
  href?: string;
}) {
  // The home page's buttons: solid red with its glow, outlined red, and white (dark: card) pills with a sage border.
  const base =
    variant === "primary"
      ? "border border-[#ca0013] bg-[#ca0013] text-white shadow-[0_10px_22px_-10px_rgba(202,0,19,0.75)] hover:bg-[#a80010]"
      : variant === "strong"
        ? "border-2 border-[rgba(202,0,19,0.55)] py-[5px] text-[#ffb3bd] hover:bg-[rgba(202,0,19,0.08)]"
        : "border border-[rgba(183,198,194,0.32)] bg-[rgba(255,255,255,0.045)] text-[#eeebe3] hover:border-[#ca0013]";
  const className = `sf-tip inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-extrabold transition hover:-translate-y-px disabled:translate-y-0 disabled:opacity-40 ${base}`;
  const content = (
    <>
      {icon && <span aria-hidden className="inline-grid place-items-center leading-none">{icon}</span>}
      <span className={hideLabel ? "sr-only" : ""}>{label}</span>
    </>
  );
  if (href) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={className} data-tip={tip} aria-label={`${label} — ${tip}`}>
        {content}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={className} data-tip={tip} aria-label={`${label} — ${tip}`}>
      {content}
    </button>
  );
}

/* ── "Slide" menu: add / duplicate / move / delete in one place ─────────── */

export type MenuItem = { icon: string; label: string; shortcut?: string; onClick: () => void; disabled?: boolean; danger?: boolean };

export function SlideMenu({ items, disabled }: { items: MenuItem[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="sf-tip inline-flex items-center gap-1.5 rounded-full border border-[rgba(183,198,194,0.32)] bg-[rgba(255,255,255,0.045)] px-3 py-1.5 text-[12.5px] font-extrabold text-[#eeebe3] transition hover:-translate-y-px hover:border-[#ca0013] disabled:translate-y-0 disabled:opacity-40"
        data-tip="Add, duplicate, move or delete slides"
      >
        <span aria-hidden className="text-[13px] leading-none">▤</span>
        Slide
        <span aria-hidden className="text-[9px]">▾</span>
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-[calc(100%+6px)] z-40 w-56 overflow-hidden rounded-[14px] border border-[rgba(183,198,194,0.3)] bg-[#1f2a23] py-1 shadow-[0_18px_40px_rgba(0,0,0,0.45)]">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
              className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-[12.5px] transition hover:bg-[rgba(255,255,255,0.07)] disabled:opacity-35 ${item.danger ? "text-[#ffb3bd]" : "text-[#eeebe3]"}`}
            >
              <span aria-hidden className="w-4 text-center">{item.icon}</span>
              <span className="flex-1">{item.label}</span>
              {item.shortcut && <kbd className="rounded border border-[rgba(183,198,194,0.3)] px-1 text-[10px] text-[#9aa8a2]">{item.shortcut}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Toasts ──────────────────────────────────────────────────────────────── */

export type Toast = { id: number; message: string; tone?: "ok" | "info"; action?: { label: string; onClick: () => void } };

export function ToastStack({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[60] flex w-[min(92vw,460px)] -translate-x-1/2 flex-col gap-2" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className="sf-toast pointer-events-auto flex items-center gap-3 rounded-[14px] bg-[#0e1410] px-4 py-2.5 text-[12.5px] text-white shadow-[0_16px_40px_rgba(0,0,0,0.45)] ring-1 ring-white/10">
          <span aria-hidden className={toast.tone === "ok" ? "text-[#8ad4a8]" : "text-[#b7c6c2]"}>{toast.tone === "ok" ? "✓" : "ℹ"}</span>
          <span className="min-w-0 flex-1">{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                toast.action?.onClick();
                onDismiss(toast.id);
              }}
              className="shrink-0 rounded-full bg-white px-3 py-1 text-[11.5px] font-bold text-[#171e19] hover:bg-[#eeebe3]"
            >
              {toast.action.label}
            </button>
          )}
          <button type="button" onClick={() => onDismiss(toast.id)} className="shrink-0 text-[14px] leading-none text-[#9aa8a2] hover:text-white" aria-label="Dismiss">
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

/* ── Modal shell ─────────────────────────────────────────────────────────── */

function Modal({ children, onClose, label }: { children: ReactNode; onClose: () => void; label: string }) {
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/55 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={label} onClick={onClose}>
      <div className="w-full max-w-[460px] rounded-[24px] bg-[#f7f5ef] p-5 text-[#171e19] shadow-[0_30px_90px_rgba(0,0,0,0.5)]" onClick={(event) => event.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

/* ── First-visit guided tour (3 steps) ──────────────────────────────────── */

const TOUR = [
  {
    icon: "pencil" as const,
    title: "Edit right on the slide",
    body: "Click any text on the big slide in the middle and type. Press Enter to save, Esc to cancel. Everything saves automatically.",
  },
  {
    icon: "palette" as const,
    title: "Change the look and content",
    body: "The panel on the right has the AI edit buttons (shorter, simpler, add an example…), plus Design, Media and Sources. The Slide menu adds, moves or deletes slides.",
  },
  {
    icon: "play" as const,
    title: "Present, rehearse and export",
    body: "Present opens full-screen mode, Script shows the complete speech with timings, and Export PPTX downloads an editable PowerPoint file.",
  },
];

export function StudioTour({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const current = TOUR[step];
  return (
    <Modal onClose={onDone} label="Quick tour of the editor">
      <p className="text-[12.5px] font-bold text-[#8f000e]">
        Step {step + 1} of {TOUR.length}
      </p>
      <div className="mt-3 flex items-start gap-3">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[16px] bg-white text-[#171e19] shadow-sm" aria-hidden>
          <Icon name={current.icon} size={22} />
        </span>
        <div>
          <h2 className="text-[18px] font-black leading-tight">{current.title}</h2>
          <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#39463f]">{current.body}</p>
        </div>
      </div>
      <div className="mt-4 flex items-center gap-1.5" aria-hidden>
        {TOUR.map((_, index) => (
          <span key={index} className={`h-1.5 rounded-full ${index === step ? "w-6 bg-[#ca0013]" : "w-1.5 bg-[rgba(23,30,25,0.2)]"}`} />
        ))}
      </div>
      <div className="mt-5 flex items-center justify-between gap-2">
        <button type="button" onClick={onDone} className="text-[12.5px] font-bold text-[#6d7a72] hover:text-[#171e19]">
          Skip tour
        </button>
        <div className="flex gap-2">
          {step > 0 && (
            <button type="button" onClick={() => setStep(step - 1)} className="sf-btn sf-btn-secondary" style={{ padding: "9px 16px", fontSize: 12.5 }}>
              Back
            </button>
          )}
          <button
            type="button"
            autoFocus
            onClick={() => (step === TOUR.length - 1 ? onDone() : setStep(step + 1))}
            className="sf-btn sf-btn-primary"
            style={{ padding: "9px 18px", fontSize: 12.5 }}
          >
            {step === TOUR.length - 1 ? "Start editing" : "Next"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ── Keyboard shortcuts panel ("?") ─────────────────────────────────────── */

export const SHORTCUTS: [string, string][] = [
  ["Ctrl + Z", "Undo"],
  ["Ctrl + Y  /  Ctrl + Shift + Z", "Redo"],
  ["↑  /  ↓", "Previous / next slide"],
  ["Alt + ↑  /  Alt + ↓", "Move the slide up / down"],
  ["Ctrl + D", "Duplicate the slide"],
  ["Delete", "Delete the slide (with Undo)"],
  ["Click text, then Enter", "Edit text on the slide · Esc cancels"],
  ["?", "Show this help"],
];

export function ShortcutsPanel({ onClose, onTour }: { onClose: () => void; onTour: () => void }) {
  return (
    <Modal onClose={onClose} label="Keyboard shortcuts and help">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#8f000e]">Help</p>
          <h2 className="mt-1 text-[18px] font-black">Keyboard shortcuts</h2>
        </div>
        <button type="button" onClick={onClose} className="rounded-full px-2 text-[20px] leading-none text-[#6d7a72] hover:text-[#171e19]" aria-label="Close">
          ×
        </button>
      </div>
      <dl className="mt-3 divide-y divide-[rgba(23,30,25,0.08)]">
        {SHORTCUTS.map(([keys, action]) => (
          <div key={keys} className="flex items-center justify-between gap-3 py-2">
            <dt className="text-[13px] text-[#39463f]">{action}</dt>
            <dd>
              <kbd className="rounded-[8px] border border-[rgba(23,30,25,0.15)] bg-white px-2 py-0.5 text-[11.5px] font-bold text-[#171e19]">{keys}</kbd>
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[12px] text-[#5c6a63]">On a Mac, use ⌘ instead of Ctrl. Shortcuts pause while you are typing.</p>
      <button
        type="button"
        onClick={() => {
          onClose();
          onTour();
        }}
        className="sf-btn sf-btn-secondary mt-4 w-full"
        style={{ padding: "10px 16px", fontSize: 12.5 }}
      >
        Take the quick tour again
      </button>
    </Modal>
  );
}
