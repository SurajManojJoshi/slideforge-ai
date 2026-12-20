"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ProjectBundle } from "@/lib/repo";
import type { PresentationValidation } from "@/lib/types";
import { apiFetch, formatBytes } from "@/lib/client-api";
import { SlideCanvas } from "@/components/SlideCanvas";
import { CreationShowcase } from "@/components/CreationShowcase";
import { StudioBrand } from "@/components/studio/StudioChrome";
import { LAYOUT_MAP } from "@/lib/layouts";
import { useMounted } from "@/lib/ui-prefs";
import { claimBuild, lastBuild, peekPendingBuild, rememberBuild, type BuildJob, type OutlineItem, type PictureSource } from "@/lib/pending-build";

/**
 * The studio while a deck is being made. The form only checks the inputs and opens this page; every real step runs
 * here, in the editor's own layout, so the user watches the deck being built where they will edit it:
 *   upload → read → research → plan (the planned slides appear in the slide rail) → write (each real slide is put
 *   together piece by piece on the big canvas, like a design tool would, then drops into the rail) → design → check
 *   (a tick lands on every slide) → build the PowerPoint (the file appears) → apply a custom template → open the editor.
 * The whole build aims for about 30 seconds and never much more: the time per slide shrinks to fit. "Skip animation"
 * (and the system's reduced-motion setting) shows the finished slides at once.
 */

type StepId = "upload" | "read" | "research" | "plan" | "write" | "design" | "check" | "build" | "pictures" | "template" | "open";
type StepState = "pending" | "active" | "done" | "skipped" | "failed";
type Step = { id: StepId; label: string; state: StepState; detail?: string };

type PlanResponse = {
  projectId: string;
  outline: OutlineItem[];
  brief: { title: string; audience: string; arc: string; slideCountReason: string | null; research: { status: string; message: string; title: string | null }; warnings: string[] };
};
type GenerateResponse = { project: ProjectBundle; result: { slideCount: number; qualityScore: number; validation: PresentationValidation; warnings: string[] } };
type IllustrateResponse = { source?: "web" | "ai" | "mixed" | "none"; done: { slide: number; title: string }[]; skipped: { slide: number; title: string; reason: string }[]; errors: string[]; project: ProjectBundle | null };
type Slide = ProjectBundle["slides"][number];

const ARC: Record<string, string> = {
  decision: "a business decision story",
  technical: "a technical story",
  explainer: "a teaching story",
  teacher: "a lesson",
  pitch: "an investor pitch",
  rebuild: "your file's own order",
  paper: "a research-paper talk",
};

/** The editor opens no sooner than this after the start, so the build is always seen (a deck can be ready in ~2 s). */
const MIN_VISIBLE_MS = 3200;
/** A fast server (a rebuilt file can be written in under a second) must not skip what the user should see: the
 *  creation animation runs at least this long before the real slides appear, and the planned slide list stays at
 *  least PLAN_VISIBLE_MS. Both overlap the real work; they only add time when the server is faster than that. */
const MAKING_VISIBLE_MS = 1800;
const PLAN_VISIBLE_MS = 900;
/** From pressing the button to the editor, the build aims for this long: the server's work first, then every real slide
 *  assembled on the canvas, then the closing steps. The time per slide shrinks (down to SLIDE_MIN_MS) to keep to it. */
const TARGET_MS = 30_000;
const SLIDE_MIN_MS = 450;
const SLIDE_MAX_MS = 3_200;
const CHECK_PER_SLIDE_MS = 60;
const checkTime = (count: number) => Math.min(1600, 500 + count * CHECK_PER_SLIDE_MS);
const BUILD_MS = 1_400;
const OPEN_MS = 700;
/** The slides wait this long at most for their pictures, so each picture lands while its own slide is built. Pictures
 *  that take longer (the AI generator can) are added the moment they arrive, without showing old slides again. */
const PICTURE_WAIT_MS: Record<Exclude<PictureSource, "none">, number> = { auto: 9_000, web: 8_000, ai: 12_000, mine: 6_000 };

const PICTURE_STEP: Record<Exclude<PictureSource, "none">, string> = {
  auto: "Choosing the best pictures",
  web: "Adding photos from the web",
  ai: "Adding AI pictures",
  mine: "Adding your pictures",
};
const PICTURE_WORKING: Record<Exclude<PictureSource, "none">, string> = {
  auto: "Looking for the 2–3 photos that fit this topic best (the cover first)…",
  web: "Finding free-licence photos that match the slides best…",
  ai: "Making pictures with the free image generator…",
  mine: "Placing your pictures on the slides that need one…",
};
const PICTURE_SUMMARY: Record<PictureSource, string> = {
  auto: "2–3 pictures that suit the topic",
  none: "No pictures",
  web: "Free photos from the web",
  ai: "AI pictures where they help",
  mine: "Your own pictures",
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const fileName = (title: string) => `${title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Presentation"}.pptx`;

/* ── Canva-style assembly of one real slide ─────────────────────────────── */

type PieceKind = "background" | "panel" | "shape" | "title" | "text" | "chart" | "image";
type Piece = { el: Element; kind: PieceKind };
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const MAX_PIECES = 80;

/** The parts of a drawn slide, in drawing order: painted boxes, text, pictures and charts (each animated on its own). */
function collectPieces(canvas: HTMLElement): Piece[] {
  const width = canvas.offsetWidth || 1;
  const area = width * (canvas.offsetHeight || 1);
  const pieces: Piece[] = [];
  const visit = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      if (pieces.length >= MAX_PIECES) return;
      const box = child.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) {
        visit(child);
        continue;
      }
      const share = (box.width * box.height) / area;
      const tag = child.tagName.toLowerCase();
      if (tag === "svg") {
        pieces.push({ el: child, kind: share > 0.75 ? "background" : "chart" });
        continue;
      }
      if (tag === "img") {
        pieces.push({ el: child, kind: share > 0.75 ? "background" : "image" });
        continue;
      }
      if (!(child instanceof HTMLElement)) continue;
      const ownText = Array.from(child.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim());
      const style = getComputedStyle(child);
      if (ownText) {
        pieces.push({ el: child, kind: (parseFloat(style.fontSize) || 0) / width > 0.026 ? "title" : "text" });
        continue;
      }
      const painted =
        !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(style.backgroundColor) ||
        style.backgroundImage !== "none" ||
        (style.borderTopStyle !== "none" && parseFloat(style.borderTopWidth) > 0) ||
        (style.borderLeftStyle !== "none" && parseFloat(style.borderLeftWidth) > 0);
      if (painted) pieces.push({ el: child, kind: share > 0.75 ? "background" : share > 0.2 ? "panel" : "shape" });
      visit(child);
    }
  };
  visit(canvas);
  return pieces;
}

/** Everything one assembly started: animations to cancel and temporary styles or elements to undo. */
type Running = { animations: Animation[]; undo: (() => void)[] };

/** Where the paint spreads from when a slide's background is filled in (the cursor starts there too). */
const PAINT_FROM = "12% 16%";

