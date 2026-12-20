"use client";

import Link from "next/link";
import type { ReactNode } from "react";

/* ── Primitives ─────────────────────────────────────────────────────── */

export function Label({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`sf-label ${className}`}>{children}</p>;
}

export function IconSquare({ emoji, size = 56, radius = 16 }: { emoji: string; size?: number; radius?: number }) {
  return (
    <span
      className="grid shrink-0 place-items-center bg-white"
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        border: "1px solid rgba(183,198,194,0.28)",
        boxShadow: "0 10px 24px -14px rgba(23,30,25,0.35)",
        fontSize: size * 0.42,
        lineHeight: 1,
      }}
      aria-hidden
    >
      {emoji}
    </span>
  );
}

export function CircleIcon({ emoji, size = 32, tone = "red" }: { emoji: string; size?: number; tone?: "red" | "sage" | "charcoal" }) {
  const map = {
    red: { bg: "rgba(202,0,19,0.10)", color: "#ca0013" },
    sage: { bg: "rgba(183,198,194,0.25)", color: "var(--sf-charcoal)" },
    charcoal: { bg: "rgba(23,30,25,0.08)", color: "var(--sf-charcoal)" },
  }[tone];
  return (
    <span
      className="grid shrink-0 place-items-center"
      style={{ width: size, height: size, borderRadius: 999, background: map.bg, color: map.color, fontSize: size * 0.44, lineHeight: 1 }}
      aria-hidden
    >
      {emoji}
    </span>
  );
}

export function BentoMetric({
  emoji,
  title,
  value,
  note,
}: {
  emoji: string;
  title: string;
  value: string;
  note?: string;
}) {
  return (
    <div className="sf-bento">
      <div className="flex items-center gap-2">
        <CircleIcon emoji={emoji} size={32} />
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-sage">{title}</p>
      </div>
      <p className="mt-2 text-[14px] font-extrabold leading-tight text-charcoal">{value}</p>
      {note && <p className="mt-0.5 text-[10.5px] font-semibold leading-snug text-[#6d7a72]">{note}</p>}
    </div>
  );
}

export function InfoBox({ children, tone = "sage" }: { children: ReactNode; tone?: "sage" | "red" }) {
  return (
    <div
      className="rounded-[16px] px-3.5 py-3 text-[11.5px] font-semibold leading-relaxed"
      style={{
        background: tone === "red" ? "rgba(202,0,19,0.06)" : "rgba(183,198,194,0.2)",
        border: `1px solid ${tone === "red" ? "rgba(202,0,19,0.22)" : "rgba(183,198,194,0.32)"}`,
        color: tone === "red" ? "var(--sf-red-text)" : "var(--sf-text-2)",
      }}
    >
      {children}
    </div>
  );
}

export function Avatar({ label, badge }: { label: string; badge?: number }) {
  return (
    <div className="relative shrink-0">
      <span
        className="grid place-items-center bg-white text-[15px] font-black text-charcoal"
        style={{ width: 48, height: 48, borderRadius: 999, border: "2px solid #ffffff", boxShadow: "0 10px 24px -14px rgba(23,30,25,0.45)" }}
      >
        {label}
      </span>
      {typeof badge === "number" && badge > 0 && (
        <span className="absolute -bottom-0.5 -right-0.5">
          <span className="sf-badge">{badge > 9 ? "9+" : badge}</span>
        </span>
      )}
    </div>
  );
}

export function AppHeader({
  greeting,
  name,
  right,
}: {
  greeting: string;
  name: string;
  right?: ReactNode;
}) {
  return (
    <header className="flex items-start justify-between gap-3 px-5 pb-3" style={{ paddingTop: 56 }}>
      <div className="min-w-0">
        <Label>{greeting}</Label>
        <h1 className="mt-1 truncate text-[30px] font-black leading-none tracking-[-0.02em] text-charcoal">{name}</h1>
      </div>
      <div className="flex shrink-0 items-center gap-2">{right}</div>
    </header>
  );
}

export function FeedCard({
  emoji,
  emojiTone = "red",
  title,
  meta,
  detail,
  href,
  trailingEmoji = "→",
  trailingLabel = "Open",
  onAction,
}: {
  emoji: string;
  emojiTone?: "red" | "sage" | "charcoal";
  title: string;
  meta: string;
  detail?: string;
  href?: string;
  trailingEmoji?: string;
  trailingLabel?: string;
  onAction?: () => void;
}) {
  const content = (
    <>
      <span
        className="grid h-14 w-14 shrink-0 place-items-center rounded-[16px]"
        style={{
          background: emojiTone === "red" ? "rgba(202,0,19,0.10)" : emojiTone === "sage" ? "rgba(183,198,194,0.25)" : "rgba(23,30,25,0.07)",
          fontSize: 22,
        }}
      >
        {emoji}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[18px] font-extrabold leading-tight text-charcoal">{title}</span>
        <span className="mt-0.5 block truncate text-[11px] font-bold uppercase tracking-[0.1em] text-sage">{meta}</span>
        {detail && <span className="mt-1 block line-clamp-2 text-[11.5px] font-semibold leading-snug text-[#5c6a63]">{detail}</span>}
      </span>
    </>
  );

  return (
    <div className="sf-nested flex items-center gap-3 p-3">
      {href ? (
        <Link href={href} className="flex min-w-0 flex-1 items-center gap-3">
          {content}
        </Link>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3">{content}</div>
      )}
      {onAction ? (
        <button type="button" onClick={onAction} className="sf-check shrink-0" title={trailingLabel} aria-label={trailingLabel}>
          {trailingEmoji}
        </button>
      ) : href ? (
        <Link href={href} className="sf-check shrink-0" title={trailingLabel} aria-label={trailingLabel}>
          {trailingEmoji}
        </Link>
      ) : null}
    </div>
  );
}
