"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Icon } from "@/components/icons";

/**
 * Home page demo: a looping, editor-style animation of a deck being made and then edited.
 *   1. Topic   - a topic types itself into the prompt and "Generate" is pressed.
 *   2. Design  - the slide builds: title types in, accent bar grows, bullets slide in, chart bars rise, a trend arrow
 *                draws itself and its figure counts up; thumbnails pop into the slide rail.
 *   3. Edit    - a cursor selects the title (selection box, handles, floating toolbar), rewrites it and recolours
 *                the accent.
 *   4. Ready   - status turns to "Ready to present", then the stage fades and the loop starts again.
 * Everything is derived from one clock (t, in ms), so the pieces can never drift apart. Sizes use container-query
 * units, so the demo scales with its column. Respects prefers-reduced-motion (shows the finished slide, no motion)
 * and only runs while it is on screen.
 *
 * With `topic`, it plays the user's own topic while their deck is really being made: the prompt is already filled,
 * the loop starts at "Generate", the status row is hidden (the form shows the real progress) and the edit scene
 * keeps their title, only selecting and recolouring it.
 */

const LOOP = 13000;
const TICK = 40;
const PROMPT = "Solar energy for class 8";
const OLD_TITLE = "Why solar is winning";
const NEW_TITLE = "Solar is now the cheapest power";
const BULLETS = ["Cheaper every year", "Clean and quiet", "Works on any rooftop"];
const BARS = [16, 23, 29, 38, 49];

// Timeline (ms)
const T = {
  promptType: 300,
  press: 1500,
  design: 1900,
  eyebrow: 2100,
  titleType: 2300,
  accent: 3150,
  bullets: 3350,
  bars: 4100,
  line: 4800,
  arrow: 5600,
  edit: 6600,
  select: 7300,
  erase: 7700,
  retype: 8350,
  toColour: 9600,
  recolour: 10100,
  ready: 10500,
  fadeOut: 12400,
} as const;
const STATIC_FRAME = 11200; // what reduced-motion users see: the finished, edited slide

const RED = "#ca0013";
const BLUE = "#2563eb";
const SELECT = "#0ea5a4";
const INK = "#171e19";
const MUTED = "#5c6a63";

const typed = (text: string, t: number, start: number, perChar: number) => text.slice(0, Math.max(0, Math.min(text.length, Math.floor((t - start) / perChar))));
const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const ease = "cubic-bezier(.2,.8,.2,1)";

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const reducedMotionNow = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function titleAt(t: number, first: string, rewrite: boolean): { text: string; typing: boolean } {
  if (t < T.titleType) return { text: "", typing: false };
  const perChar = Math.min(40, Math.floor(1300 / Math.max(1, first.length)));
  if (t < T.erase || !rewrite) return { text: typed(first, t, T.titleType, perChar), typing: t < T.titleType + first.length * perChar + 200 };
  if (t < T.retype) {
    const left = first.length - Math.floor((t - T.erase) / 30);
    return { text: first.slice(0, Math.max(0, left)), typing: true };
  }
  return { text: typed(NEW_TITLE, t, T.retype, 35), typing: t < T.retype + NEW_TITLE.length * 35 + 200 };
}

/** Cursor position in container units (cqw) and whether it is shown. */
function cursorAt(t: number): { x: number; y: number; shown: boolean } {
  if (t < 900) return { x: 97, y: 40, shown: false };
  if (t < 2000) return { x: 86, y: 7.5, shown: true }; // on "Generate"
  if (t < 6400) return { x: 97, y: 62, shown: false };
  if (t < T.edit) return { x: 92, y: 60, shown: true };
  if (t < T.toColour) return { x: 47, y: 30, shown: true }; // on the title
  if (t < T.ready) return { x: 60.3, y: 15.6, shown: true }; // on the blue swatch
  if (t < 11200) return { x: 95, y: 70, shown: true };
  return { x: 97, y: 72, shown: false };
}

const CLICKS = [T.press, T.select - 150, T.recolour];

const shorten = (text: string, max: number) => {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ") > max * 0.6 ? cut.lastIndexOf(" ") : max).trim()}…`;
};