/** A title is typed: revealed one letter-step at a time from its first letter, with a caret running ahead. */
function typeTitle(el: HTMLElement, delay: number, duration: number, holder: HTMLElement, run: Running) {
  const box = el.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(el);
  const text = range.getBoundingClientRect();
  const letters = Math.max(4, Math.min(42, (el.textContent ?? "").trim().length));
  const typing = Math.round(Math.max(280, Math.min(duration, letters * 38)));
  const steps = `steps(${letters}, end)`;
  const left = Math.max(0, text.left - box.left);
  const from = `inset(-12% ${Math.max(0, box.width - left)}px -12% 0)`;
  run.animations.push(el.animate([{ clipPath: from }, { clipPath: "inset(-12% 0px -12% 0)" }], { delay, duration: typing, fill: "backwards", easing: steps }));
  if (text.width < 4) return;
  const outer = holder.getBoundingClientRect();
  const caret = document.createElement("span");
  caret.className = "sf-caret";
  caret.style.left = `${text.left - outer.left}px`;
  caret.style.top = `${text.top - outer.top}px`;
  caret.style.height = `${Math.max(10, text.height)}px`;
  holder.appendChild(caret);
  run.undo.push(() => caret.remove());
  // Runs ahead of the letters while typing, then blinks twice where the typing ended (hidden before and after).
  const end = `${text.width + 2}px 0`;
  const blink = 520;
  const typed = typing / (typing + blink);
  run.animations.push(
    caret.animate(
      [
        { opacity: 1, translate: "0 0", easing: steps },
        { opacity: 1, translate: end, offset: typed, easing: "steps(1, end)" },
        { opacity: 0, translate: end, offset: typed + (1 - typed) * 0.25, easing: "steps(1, end)" },
        { opacity: 1, translate: end, offset: typed + (1 - typed) * 0.5, easing: "steps(1, end)" },
        { opacity: 0, translate: end, offset: typed + (1 - typed) * 0.75 },
        { opacity: 0, translate: end },
      ],
      { delay, duration: typing + blink },
    ),
  );
}

/** A chart is drawn: bars grow up from the axis one after another and lines draw themselves along their path. */
function drawChart(svg: Element, delay: number, duration: number, run: Running) {
  const total = duration * 1.8;
  const area = svg.getBoundingClientRect();
  run.animations.push(svg.animate([{ opacity: 0 }, { opacity: 1 }], { delay, duration: Math.min(260, total * 0.3), fill: "backwards" }));
  const bars = Array.from(svg.querySelectorAll<SVGRectElement>("rect"))
    .filter((rect) => {
      if (rect.hasAttribute("transform")) return false;
      const box = rect.getBoundingClientRect();
      return box.width > 1 && box.height > 2 && box.width < area.width * 0.5 && box.height < area.height * 0.96;
    })
    .slice(0, 40);
  const lines = Array.from(svg.querySelectorAll<SVGGeometryElement>("path, polyline, line"))
    .filter((shape) => {
      const style = getComputedStyle(shape);
      return style.stroke !== "none" && (style.fill === "none" || style.fillOpacity === "0") && (style.strokeDasharray === "none" || style.strokeDasharray === "");
    })
    .slice(0, 12);
  if (!bars.length && !lines.length) {
    run.animations.push(svg.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)" }], { delay, duration: total, fill: "backwards", easing: "cubic-bezier(0.45, 0, 0.2, 1)" }));
    return;
  }
  const gap = bars.length > 1 ? Math.min(90, (total * 0.5) / bars.length) : 0;
  bars.forEach((bar, index) => {
    const before = { box: bar.style.transformBox, origin: bar.style.transformOrigin };
    bar.style.transformBox = "fill-box";
    bar.style.transformOrigin = "50% 100%";
    run.undo.push(() => {
      bar.style.transformBox = before.box;
      bar.style.transformOrigin = before.origin;
    });
    run.animations.push(
      bar.animate([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { delay: delay + 120 + index * gap, duration: Math.max(240, total * 0.45), fill: "backwards", easing: "cubic-bezier(0.2, 0.9, 0.25, 1.12)" }),
    );
  });
  lines.forEach((line) => {
    let length = 0;
    try {
      length = line.getTotalLength();
    } catch {
      return;
    }
    if (!length || !Number.isFinite(length)) return;
    const before = line.style.strokeDasharray;
    line.style.strokeDasharray = `${length}`;
    run.undo.push(() => {
      line.style.strokeDasharray = before;
    });
    run.animations.push(line.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }], { delay: delay + 100, duration: total * 0.85, fill: "backwards", easing: "cubic-bezier(0.45, 0, 0.2, 1)" }));
  });
}

/** One piece's entrance. `fill: "backwards"` hides it until its turn; when it ends the slide's own styles are back. */
function animatePiece({ el, kind }: Piece, delay: number, duration: number, holder: HTMLElement, run: Running) {
  const timing: KeyframeAnimationOptions = { delay, duration, fill: "backwards", easing: EASE };
  const add = (animation: Animation) => run.animations.push(animation);
  switch (kind) {
    case "background":
      add(el.animate([{ clipPath: `circle(0% at ${PAINT_FROM})` }, { clipPath: `circle(150% at ${PAINT_FROM})` }], { ...timing, duration: duration * 1.5, easing: "cubic-bezier(0.6, 0, 0.3, 1)" }));
      return;
    case "panel":
      add(el.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)" }], { ...timing, duration: duration * 1.3 }));
      return;
    case "shape":
      // Dropped in with a little bounce, as when a shape is added in a design tool.
      add(el.animate([{ opacity: 0, scale: "0.55" }, { opacity: 1, scale: "1.07", offset: 0.68 }, { opacity: 1, scale: "1" }], timing));
      return;
    case "image":
      // The picture comes into focus.
      add(el.animate([{ opacity: 0, filter: "blur(16px)", scale: "1.1" }, { opacity: 1, filter: "blur(0px)", scale: "1" }], { ...timing, duration: duration * 1.7 }));
      return;
    case "chart":
      drawChart(el, delay, duration, run);
      return;
    case "title":
      if (el instanceof HTMLElement) {
        typeTitle(el, delay, duration * 1.6, holder, run);
        return;
      }
      break;
  }
  add(
    el.animate(
      [
        { opacity: 0, clipPath: "inset(0 100% 0 0)", translate: "0 0.35em" },
        { opacity: 1, clipPath: "inset(0 0% 0 0)", translate: "0 0" },
      ],
      timing,
    ),
  );
}

/* ── The crew: 2–5 named cursors that build each slide together, as in a shared design file ── */

type CrewId = "designer" | "writer" | "photo" | "charts" | "reviewer";
const CREW: { id: CrewId; name: string; color: string }[] = [
  { id: "designer", name: "Designer", color: "#0ea5a4" },
  { id: "writer", name: "Writer", color: "#7c3aed" },
  { id: "photo", name: "Photo", color: "#e11d48" },
  { id: "charts", name: "Charts", color: "#2563eb" },
  { id: "reviewer", name: "Reviewer", color: "#d97706" },
];
const CREW_FOR: Record<PieceKind, CrewId> = { background: "designer", panel: "designer", shape: "designer", title: "writer", text: "writer", image: "photo", chart: "charts" };
const ACTION: Record<PieceKind, string> = {
  background: "painting the background",
  panel: "adding a box",
  shape: "adding a shape",
  title: "typing the title",
  text: "writing",
  image: "placing the photo",
  chart: "drawing the chart",
};
/** When in the slide's time each one works (fractions): the designer lays out first, the writer types into the boxes. */
const WINDOW: Record<CrewId, [number, number]> = { designer: [0, 0.5], writer: [0.1, 0.94], photo: [0.16, 0.7], charts: [0.12, 0.78], reviewer: [0.82, 1] };
/** Where each one waits between jobs (fractions of the stage), so they never pile up in one corner. */
const REST: Record<CrewId, [number, number]> = { designer: [0.05, 0.86], writer: [0.34, 0.96], photo: [0.95, 0.14], charts: [0.95, 0.8], reviewer: [0.64, 0.03] };
const CURSOR_PATH = "M4 2.5l6.8 18.2 2.5-7.4 7.4-2.6z";
type Box = { x: number; y: number; w: number; h: number };

type CrewApi = {
  attach: (host: HTMLDivElement | null) => void;
  /** Who is on this slide; the others step away. */
  roster: (ids: CrewId[]) => void;
  /** Selects a piece (its box, relative to the canvas host) and says what is being done to it. */
  work: (id: CrewId, box: Box, action: string) => void;
  /** Back to its waiting spot, selection cleared. */
  rest: (id: CrewId) => void;
  /** Everyone leaves (finished or skipped). */
  dismiss: () => void;
};

/** The cursors are plain DOM in a host that React leaves empty, so moving them never re-renders the slide. */
function createCrew(): CrewApi {
  let host: HTMLDivElement | null = null;
  const nodes = new Map<CrewId, { root: HTMLDivElement; pill: HTMLSpanElement; pointer: HTMLDivElement; name: string }>();
  const restAt = (id: CrewId) => {
    const node = nodes.get(id);
    if (!node || !host) return;
    const [fx, fy] = REST[id];
    node.root.style.transform = `translate(${Math.round(host.clientWidth * fx)}px, ${Math.round(host.clientHeight * fy)}px)`;
    node.root.style.setProperty("--w", "0px");
    node.root.style.setProperty("--h", "0px");
    node.root.dataset.busy = "false";
    node.pill.textContent = node.name;
  };
  const member = (id: CrewId) => {
    const existing = nodes.get(id);
    if (existing || !host) return existing ?? null;
    const info = CREW.find((entry) => entry.id === id)!;
    const root = document.createElement("div");
    root.className = "sf-crew";
    root.dataset.crew = id;
    root.style.setProperty("--crew", info.color);
    const box = document.createElement("div");
    box.className = "sf-crew-box";
    for (const corner of ["tl", "tr", "bl", "br"]) {
      const handle = document.createElement("i");
      handle.dataset.corner = corner;
      box.appendChild(handle);
    }
    const pointer = document.createElement("div");
    pointer.className = "sf-crew-pointer";
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", CURSOR_PATH);
    path.setAttribute("fill", info.color);
    path.setAttribute("stroke", "#ffffff");
    path.setAttribute("stroke-width", "1.6");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
    const pill = document.createElement("span");
    pill.className = "sf-crew-pill";
    pill.textContent = info.name;
    pointer.append(svg, pill);
    root.append(box, pointer);
    host.appendChild(root);
    const node = { root, pill, pointer, name: info.name };
    nodes.set(id, node);
    restAt(id);
    return node;
  };
  return {
    attach(next) {
      host = next;
      if (!next) nodes.clear();
    },
    roster(ids) {
      for (const entry of CREW) {
        if (ids.includes(entry.id)) {
          const node = member(entry.id);
          if (node) node.root.style.opacity = "1";
        } else {
          const node = nodes.get(entry.id);
          if (node) node.root.style.opacity = "0";
        }
      }
    },
    work(id, box, action) {
      const node = member(id);
      if (!node || !host) return;
      node.root.style.opacity = "1";
      node.root.style.transform = `translate(${Math.round(box.x - 3)}px, ${Math.round(box.y - 3)}px)`;
      node.root.style.setProperty("--w", `${Math.round(box.w + 6)}px`);
      node.root.style.setProperty("--h", `${Math.round(box.h + 6)}px`);
      node.root.dataset.busy = "true";
      node.pill.textContent = `${node.name} · ${action}`;
      // A little "click" as the cursor arrives.
      node.pointer.animate([{ scale: "1" }, { scale: "0.8" }, { scale: "1" }], { duration: 240, delay: 300, easing: "ease-out" });
    },
    rest(id) {
      restAt(id);
    },
    dismiss() {
      for (const node of nodes.values()) {
        node.root.style.opacity = "0";
        node.root.dataset.busy = "false";
      }
    },
  };
}

/** Below this time per slide there is no room for the fly into the rail: the next slide simply takes over. */
const FLY_FROM_MS = 1_100;

/**
 * The big canvas. With `play`, a blank page comes in, its background is painted in, and the crew builds the slide
 * together within `duration`: the designer lays out the boxes and shapes, the writer types into them, the photo editor
 * places pictures, the chart artist draws charts and the reviewer checks the result, each with their own named cursor
 * and selection, working at the same time. Then the finished slide flies into the slide rail. Without `play`, or when
 * it turns off (Skip animation), the finished slide shows at once.
 */