export function CreationShowcase({
  children,
  topic,
  eyebrow,
  steps,
  step = 0,
  speed = 1,
}: {
  children?: ReactNode;
  topic?: string;
  eyebrow?: string;
  /** Real progress steps (the form passes them while a deck is being made); replaces the demo's Topic/Design/Edit/Present. */
  steps?: string[];
  step?: number;
  /** Clock speed. Real runs are short (often under 3 s), so the form plays the build faster to show all of it. */
  speed?: number;
}) {
  const reduced = useSyncExternalStore(subscribeReducedMotion, reducedMotionNow, () => false);
  const custom = Boolean(topic?.trim());
  const firstLoop = custom ? T.press - 200 : 0; // a real run starts with the prompt already filled
  const [clock, setClock] = useState(firstLoop);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (reduced) return;
    const node = boxRef.current;
    let timer: number | undefined;
    let last = 0;
    const start = () => {
      if (timer !== undefined) return;
      last = performance.now();
      timer = window.setInterval(() => {
        const now = performance.now();
        const dt = Math.min(200, now - last) * speed; // a throttled background tab should not skip whole scenes
        last = now;
        setClock((prev) => (prev + dt >= LOOP ? firstLoop : prev + dt));
      }, TICK);
    };
    const stop = () => {
      if (timer !== undefined) window.clearInterval(timer);
      timer = undefined;
    };
    // The home demo only runs while on screen; a real run (custom) plays at once, since the user is waiting on it.
    const observer = new IntersectionObserver(([entry]) => (entry?.isIntersecting || custom ? start() : stop()), { threshold: 0.15 });
    if (custom) start();
    if (node) observer.observe(node);
    return () => {
      observer.disconnect();
      stop();
    };
  }, [reduced, firstLoop, speed, custom]);

  const t = reduced ? STATIC_FRAME : clock;
  const phase = t < T.design ? 0 : t < T.edit ? 1 : t < T.ready ? 2 : 3;
  const status = ["Typing a topic…", "Designing your slides…", "Editing the slide…", "Ready to present"][phase];
  const promptText = custom ? shorten(topic ?? "", 70) : PROMPT;
  const prompt = custom ? promptText : typed(PROMPT, t, T.promptType, 45);
  const promptTyping = t >= T.promptType && t < T.press;
  const title = custom ? titleAt(t, shorten(topic ?? "", 44), false) : titleAt(t, OLD_TITLE, true);
  const accent = t >= T.recolour ? BLUE : RED;
  const selected = t >= T.select && t < T.ready;
  const cursor = cursorAt(t);
  const badge = Math.round(48 * clamp01((t - T.arrow) / 700));
  const stageVisible = (custom || t >= 150) && t < T.fadeOut;
  const slideIn = t >= T.design;
  const pop = (on: boolean, delayStyle: CSSProperties = {}): CSSProperties => ({
    opacity: on ? 1 : 0,
    transform: on ? "none" : "translateY(1.2cqw) scale(.96)",
    transition: `opacity .45s ${ease}, transform .45s ${ease}`,
    ...delayStyle,
  });

  return (
    <div className="relative">
      <div className={custom ? "hidden" : "flex items-center justify-between gap-2"}>
        <div className="flex items-center gap-1.5" aria-hidden>
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: "#ff5f57" }} />
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: "#febc2e" }} />
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: "#28c840" }} />
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-extrabold"
          style={{ background: phase === 3 ? "rgba(29,122,69,0.12)" : "rgba(202,0,19,0.08)", color: phase === 3 ? "#1d7a45" : "var(--sf-red-text)" }}
          aria-live="off"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${phase === 3 || reduced ? "" : "animate-pulse"}`} style={{ background: "currentColor" }} />
          {status}
        </span>
      </div>

      <div
        ref={boxRef}
        role="img"
        aria-label="Animated demo: a topic is typed, SlideForge builds a slide with a title, bullet points and a rising chart, then the title is selected, rewritten and recoloured."
        className={`relative w-full select-none ${custom ? "" : "mt-3"}`}
        style={{ containerType: "inline-size", aspectRatio: "100 / 78" }}
      >
        <div aria-hidden className="absolute inset-0" style={{ opacity: stageVisible || reduced ? 1 : 0, transition: "opacity .45s ease" }}>
          {/* Prompt bar */}
          <div
            className="absolute left-0 right-0 top-0 flex items-center"
            style={{ height: "12cqw", borderRadius: "3.2cqw", border: "1px solid var(--sf-border-strong, rgba(23,30,25,.14))", background: "var(--sf-white)", padding: "0 1.6cqw 0 3cqw", gap: "2cqw", boxShadow: promptTyping ? `0 0 0 .6cqw rgba(202,0,19,.12)` : "none", transition: "box-shadow .3s" }}
          >
            <span className="shrink-0" style={{ width: "4.6cqw", height: "4.6cqw", color: RED }}>
              <Icon name="redesign" size={20} className="h-full w-full" />
            </span>
            <span className="min-w-0 flex-1 truncate font-bold" style={{ fontSize: "3.5cqw", color: prompt ? "var(--sf-charcoal)" : "var(--sf-text-2)" }}>
              {prompt || "What is your presentation about?"}
              {promptTyping && <span className="sf-demo-caret" style={{ background: "var(--sf-charcoal)" }} />}
            </span>
            <span
              className="inline-flex shrink-0 items-center justify-center font-black text-white"
              style={{ height: "8cqw", padding: "0 3cqw", borderRadius: "2.4cqw", fontSize: "3cqw", gap: "1.2cqw", background: phase === 3 && !custom ? "#1d7a45" : RED, transform: t >= T.press && t < T.press + 220 ? "scale(.92)" : "none", transition: "transform .15s, background .3s" }}
            >
              {/* A real run never claims "Done": the form finishes and opens the editor when the deck is ready. */}
              {phase === 0 && t < T.press && !custom ? "Generate" : custom || phase < 2 ? (
                <>
                  <span className="sf-demo-spin" /> Working
                </>
              ) : (
                "✓ Done"
              )}
            </span>
          </div>

          {/* Slide rail */}
          {[0, 1, 2].map((i) => {
            const on = t >= [T.design + 100, T.bars + 300, T.arrow + 300][i];
            return (
              <div
                key={i}
                className="absolute overflow-hidden"
                style={{
                  left: 0,
                  top: `${16 + i * 13}cqw`,
                  width: "17cqw",
                  height: "10.6cqw",
                  borderRadius: "1.4cqw",
                  background: "#fff",
                  border: i === 0 ? `.45cqw solid ${accent}` : "1px solid rgba(23,30,25,.14)",
                  boxShadow: "0 .6cqw 1.6cqw -1cqw rgba(23,30,25,.35)",
                  ...pop(on),
                }}
              >
                {i === 0 && (
                  <div style={{ padding: "1.4cqw" }}>
                    <div style={{ height: "1.3cqw", width: "75%", background: INK, borderRadius: 2 }} />
                    <div style={{ height: ".6cqw", width: "30%", background: accent, marginTop: "1cqw", borderRadius: 2, transition: "background .4s" }} />
                    <div className="flex items-end" style={{ gap: ".5cqw", marginTop: "1.2cqw", marginLeft: "55%", height: "3cqw" }}>
                      {[30, 55, 80].map((h) => (
                        <span key={h} style={{ width: "1.2cqw", height: `${h}%`, background: accent, transition: "background .4s" }} />
                      ))}
                    </div>
                  </div>
                )}
                {i === 1 && (
                  <svg viewBox="0 0 34 21" className="h-full w-full">
                    <polyline points="4,16 11,12 18,13 25,7 30,4" fill="none" stroke={accent} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    <rect x="4" y="18" width="26" height=".8" fill="#c9d1cc" />
                  </svg>
                )}
                {i === 2 && (
                  <div className="grid h-full place-items-center" style={{ background: INK }}>
                    <div style={{ height: "1.3cqw", width: "60%", background: "#fff", borderRadius: 2 }} />
                  </div>
                )}
              </div>
            );
          })}

          {/* Empty canvas waiting for the slide */}
          <div
            className="absolute grid place-items-center font-bold"
            style={{
              left: "20cqw",
              right: 0,
              top: "16cqw",
              height: "50cqw",
              borderRadius: "1.8cqw",
              border: "2px dashed var(--sf-border-strong, rgba(23,30,25,.18))",
              color: "var(--sf-text-2)",
              fontSize: "2.8cqw",
              opacity: slideIn ? 0 : 0.8,
              transition: "opacity .3s",
            }}
          >
            {t >= T.press ? "Researching and designing…" : "Your slide appears here"}
          </div>
          {/* The slide (data-sf-demo markers let the integration test read the animation state) */}
          <div
            data-sf-demo="slide"
            className="absolute overflow-visible"
            style={{
              left: "20cqw",
              right: 0,
              top: "16cqw",
              height: "50cqw",
              borderRadius: "1.8cqw",
              background: "#ffffff",
              border: "1px solid rgba(23,30,25,.1)",
              boxShadow: "0 2.4cqw 5cqw -3cqw rgba(23,30,25,.45)",
              opacity: slideIn ? 1 : 0,
              transform: slideIn ? "none" : "scale(.94)",
              transition: `opacity .5s ${ease}, transform .5s ${ease}`,
            }}
          >
            <div className="absolute inset-0" style={{ padding: "4.4cqw 4.6cqw" }}>
              <p className="font-black uppercase" style={{ fontSize: "1.9cqw", letterSpacing: ".3cqw", color: accent, ...pop(t >= T.eyebrow), transition: `opacity .45s ${ease}, transform .45s ${ease}, color .4s` }}>
                {eyebrow === undefined ? "Science · Class 8" : shorten(eyebrow, 34)}
              </p>

              <div className="relative" style={{ marginTop: "1.4cqw", minHeight: "10cqw" }}>
                <h3
                  data-sf-demo="title"
                  className="relative inline-block font-black"
                  style={{
                    fontSize: "4.3cqw",
                    lineHeight: 1.12,
                    color: INK,
                    outline: selected ? `.35cqw solid ${SELECT}` : ".35cqw solid transparent",
                    outlineOffset: "1cqw",
                    borderRadius: ".6cqw",
                    transition: "outline-color .2s",
                  }}
                >
                  {title.text || " "}
                  {title.typing && <span className="sf-demo-caret" style={{ background: INK }} />}
                  {selected &&
                    ["-1.9cqw auto auto -1.9cqw", "-1.9cqw -1.9cqw auto auto", "auto auto -1.9cqw -1.9cqw", "auto -1.9cqw -1.9cqw auto"].map((inset) => (
                      <span key={inset} className="absolute" style={{ inset, width: "1.8cqw", height: "1.8cqw", borderRadius: "50%", background: "#fff", border: `.35cqw solid ${SELECT}` }} />
                    ))}
                </h3>

                {/* Floating toolbar */}
                <div
                  className="absolute flex items-center"
                  style={{
                    left: "20cqw",
                    top: "-9.4cqw",
                    gap: "1.3cqw",
                    padding: "1cqw 1.6cqw",
                    borderRadius: "1.6cqw",
                    background: "#fff",
                    boxShadow: "0 1cqw 3cqw -1cqw rgba(23,30,25,.45)",
                    border: "1px solid rgba(23,30,25,.08)",
                    zIndex: 3,
                    ...pop(selected),
                  }}
                >
                  <span className="font-black" style={{ fontSize: "2.4cqw", color: INK }}>B</span>
                  <span className="font-black italic" style={{ fontSize: "2.4cqw", color: INK }}>I</span>
                  <span className="font-bold" style={{ fontSize: "2.2cqw", color: MUTED }}>Aa</span>
                  <span style={{ width: 1, height: "2.6cqw", background: "rgba(23,30,25,.15)" }} />
                  {[RED, BLUE, "#1d7a45"].map((colour) => (
                    <span
                      key={colour}
                      style={{
                        width: "2.6cqw",
                        height: "2.6cqw",
                        borderRadius: "50%",
                        background: colour,
                        boxShadow: colour === accent ? `0 0 0 .4cqw #fff, 0 0 0 .75cqw ${colour}` : "none",
                        transition: "box-shadow .25s",
                      }}
                    />
                  ))}
                </div>
              </div>

              <div style={{ height: ".9cqw", borderRadius: 4, background: accent, marginTop: "1.6cqw", width: t >= T.accent ? "14cqw" : 0, transition: `width .55s ${ease}, background .4s` }} />

              <div className="flex" style={{ marginTop: "2.6cqw", gap: "3cqw" }}>
                <ul className="flex-1" style={{ display: "grid", gap: "1.7cqw" }}>
                  {BULLETS.map((text, i) => {
                    const on = t >= T.bullets + i * 250;
                    return (
                      <li
                        data-sf-demo="bullet"
                        key={text}
                        className="flex items-center font-bold"
                        style={{ gap: "1.4cqw", fontSize: "2.5cqw", color: "#39463f", opacity: on ? 1 : 0, transform: on ? "none" : "translateX(-3cqw)", transition: `opacity .4s ${ease}, transform .4s ${ease}` }}
                      >
                        <span style={{ width: "1.5cqw", height: "1.5cqw", borderRadius: ".4cqw", background: accent, transition: "background .4s", flexShrink: 0 }} />
                        {/* A real run shows text placeholders: the demo bullets are about solar, not the user's topic. */}
                        {custom ? <span style={{ height: "1.5cqw", width: `${[17, 13, 15][i]}cqw`, borderRadius: "1cqw", background: "#d5dcd8" }} /> : text}
                      </li>
                    );
                  })}
                </ul>

                {/* Chart with a self-drawing trend arrow */}
                <div className="relative" style={{ width: "30cqw", height: "17cqw" }}>
                  <svg viewBox="0 0 100 60" className="absolute inset-0 h-full w-full overflow-visible">
                    <rect x="0" y="58.6" width="100" height="1.4" fill="#d5dcd8" />
                    {BARS.map((h, i) => (
                      <rect
                        data-sf-demo="bar"
                        key={i}
                        x={5 + i * 19}
                        y={58.6 - h}
                        width="12"
                        height={h}
                        rx="1.6"
                        fill={accent}
                        fillOpacity={0.22 + i * 0.13}
                        style={{ transformBox: "fill-box", transformOrigin: "bottom", transform: t >= T.bars + i * 120 ? "scaleY(1)" : "scaleY(0)", transition: `transform .5s ${ease}, fill .4s` }}
                      />
                    ))}
                    <path
                      data-sf-demo="trend"
                      d="M 11 38 L 30 30 L 49 25 L 68 15 L 89 3"
                      pathLength={1}
                      fill="none"
                      stroke={INK}
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ strokeDasharray: 1, strokeDashoffset: t >= T.line ? 0 : 1, transition: "stroke-dashoffset .8s ease-out" }}
                    />
                    <polygon
                      data-sf-demo="arrow"
                      points="0,0 -8,-4.6 -8,4.6"
                      fill={INK}
                      transform="translate(91 1.9) rotate(-29.7)"
                      style={{ opacity: t >= T.arrow ? 1 : 0, transition: "opacity .2s" }}
                    />
                  </svg>
                  <span
                    className="absolute font-black text-white"
                    style={{ left: "-1cqw", top: "-1.6cqw", fontSize: "2.3cqw", padding: ".6cqw 1.4cqw", borderRadius: "1.4cqw", background: accent, transition: "background .4s, transform .35s cubic-bezier(.3,1.6,.5,1), opacity .3s", opacity: t >= T.arrow && !custom ? 1 : 0, transform: t >= T.arrow ? "scale(1)" : "scale(.4)" }}
                  >
                    ↗ +{badge}%
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Steps */}
          <div className="absolute flex justify-center" style={{ left: steps ? 0 : "20cqw", right: 0, top: "69cqw", gap: steps ? "1.2cqw" : "1.6cqw" }}>
            {(steps ?? ["Topic", "Design", "Edit", "Present"]).map((label, i, all) => {
              const done = steps ? i < step || (i === all.length - 1 && step >= all.length - 1) : phase > i || (phase === 3 && i === 3);
              const active = steps ? i === step && !done : phase === i;
              return (
                <span
                  key={label}
                  data-sf-demo="step"
                  data-state={done ? "done" : active ? "active" : "todo"}
                  className="inline-flex items-center font-extrabold"
                  style={{
                    gap: ".9cqw",
                    fontSize: steps ? "2.3cqw" : "2.4cqw",
                    padding: steps ? ".9cqw 1.6cqw" : ".9cqw 2cqw",
                    borderRadius: "9cqw",
                    background: active ? "var(--sf-charcoal)" : done ? "rgba(29,122,69,.12)" : "transparent",
                    color: active ? "var(--sf-white)" : done ? "#1d7a45" : "var(--sf-text-2)",
                    border: active || done ? "1px solid transparent" : "1px solid var(--sf-border-strong, rgba(23,30,25,.14))",
                    transition: "background .3s, color .3s",
                  }}
                >
                  {done ? "✓" : i + 1} {label}
                </span>
              );
            })}
          </div>

          {/* Pointer and click ripples */}
          <div
            className="pointer-events-none absolute"
            style={{ left: `${cursor.x}cqw`, top: `${cursor.y}cqw`, opacity: cursor.shown && !reduced ? 1 : 0, transition: `left .6s ${ease}, top .6s ${ease}, opacity .3s`, zIndex: 5 }}
          >
            {CLICKS.map((at) =>
              t >= at && t < at + 500 ? <span key={at} className="sf-demo-ripple" style={{ borderColor: at === T.recolour ? BLUE : RED }} /> : null,
            )}
            <svg viewBox="0 0 24 24" style={{ width: "4.4cqw", height: "4.4cqw", filter: "drop-shadow(0 .4cqw .6cqw rgba(0,0,0,.35))" }}>
              <path d="M4 2.5 19 13l-6.6 1.2L9 20.5 4 2.5Z" fill={INK} stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
          </div>
        </div>
      </div>
      {children}
    </div>
  );
}