const StageSlide = memo(function StageSlide({ slide, theme, page, total, deckTitle, duration, play, crew }: { slide: Slide; theme: ProjectBundle["theme"]; page: number; total: number; deckTitle: string; duration: number; play: boolean; crew: CrewApi }) {
  const holder = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);

  // Layout effect: the pieces are hidden before the first paint, so the finished slide never flashes first.
  useLayoutEffect(() => {
    const root = holder.current;
    const paper = sheet.current;
    const canvas = root?.querySelector<HTMLElement>(".slide-canvas");
    if (!play || !root || !paper || !canvas) return;
    const run: Running = { animations: [], undo: [] };
    const fly = duration >= FLY_FROM_MS ? Math.round(Math.min(420, duration * 0.2)) : 0;
    const hold = Math.min(420, duration * 0.12);
    const enter = Math.round(Math.min(280, duration * 0.12));
    const paint = Math.round(Math.min(480, Math.max(200, duration * 0.17)));
    // The pieces start once the paint has spread over most of the page.
    const lead = Math.round(enter * 0.5 + paint * 0.5);
    const span = Math.max(200, duration - hold - fly - lead);
    const pieces = collectPieces(canvas);
    // Every box is measured now, before anything moves (an animating piece is scaled or shifted), relative to the
    // cursors' host and kept inside the slide, so a selection never sticks out past the page.
    const origin = (root.parentElement ?? root).getBoundingClientRect();
    const bounds = canvas.getBoundingClientRect();
    const measure = (el: Element): Box => {
      const r = el.getBoundingClientRect();
      const left = Math.max(r.left, bounds.left);
      const top = Math.max(r.top, bounds.top);
      const right = Math.min(r.right, bounds.right);
      const bottom = Math.min(r.bottom, bounds.bottom);
      return { x: left - origin.left, y: top - origin.top, w: Math.max(8, right - left), h: Math.max(8, bottom - top) };
    };
    const boxes = pieces.map((piece) => measure(piece.el));
    const whole = measure(canvas);
    const pieceMs = Math.round(Math.min(560, Math.max(200, span * 0.34)));
    const room = Math.max(0, span - pieceMs);

    // Who is on this slide: designer and writer always; photo, charts and reviewer when there is work for them (2–5).
    const kinds = new Set(pieces.map((piece) => piece.kind));
    const roster: CrewId[] = ["designer", "writer", ...(kinds.has("image") ? (["photo"] as const) : []), ...(kinds.has("chart") ? (["charts"] as const) : []), ...(duration >= 1_400 ? (["reviewer"] as const) : [])];
    crew.roster(roster);

    // Each one works through their own pieces at the same time as the others; nothing starts before the box it sits in.
    const start = new Array<number>(pieces.length).fill(lead);
    const queues = new Map<CrewId, number[]>();
    pieces.forEach((piece, index) => {
      const id = CREW_FOR[piece.kind];
      queues.set(id, [...(queues.get(id) ?? []), index]);
    });
    for (const id of ["designer", "photo", "charts", "writer"] as CrewId[]) {
      const list = queues.get(id) ?? [];
      const [from, to] = WINDOW[id];
      list.forEach((pieceIndex, k) => {
        let at = lead + room * (from + (to - from) * (list.length > 1 ? k / (list.length - 1) : 0));
        for (let j = pieceIndex - 1; j >= 0; j -= 1) {
          const box = pieces[j];
          if (box.kind !== "panel" && box.kind !== "shape") continue;
          if (box.el.contains(pieces[pieceIndex].el)) {
            at = Math.max(at, start[j] + 110);
            break;
          }
        }
        start[pieceIndex] = Math.round(Math.min(at, lead + room));
      });
    }

    // A blank white page comes in, then the slide's own background is painted in from the designer's cursor.
    run.animations.push(
      paper.animate([{ opacity: 0, translate: "0 14px", scale: "0.97" }, { opacity: 1, translate: "0 0", scale: "1" }], { duration: enter, easing: EASE, fill: "backwards" }),
      canvas.animate([{ clipPath: `circle(0% at ${PAINT_FROM})` }, { clipPath: `circle(150% at ${PAINT_FROM})` }], { delay: enter * 0.5, duration: paint * 1.6, easing: "cubic-bezier(0.6, 0, 0.3, 1)", fill: "backwards" }),
    );
    pieces.forEach((piece, index) => animatePiece(piece, start[index], pieceMs, root, run));

    const timers: number[] = [window.setTimeout(() => crew.work("designer", whole, ACTION.background), Math.round(enter * 0.3))];
    // Each cursor moves to its next piece as that piece starts (skipping moves too close together to read).
    for (const [id, list] of queues) {
      let last = -Infinity;
      for (const pieceIndex of list) {
        const piece = pieces[pieceIndex];
        if (piece.kind === "background" || start[pieceIndex] - last < 170) continue;
        last = start[pieceIndex];
        timers.push(window.setTimeout(() => crew.work(id, boxes[pieceIndex], ACTION[piece.kind]), start[pieceIndex]));
      }
      // Done with this slide: back to the waiting spot while the others finish.
      timers.push(window.setTimeout(() => crew.rest(id), Math.min(lead + span, last + pieceMs + 120)));
    }
    if (!queues.has("writer")) timers.push(window.setTimeout(() => crew.rest("writer"), lead));
    // The reviewer looks over the finished title and one other piece, then signs it off.
    if (roster.includes("reviewer")) {
      const pick = (test: (piece: Piece) => boolean) => pieces.findIndex(test);
      const lastText = pieces.map((piece) => piece.kind).lastIndexOf("text");
      const media = pick((piece) => piece.kind === "image" || piece.kind === "chart");
      const looks = [pick((piece) => piece.kind === "title"), media >= 0 ? media : lastText].filter((index) => index >= 0).map((index) => boxes[index]);
      const from = lead + room * WINDOW.reviewer[0] + pieceMs * 0.6;
      const gap = Math.max(160, (lead + span - from) / (looks.length + 1));
      looks.forEach((box, k) => timers.push(window.setTimeout(() => crew.work("reviewer", box, k === 0 ? "checking the title" : "checking spacing"), from + k * gap)));
      timers.push(window.setTimeout(() => crew.work("reviewer", whole, "looks good ✓"), from + looks.length * gap));
      timers.push(window.setTimeout(() => crew.rest("reviewer"), lead + span + hold * 0.6));
    }

    // Done: a copy of the finished slide flies into its place in the rail while the stage clears for the next one.
    if (fly) {
      timers.push(
        window.setTimeout(() => {
          const rail = document.querySelector<HTMLElement>("[data-sf-build-rail]");
          const slot = rail?.querySelector<HTMLElement>('[data-sf-build-slide="landing"] [data-sf-landing-box]');
          const from = paper.getBoundingClientRect();
          if (!rail || !slot || from.width < 8) return;
          const railBox = rail.getBoundingClientRect();
          let to = slot.getBoundingClientRect();
          if (to.top < railBox.top || to.bottom > railBox.bottom) {
            rail.scrollTop += to.top - railBox.top - (railBox.height - to.height) / 2;
            to = slot.getBoundingClientRect();
          }
          // The rail is hidden on small screens: the slide stays where it is.
          if (to.width < 8 || to.height < 8) return;
          const ghost = paper.cloneNode(true) as HTMLElement;
          ghost.className = "sf-fly-ghost";
          ghost.removeAttribute("data-sf-build-sheet");
          Object.assign(ghost.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
          document.body.appendChild(ghost);
          run.undo.push(() => ghost.remove());
          const flight = ghost.animate(
            [
              { translate: "0 0", scale: "1", opacity: 1, borderRadius: "16px" },
              { translate: `${to.left - from.left}px ${to.top - from.top}px`, scale: `${to.width / from.width}`, opacity: 0.9, borderRadius: `${12 * (from.width / to.width)}px` },
            ],
            { duration: fly, easing: "cubic-bezier(0.55, 0, 0.25, 1)", fill: "forwards" },
          );
          flight.onfinish = () => ghost.remove();
          run.animations.push(flight, paper.animate([{ opacity: 1 }, { opacity: 0 }], { duration: Math.round(fly * 0.4), fill: "forwards" }));
        }, duration - fly),
      );
    }
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      run.animations.forEach((animation) => animation.cancel());
      run.undo.forEach((undo) => undo());
    };
  }, [duration, play, page, crew]);

  return (
    <div ref={holder} className="relative w-full max-w-[1000px]" data-sf-build-canvas={play ? "assembling" : "slide"}>
      <div ref={sheet} data-sf-build-sheet className="overflow-hidden rounded-[16px] bg-white shadow-[0_28px_60px_-22px_rgba(0,0,0,0.45)] ring-1 ring-[rgba(183,198,194,0.3)]">
        <SlideCanvas slide={slide} theme={theme} page={page} total={total} deckTitle={deckTitle} />
      </div>
    </div>
  );
});

/** Seconds since the build started. Its own component, so the 10-per-second tick never re-renders the slides. */
function ElapsedClock({ running }: { running: boolean }) {
  const [start] = useState(() => performance.now());
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setElapsed((performance.now() - start) / 1000), 100);
    return () => window.clearInterval(timer);
  }, [running, start]);
  return <span className="shrink-0 rounded-full bg-[rgba(255,255,255,0.07)] px-2.5 py-1 text-[10.5px] font-extrabold tabular-nums text-[#d3ddd7]">{elapsed.toFixed(1)} s</span>;
}

/** A real slide in the rail: memoised, so revealing the next one does not redraw the ones already shown. */
const BuiltSlide = memo(function BuiltSlide({ slide, theme, page, total, deckTitle }: { slide: Slide; theme: ProjectBundle["theme"]; page: number; total: number; deckTitle: string }) {
  return <SlideCanvas slide={slide} theme={theme} page={page} total={total} deckTitle={deckTitle} />;
});

function initialSteps(job: BuildJob): Step[] {
  const rebuild = job.summary.rebuild;
  const steps: Step[] = [];
  if (job.kind === "create") {
    if (job.files.length) steps.push({ id: "upload", label: job.files.length > 1 ? "Uploading your files" : "Uploading your file", state: "pending" });
    steps.push({ id: "read", label: rebuild ? "Reading your file" : "Reading your request", state: "pending" });
    if (!rebuild) steps.push({ id: "research", label: "Researching the topic", state: "pending" });
    steps.push({ id: "plan", label: rebuild ? "Planning the rebuild" : "Planning the slides", state: "pending" });
  }
  // In the order they happen: the text is written, the pictures are found, then every slide is built on the canvas
  // with its pictures already in place, checked and saved as a PowerPoint file.
  steps.push({ id: "write", label: rebuild ? "Rebuilding the slides" : "Writing the slides", state: "pending" });
  if (job.summary.pictures !== "none") steps.push({ id: "pictures", label: PICTURE_STEP[job.summary.pictures], state: "pending" });
  steps.push(
    { id: "design", label: "Designing every slide", state: "pending" },
    { id: "check", label: "Checking quality", state: "pending" },
    { id: "build", label: "Building the PowerPoint file", state: "pending" },
  );
  if (job.customId) steps.push({ id: "template", label: "Applying your template", state: "pending" });
  steps.push({ id: "open", label: "Opening the editor", state: "pending" });
  return steps;
}

export function StudioBuild() {
  const router = useRouter();
  const mounted = useMounted();
  // A job is run once: a reload, the Back button or a second mount never starts it again.
  const [job] = useState<BuildJob | null>(() => peekPendingBuild());
  const [steps, setSteps] = useState<Step[]>(() => (job ? initialSteps(job) : []));
  const [outline, setOutline] = useState<OutlineItem[]>(job?.outline ?? []);
  const [topic, setTopic] = useState(job?.request.topic ?? "");
  const [projectId, setProjectId] = useState<string | null>(job?.projectId ?? null);
  const [deck, setDeck] = useState<ProjectBundle | null>(null);
  const [revealed, setRevealed] = useState(0);
  const [stage, setStage] = useState<{ index: number; duration: number; play: boolean } | null>(null);
  const [checked, setChecked] = useState(false);
  const [file, setFile] = useState<{ name: string; bytes: number; slides: number } | null>(null);
  const [skipped, setSkipped] = useState(false);
  const [writingIndex, setWritingIndex] = useState(0);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  // The named cursors that build each slide; one set for the whole build, so they glide from slide to slide.
  const [crew] = useState(createCrew);
  const attachCrew = useCallback((host: HTMLDivElement | null) => crew.attach(host), [crew]);
  const previousBuild = mounted && !job ? lastBuild() : null;

  const alive = useRef(true);
  const startedAt = useRef(0);
  // "Skip animation": every animated wait below ends at once.
  const skipRef = useRef(false);
  const wakers = useRef(new Set<() => void>());
  // What is already done, so "Try again" continues from the step that failed instead of making a second deck.
  const progress = useRef<{ documentIds: string[] | null; topic: string; projectId: string | null; generated: boolean; pictured: boolean; templated: boolean }>({
    documentIds: null,
    topic: job?.request.topic ?? "",
    projectId: job?.projectId ?? null,
    generated: false,
    pictured: false,
    templated: false,
  });

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const mark = useCallback((id: StepId, state: StepState, detail?: string) => {
    setSteps((current) => current.map((step) => (step.id === id ? { ...step, state, detail: detail ?? step.detail } : step)));
  }, []);

  /** A wait that is part of the animation: it ends early when the user skips it. */
  const pause = useCallback(
    (ms: number) =>
      new Promise<void>((resolve) => {
        if (skipRef.current || ms <= 0) return resolve();
        const done = () => {
          window.clearTimeout(timer);
          wakers.current.delete(done);
          resolve();
        };
        const timer = window.setTimeout(done, ms);
        wakers.current.add(done);
      }),
    [],
  );

  const run = useCallback(async () => {
    if (!job) return;
    const state = progress.current;
    let current: StepId = "write";
    const step = (id: StepId) => {
      current = id;
      mark(id, "active");
    };
    // Pictures (if asked for) are found, made or placed on the server right after the text is written. The slides wait a
    // few seconds for them, so each picture lands while its own slide is being built; late ones are added on arrival.
    const source = job.summary.pictures;
    const images = (id: string, body: Record<string, unknown>) => apiFetch<IllustrateResponse>(`/api/projects/${id}/images`, { method: "POST", body: JSON.stringify(body) });
    const ownPictures = async (id: string): Promise<IllustrateResponse> => {
      const assetIds: string[] = [];
      const errors: string[] = [];
      for (const picture of job.pictures) {
        const form = new FormData();
        form.append("file", picture);
        form.append("alt", picture.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").slice(0, 200));
        try {
          const stored = await apiFetch<{ asset: { id: string } }>(`/api/projects/${id}/assets`, { method: "POST", body: form });
          assetIds.push(stored.asset.id);
        } catch (uploadError) {
          errors.push(`${picture.name}: ${uploadError instanceof Error ? uploadError.message : "could not be added"}`);
        }
      }
      if (!assetIds.length) return { done: [], skipped: [], errors: errors.length ? errors : ["No picture was added"], project: null };
      const placed = await images(id, { action: "place", assetIds });
      return { ...placed, errors: [...errors, ...placed.errors] };
    };
    const requestPictures = async (id: string): Promise<IllustrateResponse> => {
      if (source === "mine") return ownPictures(id);
      if (source === "web") return images(id, { action: "web", limit: 3 });
      if (source === "auto") return images(id, { action: "auto", limit: 3 });
      const first = await images(id, { action: "illustrate", limit: 3 });
      // This server has online pictures switched off: the offline style (drawn on this computer) still works.
      if (!first.done.length && first.errors.some((message) => /switched off/i.test(message))) return images(id, { action: "illustrate", limit: 3, style: "abstract" });
      return first;
    };
    const pics = { settled: false, applied: false, exported: false, result: null as IllustrateResponse | null, error: "" };
    let picturesJob: Promise<void> | null = null;
    /** Puts the finished pictures into the deck being shown (once) and says what was done. */
    const applyPictures = () => {
      if (!pics.settled || pics.applied) return;
      pics.applied = true;
      const result = pics.result;
      if (result?.project) setDeck(result.project);
      const photos = source === "web" || (source === "auto" && result?.source === "web");
      const where = (result?.done ?? []).map((entry) => (entry.slide === 1 ? "the cover" : `slide ${entry.slide}`));
      const list = where.length > 1 ? `${where.slice(0, -1).join(", ")} and ${where.at(-1)}` : where[0];
      mark(
        "pictures",
        result?.done.length ? "done" : "skipped",
        result?.done.length
          ? `${plural(result.done.length, photos ? "photo" : "picture")} on ${list}${photos ? " · credits kept" : ""}`
          : pics.error || result?.errors[0]
            ? `No pictures this time (${pics.error || result?.errors[0]}); add them later in the Images tab`
            : "No slide needed a picture",
      );
    };
    /** The PowerPoint file was built before the pictures existed: build it again so the download has them. */
    const exportAgain = async () => {
      if (pics.exported || !pics.result?.done.length || !state.projectId) return;
      pics.exported = true;
      const rebuilt = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${state.projectId}/export`, { method: "POST" }).catch(() => null);
      const exported = rebuilt?.project.exports[0];
      if (!rebuilt || !exported) return;
      setDeck(rebuilt.project);
      setFile((current) => (current ? { ...current, bytes: exported.bytes } : current));
      mark("build", "done", `${plural(rebuilt.project.slides.length, "editable slide")} · ${formatBytes(exported.bytes)} · with the pictures`);
    };
    setError(null);
    try {
      if (job.kind === "create") {
        // 1. Upload
        if (job.files.length && !state.documentIds) {
          step("upload");
          const form = new FormData();
          job.files.forEach((file) => form.append("files", file));
          const upload = await apiFetch<{ documents: { id: string; suggestedTitle?: string }[]; errors: { filename: string; message: string }[] }>("/api/documents", { method: "POST", body: form });
          if (upload.errors.length) setWarnings((list) => [...list, ...upload.errors.map((entry) => `${entry.filename}: ${entry.message}`)]);
          if (!upload.documents.length) throw new Error(upload.errors[0]?.message ?? "None of the files could be read.");
          state.documentIds = upload.documents.map((document) => document.id);
          const fileTitle = upload.documents.find((document) => document.suggestedTitle)?.suggestedTitle ?? "";
          if (job.titleFromFiles) {
            const names = job.files.map((file) => file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ")).join(", ");
            state.topic = job.summary.rebuild ? fileTitle || names : `Evidence review of ${fileTitle || names}`;
            setTopic(state.topic);
          }
          mark("upload", "done", `${plural(upload.documents.length, "file")} read${upload.errors.length ? `, ${upload.errors.length} could not be read` : ""}`);
        }

        // 2. Read, research and plan: one request; the server does them in that order.
        if (!state.projectId) {
          step("read");
          const researchOn = !job.summary.rebuild && job.summary.research;
          const pace = window.setTimeout(() => {
            mark("read", "done");
            step(researchOn ? "research" : "plan");
          }, 900);
          let plan: PlanResponse;
          try {
            plan = await apiFetch<PlanResponse>("/api/projects/plan", {
              method: "POST",
              body: JSON.stringify({ ...job.request, topic: state.topic, documentIds: state.documentIds ?? [], build: true }),
            });
          } finally {
            window.clearTimeout(pace);
          }
          state.projectId = plan.projectId;
          setProjectId(plan.projectId);
          rememberBuild(plan.projectId);
          // The server reads details typed in the topic box ("…, for hospital managers, 10 slides"): show what it understood.
          if (!job.summary.rebuild && plan.brief.title) setTopic(plan.brief.title);
          mark("read", "done", `For ${plan.brief.audience || job.request.audience || "your audience"}, told as ${ARC[plan.brief.arc] ?? "a clear story"}`);
          if (!job.summary.rebuild) {
            const research = plan.brief.research;
            mark("research", research.status === "added" || research.status === "reused" ? "done" : "skipped", research.status === "skipped" && !researchOn ? "Switched off for this deck" : research.message);
          }
          setOutline(plan.outline);
          mark("plan", "done", `${plural(plan.outline.length, "slide")}: ${plan.outline.slice(0, 3).map((item) => item.title).join(" · ")}${plan.outline.length > 3 ? " …" : ""}`);
        }
      }

      // 3. Write: the full pipeline in one request (text, layouts, quality check and the PowerPoint file).
      let response: GenerateResponse | null = null;
      if (!state.generated) {
        const plannedAt = performance.now();
        step("write");
        const id = state.projectId;
        if (!id) throw new Error("The deck was not created.");
        rememberBuild(id);
        response = await apiFetch<GenerateResponse>(`/api/projects/${id}/generate`, {
          method: "POST",
          body: JSON.stringify(job.kind === "outline" ? { mode: "full", outline: job.outline } : { mode: "full" }),
        });
        state.generated = true;
        const now = performance.now();
        const hold = Math.max(PLAN_VISIBLE_MS - (now - plannedAt), MAKING_VISIBLE_MS - (now - startedAt.current), 0);
        if (hold > 0) await sleep(hold);
        setDeck(response.project);
        const count = response.project.slides.length;
        mark("write", "done", job.summary.rebuild ? `${plural(count, "slide")} rebuilt from your file` : `${plural(count, "slide")} written`);
      }

      // 4. Pictures (never block the deck: on failure the slides stay as they are, and the Images tab can add them).
      if (source !== "none" && !state.pictured && state.projectId) {
        state.pictured = true;
        step("pictures");
        mark("pictures", "active", PICTURE_WORKING[source]);
        picturesJob = requestPictures(state.projectId)
          .then(
            (result) => {
              pics.result = result;
            },
            (pictureError) => {
              pics.error = pictureError instanceof Error ? pictureError.message : "error";
            },
          )
          .finally(() => {
            pics.settled = true;
          });
        await Promise.race([picturesJob, pause(PICTURE_WAIT_MS[source])]);
        if (pics.settled) applyPictures();
        else mark("pictures", "active", "Still working: each picture is added the moment it is ready");
      }

      // 5. Design: every real slide is built on the canvas by the crew, with its pictures; then checked and saved.
      if (response) {
        const built = response.project;
        const slides = built.slides;
        const count = Math.max(1, slides.length);
        step("design");
        // Whatever time is left of the ~30 s is shared out between the slides.
        const tail = checkTime(count) + BUILD_MS + OPEN_MS;
        const budget = TARGET_MS - (performance.now() - startedAt.current) - tail;
        const perSlide = Math.round(Math.min(SLIDE_MAX_MS, Math.max(SLIDE_MIN_MS, budget / count)));
        for (let index = 0; index < slides.length && !skipRef.current; index += 1) {
          applyPictures(); // pictures that arrived meanwhile go on the slides still to come (never mid-slide)
          mark("design", "active", `Slide ${index + 1} of ${slides.length}: ${slides[index].title}`);
          setStage({ index, duration: perSlide, play: true });
          await pause(perSlide);
          if (!skipRef.current) setRevealed(index + 1);
        }
        applyPictures();
        setRevealed(slides.length);
        setStage({ index: Math.max(0, slides.length - 1), duration: perSlide, play: false });
        const layouts = new Set(slides.map((slide) => slide.layout)).size;
        mark("design", "done", `“${built.theme.name}” style · ${plural(layouts, "different layout")}`);

        step("check");
        setChecked(true);
        await pause(checkTime(count));
        const repaired = response.result.validation?.repaired ?? 0;
        mark("check", "done", `Quality ${built.qualityScore ?? response.result.qualityScore}/100 · ${repaired ? `${plural(repaired, "slide")} fixed automatically` : "nothing needed fixing"}`);

        step("build");
        const integrity = response.result.validation?.integrity;
        const exported = built.exports[0];
        setFile({ name: exported?.filename || fileName(built.title), bytes: integrity?.bytes ?? exported?.bytes ?? 0, slides: integrity?.slideCount ?? slides.length });
        await pause(BUILD_MS);
        mark("build", integrity && !integrity.ok ? "failed" : "done", integrity ? `${plural(integrity.slideCount, "editable slide")} · ${formatBytes(integrity.bytes)}${integrity.ok ? " · file checked" : " · needs attention"}` : "Editable PowerPoint ready");
        if (response.result.warnings.length) setWarnings((list) => [...list, ...response.result.warnings.filter((warning) => !/gemini|api key/i.test(warning)).slice(0, 3)]);
      }

      // Pictures still on their way: the deck is finished either way, so wait for them here, then save the file again.
      if (picturesJob) {
        if (!pics.settled) {
          current = "pictures";
          mark("pictures", "active", "Finishing the last pictures…");
          await picturesJob;
        }
        applyPictures();
        await exportAgain();
      }

      // 6. Custom template (never blocks the deck: on failure it keeps the built-in style).
      if (job.customId && !state.templated && state.projectId) {
        step("template");
        try {
          await apiFetch(`/api/projects/${state.projectId}/template`, { method: "POST", body: JSON.stringify({ action: "apply", templateId: job.customId }) });
          const refreshed = await apiFetch<{ project: ProjectBundle }>(`/api/projects/${state.projectId}`).catch(() => null);
          if (refreshed?.project) setDeck(refreshed.project);
          mark("template", "done", `${job.summary.styleName} applied to every slide`);
        } catch (applyError) {
          mark("template", "skipped", `Could not be applied (${applyError instanceof Error ? applyError.message : "error"}); the built-in style was kept`);
        }
        state.templated = true;
      }

      // 7. Into the editor.
      step("open");
      const wait = MIN_VISIBLE_MS - (performance.now() - startedAt.current);
      if (wait > 0) await sleep(wait);
      await pause(OPEN_MS);
      mark("open", "done");
      if (alive.current && state.projectId) router.replace(`/studio/${state.projectId}${job.after === "script" ? "?open=script" : ""}`);
    } catch (runError) {
      const message = runError instanceof Error ? runError.message : "Something went wrong";
      mark(current, "failed", message);
      setError(message);
    }
  }, [job, mark, pause, router]);

  // Start once. In development React mounts twice; claimBuild keeps it to one run.
  useEffect(() => {
    if (!job || !claimBuild(job)) return;
    startedAt.current = performance.now();
    // Reduced motion: the slides are shown finished, with no assembly.
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) skipRef.current = true;
    // Not cancelled on cleanup: the job is claimed, so the second development mount relies on this run.
    queueMicrotask(() => void run());
  }, [job, run]);

  // Finished or skipped: the crew leaves the canvas.
  const playing = Boolean(stage?.play);
  useEffect(() => {
    if (!playing) crew.dismiss();
  }, [playing, crew]);

  // The slide being written: the label walks through the planned slides while the server writes.
  const writing = steps.find((step) => step.id === "write")?.state === "active" && !deck;
  const finished = steps.length > 0 && steps.every((step) => step.state === "done" || step.state === "skipped");
  useEffect(() => {
    if (!writing || !outline.length) return;
    const timer = window.setInterval(() => setWritingIndex((index) => Math.min(outline.length - 1, index + 1)), 240);
    return () => window.clearInterval(timer);
  }, [writing, outline.length]);

  const retry = () => {
    setSteps((current) => current.map((step) => (step.state === "failed" ? { ...step, state: "pending", detail: undefined } : step)));
    void run();
  };

  const skip = () => {
    skipRef.current = true;
    setSkipped(true);
    setStage((current) => (current ? { ...current, play: false } : current));
    [...wakers.current].forEach((wake) => wake());
  };

  const slides = deck?.slides ?? [];
  const doneCount = steps.filter((step) => step.state === "done" || step.state === "skipped").length;
  const designShare = deck && steps.find((step) => step.id === "design")?.state === "active" && slides.length ? revealed / slides.length : 0;
  const percent = steps.length ? Math.round(((doneCount + designShare) / steps.length) * 100) : 0;
  // The latest step that is running (pictures can still be finishing while the slides are designed).
  const activeStep = [...steps].reverse().find((step) => step.state === "active");
  const pictureWait = !stage && Boolean(deck) && steps.find((step) => step.id === "pictures")?.state === "active";
  const stageSlide = stage && deck ? slides[Math.min(stage.index, slides.length - 1)] : null;
  const title = deck?.title ?? (job ? topic || job.summary.topic : "New presentation");
  const buildDone = steps.find((step) => step.id === "build")?.state === "done";

  return (
    <div className="sf-studio flex h-screen flex-col gap-2 overflow-hidden p-2 text-[#eeebe3] lg:gap-3 lg:p-3" data-sf-build>
      <header className="st-card flex shrink-0 flex-wrap items-center gap-2 rounded-[28px] px-3 py-2">
        <StudioBrand />
        <p className="min-w-0 flex-1 truncate px-3 text-[14px] font-extrabold text-[#ffffff]">{title}</p>
        {job && (
          <div className="flex items-center gap-2.5 pr-1">
            <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-extrabold ${error ? "text-[#ffb3bd]" : finished ? "text-[#8ad4a8]" : "text-[#d3ddd7]"}`} aria-live="polite">
              {error ? "✕ Stopped" : finished ? "✓ Ready" : (
                <>
                  <span className="h-2.5 w-2.5 rounded-full border-2 border-[#ca0013] border-t-transparent spin-slow" aria-hidden />
                  {activeStep?.label ?? "Starting"}…
                </>
              )}
            </span>
            <span className="hidden h-2 w-36 overflow-hidden rounded-full bg-[rgba(255,255,255,0.07)] sm:block" aria-hidden>
              <span className="block h-full rounded-full bg-[#ca0013] transition-all duration-500" style={{ width: `${percent}%` }} />
            </span>
            <span className="hidden w-9 text-right text-[11.5px] font-black text-[#b7c6c2] sm:block">{percent}%</span>
          </div>
        )}
      </header>

      {!job ? (
        <main className="st-stage grid min-h-0 flex-1 place-items-center rounded-[28px] p-6">
          <div className="st-card w-full max-w-[460px] rounded-[28px] p-6 text-center">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#ffb3bd]">Nothing is being made here</p>
            <h1 className="mt-2 text-[22px] font-black leading-tight text-[#ffffff]">Start a presentation from the home page</h1>
            <p className="mt-2 text-[13px] font-semibold leading-relaxed text-[#b7c6c2]">This page shows a deck while it is being made. If you reloaded it, the deck you started may already be finished.</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {previousBuild && (
                <Link href={`/studio/${previousBuild}`} className="rounded-full bg-[#ca0013] px-5 py-2.5 text-[13px] font-black text-white shadow-[0_12px_28px_-8px_rgba(202,0,19,0.35)] transition hover:-translate-y-px hover:bg-[#a80010]">
                  Open the deck I started
                </Link>
              )}
              <Link href="/" className="rounded-full border-2 border-[rgba(202,0,19,0.55)] px-5 py-2 text-[13px] font-black text-[#ffb3bd] transition hover:-translate-y-px">
                Create a presentation
              </Link>
            </div>
          </div>
        </main>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-y-auto lg:grid-cols-[168px_minmax(0,1fr)_292px] lg:gap-3 lg:overflow-hidden 2xl:grid-cols-[224px_168px_minmax(0,1fr)_332px]">
          {/* Your request (below 1536 px it folds away so the stage gets the room; the steps say the same) */}
          <aside className="st-card hidden min-h-0 flex-col overflow-hidden rounded-[28px] 2xl:flex">
            <div className="scroll-thin flex-1 overflow-y-auto p-3">
              <p className="mono-label mb-2 px-1 text-[#8a978f]">Your request</p>
              <dl className="space-y-2.5 rounded-[20px] bg-[rgba(255,255,255,0.07)] p-3">
                {[
                  ["Topic", topic || job.summary.topic || "From your file"],
                  ["For", job.summary.audienceLabel],
                  ["Style", job.summary.styleName],
                  ["Length", job.summary.length],
                  ...(job.summary.rebuild ? [] : [["Research", job.summary.research ? "On (Wikipedia)" : "Off"]]),
                  ...(job.summary.pictures !== "none" ? [["Pictures", job.summary.pictures === "mine" ? `${plural(job.pictures.length, "picture")} of yours` : PICTURE_SUMMARY[job.summary.pictures]]] : []),
                  ...(job.summary.files.length ? [["Files", job.summary.files.join(", ")]] : []),
                  ...(job.kind === "outline" ? [["Slide list", "Approved by you"]] : []),
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-[9.5px] font-extrabold uppercase tracking-[0.12em] text-[#8a978f]">{label}</dt>
                    <dd className="mt-0.5 break-words text-[12px] font-bold leading-snug text-[#eeebe3]">{value}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 px-1 text-[10.5px] font-semibold leading-relaxed text-[#8a978f]">The editor opens here by itself as soon as the deck is ready.</p>
            </div>
          </aside>

          {/* Slides: each one appears here only once it has been made on the canvas (nothing is shown ahead of time) */}
          <div className="st-card hidden min-h-0 flex-col overflow-hidden rounded-[28px] lg:flex">
            <div className="flex shrink-0 items-center justify-between px-3.5 pb-2 pt-3">
              <span className="mono-label text-[#8a978f]">Slides</span>
              {slides.length > 0 && <span className="text-[10px] font-extrabold text-[#8a978f]">{`${Math.min(revealed, slides.length)}/${slides.length}`}</span>}
            </div>
            <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2.5 pb-3" data-sf-build-rail>
              {deck &&
                slides.slice(0, revealed).map((slide, index) => (
                  <div key={slide.id} className="relative w-full shrink-0 overflow-hidden rounded-[12px] border border-[rgba(183,198,194,0.22)]" data-sf-build-slide="real">
                    <div className="rise overflow-hidden">
                      <BuiltSlide slide={slide} theme={deck.theme} page={index + 1} total={slides.length} deckTitle={deck.title} />
                    </div>
                    {checked && (
                      <span className="sf-check-pop absolute right-1.5 top-1.5 z-[2] grid h-5 w-5 place-items-center rounded-full bg-[#1d7a45] text-[10px] font-black text-white shadow-[0_4px_10px_rgba(0,0,0,0.3)]" style={{ animationDelay: `${index * CHECK_PER_SLIDE_MS}ms` }} aria-hidden>
                        ✓
                      </span>
                    )}
                    <div className="flex items-center gap-1 px-2 py-1">
                      <span className="text-[9px] font-bold text-[#8a978f]">{String(index + 1).padStart(2, "0")}</span>
                      <span className="truncate text-[9.5px] font-bold text-[#b7c6c2]">{LAYOUT_MAP[slide.layout as keyof typeof LAYOUT_MAP]?.label ?? "Slide"}</span>
                    </div>
                  </div>
                ))}
              {deck && stage?.play && stage.index >= revealed && slides[stage.index] && (
                <div key={`landing-${stage.index}`} className="relative w-full shrink-0 overflow-hidden rounded-[12px] border-2 border-dashed border-[rgba(202,0,19,0.6)]" data-sf-build-slide="landing">
                  <div className="grid aspect-video place-items-center bg-[rgba(202,0,19,0.07)]" data-sf-landing-box>
                    <span className="flex items-center gap-1.5 text-[9px] font-extrabold text-[#ffb3bd]">
                      <span className="h-2 w-2 rounded-full border-2 border-[#ca0013] border-t-transparent spin-slow" aria-hidden />
                      Being made
                    </span>
                  </div>
                  <div className="flex items-center gap-1 px-2 py-1">
                    <span className="text-[9px] font-bold text-[#8a978f]">{String(stage.index + 1).padStart(2, "0")}</span>
                    <span className="truncate text-[9.5px] font-bold text-[#b7c6c2]">{LAYOUT_MAP[slides[stage.index].layout as keyof typeof LAYOUT_MAP]?.label ?? "Slide"}</span>
                  </div>
                </div>
              )}
              {!revealed && !(deck && stage?.play) && (
                <p className="px-1 pt-1 text-[10.5px] font-semibold leading-snug text-[#8a978f]" data-sf-build-rail-empty>
                  {outline.length ? `${plural(outline.length, "slide")} planned. Each one appears here as soon as it is made.` : "Each slide appears here as soon as it is made."}
                </p>
              )}
            </div>
          </div>

          {/* The slide being made */}
          <main className="st-stage flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[28px]">
            <div className="scroll-thin flex min-h-0 flex-1 flex-col items-center overflow-y-auto overflow-x-hidden p-4 lg:p-6">
              <div className="flex w-full max-w-[1000px] items-center justify-between gap-3 pb-2.5">
                <span className="mono-label min-w-0 truncate text-[#8a978f]" data-sf-stage-label>
                  {stageSlide ? `Slide ${Math.min(stage!.index + 1, slides.length)} of ${slides.length}` : pictureWait ? "Finding the best pictures" : writing && outline[writingIndex] ? `Writing slide ${writingIndex + 1} of ${outline.length}` : "Building your deck"}
                  {stageSlide && <span className="ml-2 normal-case tracking-normal text-[#9aa8a2]">· {stageSlide.title}</span>}
                  {!stageSlide && writing && outline[writingIndex] && <span className="ml-2 normal-case tracking-normal text-[#9aa8a2]">· {outline[writingIndex].title}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-[10.5px] font-bold text-[#8a978f]">{deck?.theme.name ?? job.summary.styleName}</span>
                  {stage?.play && !skipped && (
                    <button type="button" onClick={skip} className="rounded-full border border-[rgba(183,198,194,0.32)] bg-[rgba(255,255,255,0.045)] px-3 py-1 text-[11.5px] font-extrabold text-[#eeebe3] transition hover:border-[#ca0013]" data-sf-build-skip>
                      Skip animation ›
                    </button>
                  )}
                </span>
              </div>
              {stageSlide && deck && stage ? (
                <div className="relative w-full max-w-[1000px]">
                  {/* The crew's cursors (plain DOM, moved without re-rendering). First, so it is ready before the slide starts. */}
                  <div ref={attachCrew} className="pointer-events-none absolute inset-0 z-[6]" data-sf-crew-host aria-hidden />
                  <StageSlide key={stageSlide.id} slide={stageSlide} theme={deck.theme} page={stage.index + 1} total={slides.length} deckTitle={deck.title} duration={stage.duration} play={stage.play} crew={crew} />
                </div>
              ) : (
                <div className="w-full max-w-[560px] overflow-hidden rounded-[24px] shadow-[0_28px_60px_-22px_rgba(0,0,0,0.45)]" data-sf-showcase data-sf-build-canvas="making">
                  <CreationShowcase topic={topic || job.summary.topic || job.summary.files.join(", ") || "Your presentation"} eyebrow="" steps={[]} speed={1.6} />
                </div>
              )}
              {file && (
                <div className="st-card rise mt-4 flex w-full max-w-[520px] items-center gap-3 rounded-[22px] p-3" data-sf-build-file>
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-[#ca0013] text-[10px] font-black tracking-wide text-white shadow-[0_10px_22px_-10px_rgba(202,0,19,0.75)]">PPTX</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-extrabold text-[#ffffff]">{file.name}</p>
                    <p className="text-[11px] font-semibold text-[#b7c6c2]">
                      {plural(file.slides, "editable slide")}
                      {file.bytes ? ` · ${formatBytes(file.bytes)}` : ""}
                    </p>
                    <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[rgba(255,255,255,0.07)]">
                      <span className={`block h-full rounded-full bg-[#ca0013] ${skipped ? "" : "sf-file-fill"}`} />
                    </span>
                  </div>
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12px] font-black ${buildDone ? "sf-check-pop bg-[#1d7a45] text-white" : "border border-[rgba(183,198,194,0.32)] text-[#8a978f]"}`} aria-hidden>
                    {buildDone ? "✓" : "…"}
                  </span>
                </div>
              )}
              {error && (
                <div className="mt-4 w-full max-w-[640px] rounded-[24px] border border-[rgba(202,0,19,0.45)] bg-[rgba(202,0,19,0.12)] p-4" role="alert">
                  <p className="text-[13px] font-extrabold text-[#ffb3bd]">The deck could not be finished</p>
                  <p className="mt-1 text-[12.5px] font-semibold leading-relaxed text-[#eeebe3]">{error}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={retry} className="rounded-full bg-[#ca0013] px-4 py-2 text-[12.5px] font-black text-white shadow-[0_12px_28px_-8px_rgba(202,0,19,0.35)] transition hover:bg-[#a80010]">
                      Try again
                    </button>
                    <Link href="/" className="rounded-full border border-[rgba(183,198,194,0.32)] px-4 py-2 text-[12.5px] font-extrabold text-[#eeebe3] transition hover:border-[#ca0013]">
                      Back to the form
                    </Link>
                    {projectId && deck && (
                      <Link href={`/studio/${projectId}`} className="rounded-full border border-[rgba(183,198,194,0.32)] px-4 py-2 text-[12.5px] font-extrabold text-[#eeebe3] transition hover:border-[#ca0013]">
                        Open the deck anyway
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </div>
          </main>

          {/* What is happening, step by step */}
          <section className="st-card min-h-0 overflow-hidden rounded-[28px]">
            <div className="scroll-thin h-full overflow-y-auto p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="mono-label text-[#8a978f]">{job.summary.rebuild ? "Rebuilding your presentation" : "Creating your presentation"}</p>
                  <h2 className="mt-1 text-[19px] font-black leading-tight tracking-[-0.01em] text-[#ffffff]">{error ? "Stopped" : finished ? "Ready" : "Working on it"}</h2>
                </div>
                <ElapsedClock running={!error && !finished} />
              </div>
              <ol className="mt-4 space-y-0" data-sf-build-steps>
                {steps.map((step, index) => (
                  <li key={step.id} className="relative flex gap-3 pb-3.5 last:pb-0" data-step={step.id} data-state={step.state}>
                    {index < steps.length - 1 && <span className="absolute left-[11px] top-6 h-[calc(100%-20px)] w-px bg-[rgba(183,198,194,0.3)]" aria-hidden />}
                    <span
                      className={`relative z-[1] grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-black ${
                        step.state === "done"
                          ? "bg-[#1d7a45] text-white"
                          : step.state === "failed"
                            ? "bg-[#ca0013] text-white"
                            : step.state === "active"
                              ? "border-2 border-[#ca0013] bg-[#171e19] text-[#ffffff]"
                              : "border border-[rgba(183,198,194,0.32)] bg-[#171e19] text-[#8a978f]"
                      }`}
                      aria-hidden
                    >
                      {step.state === "done" ? "✓" : step.state === "failed" ? "✕" : step.state === "skipped" ? "–" : step.state === "active" ? <span className="h-2.5 w-2.5 rounded-full border-2 border-[#ca0013] border-t-transparent spin-slow" /> : index + 1}
                    </span>
                    <div className="min-w-0 pt-0.5">
                      <p className={`text-[12.5px] font-extrabold leading-tight ${step.state === "pending" ? "text-[#8a978f]" : step.state === "failed" ? "text-[#ffb3bd]" : "text-[#ffffff]"}`}>
                        {step.label}
                        {step.state === "active" && "…"}
                      </p>
                      {step.detail && <p className="mt-0.5 text-[11px] font-semibold leading-snug text-[#b7c6c2]">{step.detail}</p>}
                    </div>
                  </li>
                ))}
              </ol>
              {warnings.length > 0 && (
                <ul className="mt-4 space-y-1 rounded-[20px] border border-[rgba(202,0,19,0.3)] bg-[rgba(202,0,19,0.08)] p-3">
                  {warnings.map((warning) => (
                    <li key={warning} className="text-[11px] font-semibold leading-snug text-[#ffb3bd]">⚠ {warning}</li>
                  ))}
                </ul>
              )}
              <p className="sr-only" aria-live="polite">{activeStep ? `${activeStep.label}…` : finished ? "Ready" : ""}</p>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
