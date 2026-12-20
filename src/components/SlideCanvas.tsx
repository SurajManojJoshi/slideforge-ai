"use client";

import { createContext, useContext } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import type { ChartSpec, LayoutId, SlideContent, ThemeTokens } from "@/lib/types";
import { onPhoto, withAlpha } from "@/lib/themes";
import { layoutDiagram, readDiagram, type DiagramSpec } from "@/lib/visuals/diagram";
import { IMAGE_SLOT_ASPECT, WIDE_FIGURE, cropSchema, cssForCrop } from "@/lib/visuals/image-crop";
import { applyLayoutVariant } from "@/lib/template-spec";
import { pathToSvg, type SceneImage, type SceneText } from "@/lib/design/scene";
import { iconPath, iconStroke } from "@/lib/design/icons";
import { SCENE_SPECS, buildScene, cardsBodySize, conclusionBulletSize, isSceneLayout, processBare, processBelowSize, timelineSizes } from "@/lib/design/visual-layouts";

const u = (px: number) => `${(px / 9.6).toFixed(3)}cqw`;

export type CanvasSlide = {
  layout: LayoutId | string;
  title: string;
  eyebrow?: string | null;
  content: SlideContent;
  notes?: string | null;
};

/** Where an edited piece of text lives in the slide: ["title"], ["bullets", 2], ["cards", 0, "body"], … */
export type EditPath = (string | number)[];
type EditHandler = (path: EditPath, value: string) => void;

/**
 * Click-to-edit on the slide itself. Only the studio's main canvas provides a handler; thumbnails, the gallery,
 * preview and presenter mode render plain text exactly as before.
 */
const EditContext = createContext<EditHandler | null>(null);

function Ed({ path, value }: { path: EditPath; value: string | number | null | undefined }) {
  const onEdit = useContext(EditContext);
  const text = value === null || value === undefined ? "" : String(value);
  if (!onEdit) return <>{text}</>;
  const commit = (element: HTMLElement) => {
    const next = (element.textContent ?? "").replace(/\s+/g, " ").trim();
    if (next !== text.trim()) onEdit(path, next);
  };
  return (
    <span
      // Remount after a committed change so React and the edited DOM never disagree.
      key={text}
      className="sf-editable"
      contentEditable
      suppressContentEditableWarning
      spellCheck
      role="textbox"
      aria-label={`Edit ${String(path[0])}`}
      tabIndex={0}
      onKeyDown={(event: KeyboardEvent<HTMLSpanElement>) => {
        event.stopPropagation(); // studio shortcuts must not fire while typing
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === "Escape") {
          event.currentTarget.textContent = text;
          event.currentTarget.blur();
        }
      }}
      onPaste={(event) => {
        // Plain text only: pasted formatting would never reach the PowerPoint export anyway.
        event.preventDefault();
        document.execCommand("insertText", false, event.clipboardData.getData("text/plain").replace(/\s+/g, " "));
      }}
      onBlur={(event) => commit(event.currentTarget)}
    >
      {text}
    </span>
  );
}

function Frame({
  theme,
  slide,
  page,
  total,
  deckTitle,
  children,
  bare = false,
}: {
  theme: ThemeTokens;
  slide: CanvasSlide;
  page: number;
  total: number;
  deckTitle: string;
  children: ReactNode;
  bare?: boolean;
}) {
  const decoration = theme.chrome.decoration;
  const backdrop = slide.content.background;
  const backdropSrc = backdrop?.url && /^(\/api\/projects\/[0-9a-f-]{36}\/assets\/[0-9a-f-]{36}|data:image\/)/.test(backdrop.url) ? backdrop.url : null;
  const backdropOpacity = Math.min(0.9, Math.max(0.1, backdrop?.opacity ?? 0.3));
  return (
    <div
      className="slide-canvas h-full w-full"
      style={{ background: theme.colors.bg, color: theme.colors.ink, fontFamily: theme.fonts.body }}
    >
      {backdropSrc && (
        <>
          {/* Same-origin asset only; the veil in the theme colour keeps text readable (mirrored in the PPTX export). */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={backdropSrc}
            alt=""
            aria-hidden
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: `${((backdrop?.focal?.x ?? 0.5) * 100).toFixed(1)}% ${((backdrop?.focal?.y ?? 0.5) * 100).toFixed(1)}%` }}
          />
          <div style={{ position: "absolute", inset: 0, background: withAlpha(theme.colors.bg, 1 - backdropOpacity) }} />
        </>
      )}
      {decoration === "grid" && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundImage: `linear-gradient(to right, ${withAlpha(theme.colors.ink, 0.06)} 1px, transparent 1px), linear-gradient(to bottom, ${withAlpha(theme.colors.ink, 0.06)} 1px, transparent 1px)`,
            backgroundSize: `${u(48)} ${u(48)}`,
          }}
        />
      )}
      {theme.signature?.accentUsage === "sidebar" && (
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: u(8), background: theme.colors.accent }} />
      )}
      {decoration === "orb" && (
        <div
          style={{
            position: "absolute",
            right: u(-120),
            top: u(-140),
            width: u(400),
            height: u(400),
            borderRadius: "50%",
            background: `radial-gradient(circle at 40% 35%, ${withAlpha(theme.colors.accent, 0.24)}, transparent 68%)`,
          }}
        />
      )}
      {decoration === "arc" && (
        <div
          style={{
            position: "absolute",
            right: u(-160),
            bottom: u(-200),
            width: u(520),
            height: u(520),
            borderRadius: "50%",
            border: `${u(1.4)} solid ${withAlpha(theme.colors.accent, 0.22)}`,
          }}
        />
      )}
      {decoration === "bars" && (
        <div style={{ position: "absolute", right: u(46), bottom: u(60), display: "flex", alignItems: "flex-end", gap: u(6) }}>
          {[42, 64, 84, 110].map((height, index) => (
            <div
              key={height}
              style={{ width: u(7), height: u(height), background: withAlpha(theme.colors.accent, 0.32 - index * 0.05), borderRadius: u(2) }}
            />
          ))}
        </div>
      )}
      {decoration === "dots" && (
        <div
          style={{
            position: "absolute",
            right: u(28),
            top: u(26),
            width: u(150),
            height: u(110),
            backgroundImage: `radial-gradient(${withAlpha(theme.colors.accent, 0.42)} ${u(1.6)}, transparent ${u(1.8)})`,
            backgroundSize: `${u(14)} ${u(14)}`,
          }}
        />
      )}
      {decoration === "diagonal" && (
        <div style={{ position: "absolute", right: 0, bottom: 0, width: u(300), height: u(300), background: withAlpha(theme.colors.accent, 0.1), clipPath: "polygon(100% 18%, 100% 100%, 18% 100%)" }} />
      )}
      {decoration === "corner" && (
        <>
          <div style={{ position: "absolute", left: u(8), top: u(8), width: u(46), height: u(46), borderLeft: `${u(3)} solid ${theme.colors.accent}`, borderTop: `${u(3)} solid ${theme.colors.accent}` }} />
          <div style={{ position: "absolute", right: u(8), bottom: u(8), width: u(46), height: u(46), borderRight: `${u(3)} solid ${theme.colors.accent}`, borderBottom: `${u(3)} solid ${theme.colors.accent}` }} />
        </>
      )}
      {decoration === "rings" && (
        <div style={{ position: "absolute", right: u(-90), top: u(-90), width: u(260), height: u(260) }}>
          {[260, 196, 132].map((size) => (
            <div key={size} style={{ position: "absolute", right: u((260 - size) / 2), top: u((260 - size) / 2), width: u(size), height: u(size), borderRadius: "50%", border: `${u(1.4)} solid ${withAlpha(theme.colors.accent, 0.3)}` }} />
          ))}
        </div>
      )}
      {decoration === "frame" && <div style={{ position: "absolute", inset: u(14), border: `${u(1.2)} solid ${withAlpha(theme.colors.accent, 0.45)}`, borderRadius: u(Math.min(theme.spacing.radius, 10)) }} />}
      {!bare && (
        <div style={{ position: "absolute", inset: 0, padding: `${u(44)} ${u(theme.spacing.margin)} ${u(34)}` }}>
          <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
            <Header theme={theme} slide={slide} />
            <div style={{ flex: 1, minHeight: 0, marginTop: u(18) }}>{children}</div>
            <Footer theme={theme} page={page} total={total} deckTitle={deckTitle} />
          </div>
        </div>
      )}
      {bare && children}
    </div>
  );
}

function Header({ theme, slide }: { theme: ThemeTokens; slide: CanvasSlide }) {
  const eyebrow = slide.eyebrow ?? slide.content.eyebrow;
  return (
    <div style={{ flexShrink: 0 }}>
      {eyebrow &&
        (theme.signature?.accentUsage === "block" ? (
          <div
            style={{
              display: "inline-block",
              fontFamily: theme.fonts.body,
              fontSize: u(9),
              fontWeight: 700,
              letterSpacing: u(1.3),
              textTransform: "uppercase",
              color: theme.colors.onPrimary,
              background: theme.colors.accent,
              padding: `${u(3)} ${u(8)}`,
              borderRadius: u(2),
              marginBottom: u(7),
            }}
          >
            <Ed path={["eyebrow"]} value={eyebrow} />
          </div>
        ) : (
          <div
            style={{
              fontFamily: theme.fonts.body,
              fontSize: u(9.5),
              fontWeight: 700,
              letterSpacing: u(1.4),
              textTransform: theme.chrome.uppercaseEyebrow ? "uppercase" : "none",
              color: theme.colors.accent,
              marginBottom: u(6),
            }}
          >
            <Ed path={["eyebrow"]} value={eyebrow} />
          </div>
        ))}
      <div
        style={{
          fontFamily: theme.fonts.heading,
          fontSize: u(theme.type.title),
          lineHeight: 1.06,
          fontWeight: 700,
          letterSpacing: theme.fonts.heading.includes("Georgia") || theme.fonts.heading.includes("Iowan") ? "-0.01em" : "-0.02em",
          maxWidth: u(780),
        }}
      >
        <Ed path={["title"]} value={slide.title || slide.content.title} />
      </div>
      {theme.chrome.eyebrowRule && (
        <div style={{ width: u(46), height: u(3), background: theme.colors.accent, marginTop: u(12), borderRadius: u(2) }} />
      )}
    </div>
  );
}

function Footer({ theme, page, total, deckTitle }: { theme: ThemeTokens; page: number; total: number; deckTitle: string }) {
  if (!theme.chrome.footer) return <div style={{ height: u(6) }} />;
  return (
    <div style={{ flexShrink: 0, paddingTop: u(14) }}>
      <div style={{ height: 1, background: withAlpha(theme.colors.ink, 0.14), marginBottom: u(9) }} />
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: u(9), color: theme.colors.muted, letterSpacing: u(0.2) }}>
        <span>{deckTitle.length > 62 ? `${deckTitle.slice(0, 62)}…` : deckTitle}</span>
        {theme.chrome.pageNumbers && (
          <span style={{ fontFamily: theme.fonts.mono }}>
            {String(page).padStart(2, "0")} / {String(total).padStart(2, "0")}
          </span>
        )}
      </div>
    </div>
  );
}

function Bullets({ items, theme, size, path }: { items: string[]; theme: ThemeTokens; size?: number; path?: EditPath }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: u(11) }}>
      {items.map((item, index) => (
        <div key={`${item}-${index}`} style={{ display: "flex", gap: u(11), alignItems: "flex-start" }}>
          <span style={{ marginTop: u(7), width: u(7), height: u(7), borderRadius: u(1), background: theme.colors.accent, flexShrink: 0 }} />
          <span style={{ fontSize: u(size ?? theme.type.body), lineHeight: 1.42, color: theme.colors.ink }}>{path ? <Ed path={[...path, index]} value={item} /> : item}</span>
        </div>
      ))}
    </div>
  );
}

function Panel({ theme, children, style }: { theme: ThemeTokens; children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        background: theme.colors.surface,
        border: `1px solid ${theme.colors.line}`,
        borderRadius: u(theme.spacing.radius),
        padding: u(18),
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function ChartView({ chart, theme }: { chart: ChartSpec; theme: ThemeTokens }) {
  const data = chart.data.slice(0, 10);
  const max = Math.max(1, ...data.map((point) => Math.abs(point.value)));
  const isPie = chart.type === "pie" || chart.type === "donut";
  if (isPie) {
    const total = data.reduce((sum, point) => sum + Math.abs(point.value), 0) || 1;
    const arcs = data.map((point, index) => {
      const dash = (Math.abs(point.value) / total) * 314.159;
      const offset = data
        .slice(0, index)
        .reduce((sum, previous) => sum + (Math.abs(previous.value) / total) * 314.159, 0);
      return { point, index, dash, offset };
    });
    return (
      <div style={{ display: "flex", gap: u(26), alignItems: "center", height: "100%" }}>
        <svg viewBox="0 0 100 100" style={{ width: u(220), height: u(220), flexShrink: 0 }}>
          {arcs.map(({ point, index, dash, offset }) => (
            <circle
              key={point.label}
              cx="50"
              cy="50"
              r="40"
              fill="none"
              stroke={theme.colors.palette[index % theme.colors.palette.length]}
              strokeWidth={chart.type === "donut" ? 20 : 40}
              strokeDasharray={`${dash} ${314.159 - dash}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 50 50)"
            />
          ))}
          {chart.type === "donut" && (
            <text x="50" y="54" textAnchor="middle" fontSize="12" fill={theme.colors.ink} fontWeight="700">
              {data.length}
            </text>
          )}
        </svg>
        <div style={{ display: "flex", flexDirection: "column", gap: u(8), minWidth: 0 }}>
          {data.map((point, index) => (
            <div key={point.label} style={{ display: "flex", alignItems: "center", gap: u(8), fontSize: u(10.5) }}>
              <span style={{ width: u(8), height: u(8), borderRadius: u(2), background: theme.colors.palette[index % theme.colors.palette.length] }} />
              <span style={{ color: theme.colors.muted, flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{point.label}</span>
              <span style={{ fontWeight: 700 }}>{point.value}{chart.unit ?? ""}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (chart.type === "line" || chart.type === "area") {
    const width = 560;
    const height = 210;
    const step = data.length > 1 ? width / (data.length - 1) : width;
    const points = data.map((point, index) => `${index * step},${height - (Math.abs(point.value) / max) * (height - 24)}`);
    const line = `M ${points.join(" L ")}`;
    const area = `${line} L ${width},${height} L 0,${height} Z`;
    return (
      <div style={{ height: "100%", display: "flex", flexDirection: "column", justifyContent: "center" }}>
        <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: u(210) }} preserveAspectRatio="none">
          {[0.25, 0.5, 0.75].map((fraction) => (
            <line key={fraction} x1="0" x2={width} y1={height * fraction} y2={height * fraction} stroke={withAlpha(theme.colors.ink, 0.1)} strokeWidth="1" />
          ))}
          {chart.type === "area" && <path d={area} fill={withAlpha(theme.colors.accent, 0.22)} />}
          <path d={line} fill="none" stroke={theme.colors.accent} strokeWidth="2.6" strokeLinejoin="round" />
          {data.map((point, index) => (
            <circle key={point.label} cx={index * step} cy={height - (Math.abs(point.value) / max) * (height - 24)} r="3.2" fill={theme.colors.primary} />
          ))}
        </svg>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: u(8.5), color: theme.colors.muted, marginTop: u(4) }}>
          {data.map((point) => (
            <span key={point.label} style={{ maxWidth: u(64), textAlign: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{point.label}</span>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: u(10), height: u(220) }}>
        {data.map((point, index) => (
          <div key={point.label} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: u(6), height: "100%", justifyContent: "flex-end" }}>
            <span style={{ fontSize: u(9), fontWeight: 700, color: theme.colors.ink }}>{point.value}</span>
            <div
              style={{
                width: "100%",
                height: `${Math.max(3, (Math.abs(point.value) / max) * 82)}%`,
                background: `linear-gradient(180deg, ${theme.colors.palette[index % theme.colors.palette.length]}, ${withAlpha(theme.colors.palette[index % theme.colors.palette.length], 0.62)})`,
                borderRadius: `${u(2)} ${u(2)} 0 0`,
              }}
            />
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: u(10), marginTop: u(7) }}>
        {data.map((point) => (
          <span key={point.label} style={{ flex: 1, fontSize: u(8.5), color: theme.colors.muted, textAlign: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {point.label}
          </span>
        ))}
      </div>
    </div>
  );
}


function DiagramView({ diagram, theme }: { diagram: DiagramSpec; theme: ThemeTokens }) {
  const layout = layoutDiagram({ spec: diagram, width: 800, height: 300 });
  const fillFor = (tone: string) =>
    tone === "primary" ? theme.colors.primary : tone === "accent" ? theme.colors.accent : tone === "muted" ? theme.colors.surfaceAlt : theme.colors.surface;
  const inkFor = (tone: string) => (tone === "primary" || tone === "accent" ? theme.colors.onPrimary : theme.colors.ink);
  return (
    <svg viewBox={`0 0 ${layout.width} ${layout.height}`} style={{ width: "100%", height: "100%" }} role="img" aria-label={diagram.title}>
      <defs>
        <marker id="sf-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
          <path d="M0,0 L8,4 L0,8 z" fill={theme.colors.muted} />
        </marker>
      </defs>
      {layout.links.map((link) => (
        <g key={link.id}>
          {link.path.length > 2 ? (
            <polyline
              points={link.path.map((point) => `${point.x},${point.y}`).join(" ")}
              fill="none"
              stroke={theme.colors.muted}
              strokeWidth={1.6}
              strokeDasharray={link.style === "dashed" ? "5 4" : undefined}
              markerEnd="url(#sf-arrow)"
            />
          ) : (
            <line
              x1={link.from.x}
              y1={link.from.y}
              x2={link.to.x}
              y2={link.to.y}
              stroke={theme.colors.muted}
              strokeWidth={1.6}
              strokeDasharray={link.style === "dashed" ? "5 4" : undefined}
              markerEnd="url(#sf-arrow)"
            />
          )}
          {link.label && (
            <text x={link.mid.x} y={link.mid.y - 5} fontSize={9} textAnchor="middle" fill={theme.colors.muted} fontFamily={theme.fonts.body}>
              {link.label}
            </text>
          )}
        </g>
      ))}
      {layout.boxes.map((box) => (
        <g key={box.id}>
          {box.shape === "ellipse" ? (
            <ellipse cx={box.x + box.w / 2} cy={box.y + box.h / 2} rx={box.w / 2} ry={box.h / 2} fill={fillFor(box.tone)} stroke={theme.colors.line} />
          ) : box.shape === "diamond" ? (
            <polygon
              points={`${box.x + box.w / 2},${box.y} ${box.x + box.w},${box.y + box.h / 2} ${box.x + box.w / 2},${box.y + box.h} ${box.x},${box.y + box.h / 2}`}
              fill={fillFor(box.tone)}
              stroke={theme.colors.line}
            />
          ) : (
            <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={box.shape === "roundRect" ? Math.min(12, theme.spacing.radius) : 0} fill={fillFor(box.tone)} stroke={theme.colors.line} />
          )}
          {box.lines.map((line, lineIndex) => (
            <text
              key={line}
              x={box.x + box.w / 2}
              y={box.y + box.h / 2 + (lineIndex - (box.lines.length - 1) / 2) * box.fontSize * 1.25 + box.fontSize * 0.35}
              fontSize={box.fontSize}
              textAnchor="middle"
              fill={inkFor(box.tone)}
              fontWeight={box.tone === "primary" || box.tone === "accent" ? 700 : 500}
              fontFamily={theme.fonts.body}
            >
              {line}
            </text>
          ))}
        </g>
      ))}
    </svg>
  );
}

/**
 * Slide image with optional non-destructive crop / focal point.
 * Without `crop` or `focal` this renders exactly what it always did (a plain cover/contain <img>).
 * With a crop it draws an aspect-locked box matching the EXPORT slot, so the canvas shows the same region PowerPoint gets.
 */
function SlotImage({ image, layout, alt, absolute = false }: { image: NonNullable<SlideContent["image"]>; layout: string; alt: string; absolute?: boolean }) {
  const src = image.dataUrl ?? image.url;
  const crop = image.crop && image.fit !== "contain" ? cropSchema.safeParse(image.crop) : null;
  const aspect = IMAGE_SLOT_ASPECT[layout];
  if (crop?.success && aspect) {
    return (
      <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ position: "relative", width: "100%", aspectRatio: String(aspect), overflow: "hidden" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={alt} style={cssForCrop(crop.data)} />
        </div>
      </div>
    );
  }
  const focal = image.focal && image.fit !== "contain" ? `${(image.focal.x * 100).toFixed(2)}% ${(image.focal.y * 100).toFixed(2)}%` : undefined;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      style={{ ...(absolute ? { position: "absolute" as const, inset: 0 } : {}), width: "100%", height: "100%", objectFit: image.fit === "contain" ? "contain" : "cover", ...(focal ? { objectPosition: focal } : {}) }}
    />
  );
}

function Content({ theme, slide }: { theme: ThemeTokens; slide: CanvasSlide }) {
  const c = slide.content;
  const titleFont = { fontFamily: theme.fonts.heading, fontWeight: 700 as const, letterSpacing: "-0.015em" };

  switch (slide.layout) {
    case "agenda":
      return (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(4, Math.max(1, c.columns?.length ?? 1))}, minmax(0, 1fr))`, gap: u(18), height: "100%" }}>
          {(c.columns ?? []).map((column, index) => (
            <div key={column.title} style={{ borderTop: `1px solid ${theme.colors.line}`, paddingTop: u(12) }}>
              <div style={{ ...titleFont, fontSize: u(21), color: theme.colors.accent }}>{String(index + 1).padStart(2, "0")}</div>
              <div style={{ ...titleFont, fontSize: u(15), marginTop: u(8), marginBottom: u(10) }}><Ed path={["columns", index, "title"]} value={column.title} /></div>
              <div style={{ display: "flex", flexDirection: "column", gap: u(7) }}>
                {(column.points ?? []).map((point, pointIndex) => (
                  <div key={`${point}-${pointIndex}`} style={{ fontSize: u(theme.type.body), color: theme.colors.muted, lineHeight: 1.35 }}><Ed path={["columns", index, "points", pointIndex]} value={point} /></div>
                ))}
              </div>
            </div>
          ))}
          {!c.columns?.length && <Bullets items={c.bullets ?? []} theme={theme} path={["bullets"]} />}
        </div>
      );
    case "section":
      return (
        <div style={{ display: "flex", height: "100%", alignItems: "center", justifyContent: "space-between", gap: u(40) }}>
          <div>
            <div style={{ ...titleFont, fontSize: u(34), lineHeight: 1.05 }}><Ed path={["title"]} value={slide.title} /></div>
            <div style={{ fontSize: u(14), color: theme.colors.muted, marginTop: u(16), maxWidth: u(430) }}><Ed path={[c.subtitle !== undefined ? "subtitle" : "body"]} value={c.subtitle ?? c.body} /></div>
          </div>
          <div style={{ fontSize: u(120), lineHeight: 1, color: withAlpha(theme.colors.accent, 0.35), ...titleFont }}>{String(c.footnote ?? "").slice(0, 2)}</div>
        </div>
      );
    case "bullets":
      if (c.image?.dataUrl && c.image.naturalWidth && c.image.naturalHeight && c.image.naturalWidth / c.image.naturalHeight >= WIDE_FIGURE) {
        // A wide figure (a method diagram, a results table) across the slide, its points below it (as in the export).
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: u(14), height: "100%" }}>
            <div style={{ position: "relative", height: u(Math.min(200, 848 / (c.image.naturalWidth / c.image.naturalHeight))), flexShrink: 0 }}>
              <SlotImage image={{ ...c.image, fit: "contain" }} layout="bullets" alt={c.image.alt ?? "Figure"} />
            </div>
            <Bullets items={c.bullets ?? []} theme={theme} size={theme.type.body} path={["bullets"]} />
          </div>
        );
      }
      if (c.image?.dataUrl || c.image?.url) {
        return (
          <div style={{ display: "grid", gridTemplateColumns: c.image.fit === "contain" ? "1fr 0.9fr" : "1fr 0.52fr", gap: u(22), height: "100%" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: u(12), minWidth: 0 }}>
              {c.body && <div style={{ fontSize: u(11), lineHeight: 1.42, color: theme.colors.muted }}><Ed path={["body"]} value={c.body} /></div>}
              <Bullets items={c.bullets ?? []} theme={theme} size={theme.type.body} path={["bullets"]} />
            </div>
            <div style={{ position: "relative", borderRadius: u(theme.spacing.radius), overflow: "hidden", background: theme.colors.surfaceAlt, border: `1px solid ${theme.colors.line}` }}>
              <SlotImage image={c.image} layout="bullets" alt={c.image.alt ?? "Slide visual"} />
              {c.image.credit && (
                <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: u(5), background: withAlpha(theme.colors.ink, 0.55), color: "#fff", fontSize: u(7.5) }}>
                  © {c.image.credit} {c.image.licence ? `· ${c.image.licence}` : ""}
                </div>
              )}
            </div>
          </div>
        );
      }
      return (
        <div style={{ display: "grid", gridTemplateColumns: c.body ? "0.9fr 1.1fr" : "1fr", gap: u(28), height: "100%" }}>
          {c.body && (
            <Panel theme={theme} style={{ background: theme.colors.surfaceAlt, border: "none", display: "flex", alignItems: "center" }}>
              <div style={{ fontSize: u(17), lineHeight: 1.36, fontFamily: theme.fonts.heading, color: theme.colors.ink }}><Ed path={["body"]} value={c.body} /></div>
            </Panel>
          )}
          <div style={{ alignSelf: c.body ? "center" : "flex-start" }}>
            <Bullets items={c.bullets ?? []} theme={theme} size={c.body ? theme.type.body : theme.type.h2} path={["bullets"]} />
          </div>
        </div>
      );
    case "two-column":
    case "problem-solution":
      return (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, Math.min(3, c.columns?.length ?? 2))}, minmax(0, 1fr))`, gap: u(20), height: "100%" }}>
          {(c.columns ?? []).map((column, index) => (
            <Panel key={column.title} theme={theme} style={{ background: index === 0 ? theme.colors.surfaceAlt : theme.colors.surface, borderTop: `${u(3)} solid ${index === 0 ? theme.colors.muted : theme.colors.accent}`, borderRadius: u(theme.spacing.radius) }}>
              <div style={{ ...titleFont, fontSize: u(16.5), marginBottom: u(8) }}><Ed path={["columns", index, "title"]} value={column.title} /></div>
              {column.body && <div style={{ fontSize: u(10.5), color: theme.colors.muted, lineHeight: 1.4, marginBottom: u(10) }}><Ed path={["columns", index, "body"]} value={column.body} /></div>}
              <Bullets items={column.points ?? []} theme={theme} size={11.5} path={["columns", index, "points"]} />
            </Panel>
          ))}
        </div>
      );
    case "cards":
    case "product-showcase":
      return (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(4, Math.max(1, c.cards?.length ?? 1))}, minmax(0, 1fr))`, gap: u(16), height: "100%" }}>
          {(c.cards ?? []).map((card, index) => (
            <Panel key={card.title} theme={theme} style={{ display: "flex", flexDirection: "column", gap: u(9) }}>
              <div style={{ width: u(32), height: u(32), borderRadius: u(theme.spacing.radius), background: index === 0 ? theme.colors.accent : theme.colors.surfaceAlt, color: index === 0 ? theme.colors.onPrimary : theme.colors.muted, display: "grid", placeItems: "center", fontSize: u(12), fontWeight: 700 }}>
                {card.icon ?? index + 1}
              </div>
              <div style={{ ...titleFont, fontSize: u(15.5), lineHeight: 1.15 }}><Ed path={["cards", index, "title"]} value={card.title} /></div>
              <div style={{ fontSize: u(cardsBodySize(theme, c)), lineHeight: 1.45, color: theme.colors.muted, flex: 1 }}><Ed path={["cards", index, "body"]} value={card.body} /></div>
              {card.metric && <div style={{ fontSize: u(9.5), fontWeight: 700, color: theme.colors.accent, letterSpacing: u(0.2) }}><Ed path={["cards", index, "metric"]} value={card.metric} /></div>}
            </Panel>
          ))}
        </div>
      );
    case "timeline": {
      const items = (c.timeline ?? []).slice(0, 5);
      const sizes = timelineSizes(theme, c);
      // Same geometry as the PowerPoint: one line with a dot per entry, then a column per entry filling the body.
      return (
        <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
          {c.subtitle && <div style={{ fontSize: u(11), color: theme.colors.muted, marginBottom: u(10) }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
          <div style={{ position: "relative", height: u(22), flexShrink: 0 }}>
            <div style={{ position: "absolute", left: 0, right: 0, top: u(7), height: 1, background: theme.colors.line }} />
          </div>
          <div style={{ flex: 1, display: "grid", gridTemplateColumns: `repeat(${Math.max(1, items.length)}, minmax(0, 1fr))`, gap: u(16) }}>
            {items.map((item, index) => (
              <Panel key={`${item.period}-${index}`} theme={theme} style={{ position: "relative", display: "flex", flexDirection: "column", gap: u(6) }}>
                <div style={{ position: "absolute", top: u(-22), left: u(18), width: u(14), height: u(14), borderRadius: "50%", background: index === 0 ? theme.colors.accent : theme.colors.primary }} />
                <div style={{ fontSize: u(theme.type.caption + 2), fontWeight: 700, letterSpacing: u(0.6), textTransform: "uppercase", color: theme.colors.accent }}><Ed path={["timeline", index, "period"]} value={item.period} /></div>
                <div style={{ ...titleFont, fontSize: u(sizes.title), lineHeight: 1.15 }}><Ed path={["timeline", index, "title"]} value={item.title} /></div>
                <div style={{ fontSize: u(sizes.detail), color: theme.colors.muted, lineHeight: 1.4 }}><Ed path={["timeline", index, "detail"]} value={item.detail} /></div>
              </Panel>
            ))}
          </div>
        </div>
      );
    }
    case "process":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: u(16), height: "100%" }}>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, (c.steps ?? []).length)}, minmax(0, 1fr))`, gap: u(8) }}>
            {(c.steps ?? []).map((step, index) => (
              <div key={step.title} style={{ position: "relative", padding: `${u(10)} ${u(12)}`, background: index === 0 ? theme.colors.primary : theme.colors.surfaceAlt, color: index === 0 ? theme.colors.onPrimary : theme.colors.ink, borderRadius: u(theme.spacing.radius), clipPath: index === 0 ? undefined : `polygon(0 0, calc(100% - ${u(10)}) 0, 100% 50%, calc(100% - ${u(10)}) 100%, 0 100%, ${u(10)} 50%)` }}>
                <div style={{ fontSize: u(10.5), fontWeight: 700, textAlign: "center" }}>{processBare(c) ? String(index + 1).padStart(2, "0") : <Ed path={["steps", index, "title"]} value={step.title} />}</div>
              </div>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, (c.steps ?? []).length)}, minmax(0, 1fr))`, gap: u(12), flex: 1 }}>
            {(c.steps ?? []).map((step, index) => (
              <div key={`${step.title}-detail`} style={{ borderLeft: `1px solid ${theme.colors.line}`, paddingLeft: u(10) }}>
                {!processBare(c) && <div style={{ fontSize: u(9), color: theme.colors.accent, fontWeight: 700, marginBottom: u(4) }}>{String(index + 1).padStart(2, "0")}</div>}
                <div style={{ fontSize: u(processBelowSize(theme, c)), color: processBare(c) ? theme.colors.ink : theme.colors.muted, lineHeight: 1.42 }}>
                  {processBare(c) ? <Ed path={["steps", index, "title"]} value={step.title} /> : <Ed path={["steps", index, "detail"]} value={step.detail} />}
                </div>
              </div>
            ))}
          </div>
          {c.footnote && <div style={{ fontSize: u(9), color: theme.colors.muted, fontStyle: "italic" }}><Ed path={["footnote"]} value={c.footnote} /></div>}
        </div>
      );
    case "architecture":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: u(8), height: "100%" }}>
          {(c.tiers ?? []).map((tier, tierIndex) => (
            <div key={tier.label} style={{ display: "grid", gridTemplateColumns: "0.24fr 1fr", gap: u(9), flex: 1 }}>
              <div style={{ background: theme.colors.surfaceAlt, borderRadius: u(theme.spacing.radius), display: "flex", alignItems: "center", padding: `0 ${u(12)}`, fontSize: u(10), fontWeight: 700, color: theme.colors.muted, letterSpacing: u(0.4) }}>
                {tier.label}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, tier.nodes.length)}, minmax(0, 1fr))`, gap: u(8) }}>
                {tier.nodes.map((node) => (
                  <div key={node} style={{ background: tierIndex === 0 ? theme.colors.primary : theme.colors.surface, color: tierIndex === 0 ? theme.colors.onPrimary : theme.colors.ink, border: `1px solid ${theme.colors.line}`, borderRadius: u(theme.spacing.radius), display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: u(8), fontSize: u(10.5), fontWeight: 600 }}>
                    {node}
                  </div>
                ))}
              </div>
            </div>
          ))}
          {c.footnote && <div style={{ fontSize: u(9), color: theme.colors.muted, fontStyle: "italic", marginTop: u(2) }}>{c.footnote}</div>}
        </div>
      );
    case "diagram": {
      const diagram = readDiagram(c.diagram);
      return diagram ? (
        <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
          <div style={{ flex: 1, minHeight: 0 }}>
            {diagram.render === "image" ? (
              diagram.imageUrl ? (
                // Sanitised SVG served from our own origin, shown via <img> (inert: no scripts run in image context).
                // eslint-disable-next-line @next/next/no-img-element
                <img src={diagram.imageUrl} alt={diagram.title} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
              ) : (
                <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: theme.colors.muted, fontSize: u(11) }}>Diagram picture unavailable</div>
              )
            ) : (
              <DiagramView diagram={diagram} theme={theme} />
            )}
          </div>
          {(diagram.caption ?? c.footnote) && (
            <div style={{ fontSize: u(9), color: theme.colors.muted, fontStyle: "italic", marginTop: u(4) }}>{diagram.caption ?? c.footnote}</div>
          )}
        </div>
      ) : (
        <Bullets items={c.bullets ?? [c.body ?? ""]} theme={theme} />
      );
    }
    case "org-chart":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: u(14), height: "100%", justifyContent: "center" }}>
          {(c.hierarchy ?? []).map((level, levelIndex) => (
            <div key={level.level} style={{ display: "grid", gridTemplateColumns: "0.16fr 1fr", gap: u(12), alignItems: "center" }}>
              <div style={{ fontSize: u(8.5), letterSpacing: u(1), textTransform: "uppercase", color: theme.colors.muted, fontWeight: 700 }}>{level.level}</div>
              <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, level.nodes.length)}, minmax(0, 1fr))`, gap: u(10), position: "relative" }}>
                {level.nodes.map((node) => (
                  <div key={node} style={{ background: levelIndex === 0 ? theme.colors.primary : theme.colors.surface, color: levelIndex === 0 ? theme.colors.onPrimary : theme.colors.ink, border: `1px solid ${theme.colors.line}`, borderRadius: u(theme.spacing.radius), padding: u(10), fontSize: u(10.5), textAlign: "center", fontWeight: 600 }}>
                    {node}
                  </div>
                ))}
              </div>
            </div>
          ))}
          {c.footnote && <div style={{ fontSize: u(9), color: theme.colors.muted, fontStyle: "italic" }}>{c.footnote}</div>}
        </div>
      );
    case "chart":
      return (
        <div style={{ display: "grid", gridTemplateColumns: "1.45fr 1fr", gap: u(22), height: "100%" }}>
          <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
            {c.subtitle && <div style={{ fontSize: u(10.5), color: theme.colors.muted, marginBottom: u(6), lineHeight: 1.4 }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
            <div style={{ flex: 1, minHeight: 0 }}>{c.chart ? <ChartView chart={c.chart} theme={theme} /> : null}</div>
            {c.chart?.caption && <div style={{ fontSize: u(9), color: theme.colors.muted, fontStyle: "italic", marginTop: u(4) }}>{c.chart.caption}</div>}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: u(8), justifyContent: "center" }}>
            <div style={{ fontSize: u(8.5), letterSpacing: u(1), fontWeight: 700, color: c.chart?.origin === "source" ? theme.colors.positive : theme.colors.accent }}>
              {c.chart?.origin === "source" ? "SOURCE DATA" : "ILLUSTRATIVE"}
            </div>
            {(c.chart?.data ?? []).slice(0, 3).map((point) => (
              <div key={point.label} style={{ background: theme.colors.surfaceAlt, borderRadius: u(theme.spacing.radius), padding: u(10) }}>
                <div style={{ fontSize: u(9), color: theme.colors.muted }}>{point.label}</div>
                <div style={{ ...titleFont, fontSize: u(20), marginTop: u(3) }}>{point.value}{c.chart?.unit ?? ""}</div>
              </div>
            ))}
          </div>
        </div>
      );
    case "table":
      return (
        <div style={{ height: "100%", display: "flex", flexDirection: "column", gap: u(8) }}>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, c.table?.headers.length ?? 1)}, minmax(0, 1fr))`, background: theme.colors.primary, color: theme.colors.onPrimary, borderRadius: `${u(theme.spacing.radius)} ${u(theme.spacing.radius)} 0 0` }}>
            {(c.table?.headers ?? []).map((header, headerIndex) => (
              <div key={`${header}-${headerIndex}`} style={{ padding: `${u(9)} ${u(12)}`, fontSize: u(9.5), fontWeight: 700, letterSpacing: u(0.4) }}><Ed path={["table", "headers", headerIndex]} value={header} /></div>
            ))}
          </div>
          {(c.table?.rows ?? []).map((row, rowIndex) => (
            <div key={row.join("-")} style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, c.table?.headers.length ?? 1)}, minmax(0, 1fr))`, background: theme.signature?.tableStyle === "lines" ? theme.colors.bg : theme.signature?.tableStyle === "block" ? (rowIndex % 2 === 0 ? theme.colors.surfaceAlt : theme.colors.bg) : rowIndex % 2 === 0 ? theme.colors.surface : theme.colors.surfaceAlt, borderBottom: `1px solid ${theme.colors.line}`, borderLeft: theme.signature?.tableStyle === "block" ? `${u(3)} solid ${theme.colors.accent}` : undefined }}>
              {row.map((cell, cellIndex) => (
                <div key={`${cell}-${cellIndex}`} style={{ padding: `${u(8)} ${u(12)}`, fontSize: u(10.5), fontWeight: cellIndex === 0 ? 600 : 400, color: cellIndex === 0 ? theme.colors.ink : theme.colors.muted }}><Ed path={["table", "rows", rowIndex, cellIndex]} value={cell} /></div>
              ))}
            </div>
          ))}
          {c.table?.caption && <div style={{ fontSize: u(9), color: theme.colors.muted, fontStyle: "italic" }}>{c.table.caption}</div>}
          {c.footnote && <div style={{ fontSize: u(9), color: theme.colors.muted }}>{c.footnote}</div>}
        </div>
      );
    case "kpi":
      return (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${(c.metrics?.length ?? 0) === 3 ? 3 : (c.metrics?.length ?? 0) > 2 ? 2 : 1}, minmax(0, 1fr))`, gap: u(14), height: "100%" }}>
          {(c.metrics ?? []).map((metric, metricIndex) => (
            <Panel key={`${metric.label}-${metricIndex}`} theme={theme} style={{ display: "flex", flexDirection: "column", justifyContent: "center", borderLeft: `${u(4)} solid ${theme.colors.accent}`, borderRadius: `0 ${u(theme.spacing.radius)} ${u(theme.spacing.radius)} 0` }}>
              <div style={{ fontSize: u(8.5), letterSpacing: u(0.9), textTransform: "uppercase", color: theme.colors.muted, fontWeight: 700 }}><Ed path={["metrics", metricIndex, "label"]} value={metric.label} /></div>
              <div style={{ ...titleFont, fontSize: u(24), marginTop: u(4) }}><Ed path={["metrics", metricIndex, "value"]} value={metric.value} /></div>
              <div style={{ fontSize: u(9.5), color: theme.colors.muted, marginTop: u(3) }}>{[metric.delta, metric.note].filter(Boolean).join(" · ")}</div>
            </Panel>
          ))}
        </div>
      );
    case "case-study":
      return (
        <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: u(18), height: "100%" }}>
          <Panel theme={theme}>
            {c.subtitle && <div style={{ fontSize: u(10.5), fontStyle: "italic", color: theme.colors.muted, marginBottom: u(12), lineHeight: 1.4 }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
            <Bullets items={c.bullets ?? []} theme={theme} size={11.5} path={["bullets"]} />
          </Panel>
          <div style={{ display: "flex", flexDirection: "column", gap: u(12) }}>
            {(c.metrics ?? []).slice(0, 2).map((metric, index) => (
              <Panel key={metric.label} theme={theme} style={{ background: index === 0 ? theme.colors.primary : theme.colors.surfaceAlt, color: index === 0 ? theme.colors.onPrimary : theme.colors.ink, flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", border: "none" }}>
                <div style={{ ...titleFont, fontSize: u(21) }}>{metric.value}</div>
                <div style={{ fontSize: u(10), opacity: 0.82, marginTop: u(5) }}>{metric.label}</div>
              </Panel>
            ))}
          </div>
        </div>
      );
    case "quote":
      return (
        <div style={{ height: "100%", display: "flex", flexDirection: "column", justifyContent: "center" }}>
          <div style={{ fontSize: u(64), lineHeight: 0.7, color: theme.colors.accent, ...titleFont }}>“</div>
          <div style={{ ...titleFont, fontSize: u(24), lineHeight: 1.25, marginTop: u(10), maxWidth: u(760) }}><Ed path={c.quote ? ["quote", "text"] : ["body"]} value={c.quote?.text ?? c.body} /></div>
          {c.quote?.attribution && <div style={{ fontSize: u(11), color: theme.colors.muted, marginTop: u(16) }}>— <Ed path={["quote", "attribution"]} value={c.quote.attribution} /></div>}
          {c.footnote && <div style={{ fontSize: u(9), color: theme.colors.muted, marginTop: u(10), fontStyle: "italic" }}><Ed path={["footnote"]} value={c.footnote} /></div>}
        </div>
      );
    case "image-focus":
      return (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 0, height: "100%", margin: `${u(-44)} ${u(-theme.spacing.margin)} ${u(-34)}` }}>
          <div style={{ background: theme.colors.primary, padding: c.image?.dataUrl ? 0 : u(42), display: "flex", flexDirection: "column", justifyContent: "flex-end", position: "relative", overflow: "hidden" }}>
            {c.image?.dataUrl || c.image?.url ? (
              <SlotImage image={c.image} layout="image-focus" alt={c.image.alt ?? c.image.caption ?? "Slide image"} absolute />
            ) : (
              <>
                <div style={{ position: "absolute", inset: u(34), border: `1px solid ${withAlpha(theme.colors.onPrimary, 0.3)}`, borderRadius: u(theme.spacing.radius) }} />
                <div style={{ position: "absolute", right: u(-40), top: u(-40), width: u(220), height: u(220), borderRadius: "50%", background: withAlpha(theme.colors.accent, 0.5) }} />
                <div style={{ ...titleFont, color: theme.colors.onPrimary, fontSize: u(20), position: "relative" }}>{c.image?.prompt ?? "Visual placeholder"}</div>
              </>
            )}
            {(c.image?.caption || c.image?.credit) && (
              <div style={{ position: "relative", padding: u(14), background: withAlpha(theme.colors.ink, 0.55), fontSize: u(9), color: "#fff" }}>
                {c.image.caption}
                {c.image.credit && <span style={{ opacity: 0.8 }}> · © {c.image.credit} {c.image.licence ? `(${c.image.licence})` : ""}</span>}
              </div>
            )}
          </div>
          <div style={{ padding: u(48), display: "flex", flexDirection: "column", justifyContent: "center" }}>
            <div style={{ ...titleFont, fontSize: u(26), lineHeight: 1.1 }}><Ed path={["title"]} value={slide.title} /></div>
            {c.body && <div style={{ fontSize: u(12), color: theme.colors.muted, marginTop: u(14), lineHeight: 1.5 }}><Ed path={["body"]} value={c.body} /></div>}
          </div>
        </div>
      );
    case "code":
      return (
        <div style={{ display: "grid", gridTemplateColumns: "1.25fr 1fr", gap: u(18), height: "100%" }}>
          <div style={{ background: "#0B1219", borderRadius: u(theme.spacing.radius), padding: u(16), display: "flex", flexDirection: "column", gap: u(8), overflow: "hidden" }}>
            <div style={{ fontSize: u(8.5), letterSpacing: u(1), textTransform: "uppercase", color: theme.colors.accent }}>{c.code?.language ?? "code"}</div>
            <pre style={{ margin: 0, fontFamily: theme.fonts.mono, fontSize: u(9.5), lineHeight: 1.5, color: "#E6EDF3", whiteSpace: "pre-wrap", overflow: "hidden", flex: 1 }}>{c.code?.content}</pre>
            {c.code?.caption && <div style={{ fontSize: u(8.5), color: "rgba(230,237,243,0.6)" }}>{c.code.caption}</div>}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: u(10), justifyContent: "center" }}>
            <Bullets items={c.bullets ?? []} theme={theme} size={11.5} path={["bullets"]} />
          </div>
        </div>
      );
    case "math":
      return (
        <div style={{ height: "100%", display: "flex", flexDirection: "column", gap: u(16) }}>
          <Panel theme={theme} style={{ background: theme.colors.surfaceAlt, border: "none", textAlign: "center", padding: u(20) }}>
            <div style={{ ...titleFont, fontSize: u(22) }}>{c.formula?.expression}</div>
          </Panel>
          <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: u(20) }}>
            <div style={{ fontSize: u(11), color: theme.colors.muted, lineHeight: 1.5 }}>{c.formula?.explanation ?? c.body}</div>
            <div style={{ display: "flex", flexDirection: "column", gap: u(7) }}>
              {(c.formula?.terms ?? []).map((term) => (
                <div key={term.symbol} style={{ display: "flex", gap: u(10), fontSize: u(10.5) }}>
                  <span style={{ fontWeight: 700, color: theme.colors.accent, minWidth: u(38) }}>{term.symbol}</span>
                  <span style={{ color: theme.colors.muted }}>{term.meaning}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    case "research-findings":
      return (
        <div style={{ height: "100%", display: "flex", flexDirection: "column", gap: u(7) }}>
          {c.subtitle && <div style={{ fontSize: u(10), color: theme.colors.muted, marginBottom: u(2) }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
          {(c.findings ?? []).map((finding, index) => (
            <div key={`${finding.finding.slice(0, 18)}-${index}`} style={{ display: "grid", gridTemplateColumns: [finding.confidence && "62px", "1fr", finding.evidence && "128px"].filter(Boolean).join(" "), gap: u(10), alignItems: "center", background: index % 2 === 0 ? theme.colors.surface : theme.colors.surfaceAlt, border: `1px solid ${theme.colors.line}`, borderRadius: u(theme.spacing.radius), padding: u(9) }}>
              {finding.confidence && <span style={{ fontSize: u(7.5), textTransform: "uppercase", letterSpacing: u(0.6), textAlign: "center", padding: `${u(3)} 0`, borderRadius: u(3), background: finding.confidence === "high" ? theme.colors.positive : finding.confidence === "low" ? theme.colors.negative : theme.colors.accent, color: theme.mode === "dark" ? theme.colors.bg : "#fff", fontWeight: 700 }}>
                {finding.confidence}
              </span>}
              <span style={{ fontSize: u(12), lineHeight: 1.35 }}>{finding.finding}</span>
              {finding.evidence && <span style={{ fontSize: u(8.5), color: theme.colors.muted, textAlign: "right", overflow: "hidden", textOverflow: "ellipsis" }}>{finding.evidence}</span>}
            </div>
          ))}
          {c.footnote && <div style={{ fontSize: u(8.5), color: theme.colors.muted, fontStyle: "italic", marginTop: u(2) }}>{c.footnote}</div>}
        </div>
      );
    case "before-after":
      return (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: u(18), height: "100%" }}>
          {[
            { key: "before", labelKey: "beforeLabel", label: c.comparison?.beforeLabel ?? "Before", points: c.comparison?.before ?? [], accent: theme.colors.muted, fill: theme.colors.surfaceAlt },
            { key: "after", labelKey: "afterLabel", label: c.comparison?.afterLabel ?? "After", points: c.comparison?.after ?? [], accent: theme.colors.accent, fill: theme.colors.surface },
          ].map((panel) => (
            <Panel key={panel.key} theme={theme} style={{ background: panel.fill, borderTop: `${u(3)} solid ${panel.accent}` }}>
              <div style={{ fontSize: u(8.5), letterSpacing: u(1), textTransform: "uppercase", fontWeight: 700, color: panel.accent, marginBottom: u(12) }}><Ed path={["comparison", panel.labelKey]} value={panel.label} /></div>
              <Bullets items={panel.points} theme={theme} size={11.5} path={["comparison", panel.key]} />
            </Panel>
          ))}
        </div>
      );
    case "conclusion":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: u(14), height: "100%" }}>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, (c.cards ?? []).length)}, minmax(0, 1fr))`, gap: u(14) }}>
            {(c.cards ?? []).map((card, index) => (
              <Panel key={card.title} theme={theme} style={{ background: index === 0 ? theme.colors.primary : theme.colors.surface, color: index === 0 ? theme.colors.onPrimary : theme.colors.ink, border: "none" }}>
                <div style={{ fontSize: u(10), fontWeight: 700, color: index === 0 ? theme.colors.onPrimary : theme.colors.accent }}>{card.icon ?? index + 1}</div>
                <div style={{ ...titleFont, fontSize: u(14), marginTop: u(6) }}><Ed path={["cards", index, "title"]} value={card.title} /></div>
                <div style={{ fontSize: u(9.5), lineHeight: 1.45, marginTop: u(6), opacity: index === 0 ? 0.85 : 0.85 }}><Ed path={["cards", index, "body"]} value={card.body} /></div>
              </Panel>
            ))}
          </div>
          <Bullets items={c.bullets ?? []} theme={theme} size={conclusionBulletSize(c)} path={["bullets"]} />
          {c.footnote && <div style={{ fontSize: u(8.5), color: theme.colors.muted, fontStyle: "italic" }}><Ed path={["footnote"]} value={c.footnote} /></div>}
        </div>
      );
    case "references":
      return (
        <div style={{ height: "100%", display: "flex", flexDirection: "column", gap: u(9) }}>
          {c.subtitle && <div style={{ fontSize: u(10), color: theme.colors.muted }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
          {(c.references ?? []).map((reference, index) => (
            <div key={`${reference.label}-${index}`} style={{ display: "grid", gridTemplateColumns: "28px 1fr 220px", gap: u(8), paddingBottom: u(7), borderBottom: `1px solid ${theme.colors.line}` }}>
              <span style={{ fontSize: u(9.5), fontWeight: 700, color: theme.colors.accent }}>[{index + 1}]</span>
              <span style={{ fontSize: u(10.5), overflow: "hidden", textOverflow: "ellipsis" }}>{reference.label}</span>
              <span style={{ fontSize: u(8.5), color: theme.colors.muted, textAlign: "right", overflow: "hidden", textOverflow: "ellipsis" }}>{[reference.locator, reference.detail].filter(Boolean).join(" · ")}</span>
            </div>
          ))}
          {c.footnote && <div style={{ fontSize: u(8.5), color: theme.colors.muted, fontStyle: "italic", marginTop: "auto" }}>{c.footnote}</div>}
        </div>
      );
    case "qa":
      return (
        <div style={{ height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", gap: u(12) }}>
          <div style={{ ...titleFont, fontSize: u(44), lineHeight: 1 }}><Ed path={["title"]} value={slide.title} /></div>
          {c.subtitle && <div style={{ fontSize: u(14), color: theme.colors.muted }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
          <div style={{ display: "flex", flexWrap: "wrap", gap: u(10), marginTop: u(6) }}>
            {(c.bullets ?? []).map((bullet, bulletIndex) => (
              <span key={`${bullet}-${bulletIndex}`} style={{ fontSize: u(theme.type.small), padding: `${u(6)} ${u(10)}`, borderRadius: u(99), background: theme.colors.surfaceAlt, color: theme.colors.ink }}><Ed path={["bullets", bulletIndex]} value={bullet} /></span>
            ))}
          </div>
          {c.body && <div style={{ fontSize: u(10.5), color: theme.colors.muted, maxWidth: u(620) }}><Ed path={["body"]} value={c.body} /></div>}
        </div>
      );
    case "title": {
      const cover = theme.signature?.coverStyle ?? "stacked";
      const kicker = (
        <div style={{ fontSize: u(10), fontWeight: 700, letterSpacing: u(2.2), textTransform: "uppercase", color: cover === "band" ? theme.colors.onPrimary : theme.colors.accent }}>
          <Ed path={["eyebrow"]} value={c.eyebrow ?? slide.eyebrow} />
        </div>
      );
      const headline = (color?: string) => (
        <div style={{ fontFamily: theme.fonts.heading, fontWeight: theme.signature?.headingWeight ?? 700, fontSize: u(theme.type.display), lineHeight: 1.02, letterSpacing: theme.fonts.heading.includes("Georgia") || theme.fonts.heading.includes("Palatino") ? "-0.01em" : "-0.02em", color: color ?? theme.colors.ink }}>
          <Ed path={["title"]} value={slide.title} />
        </div>
      );
      const meta = (color?: string) => (
        <div style={{ display: "flex", gap: u(18), fontSize: u(9.5), color: color ?? theme.colors.muted, marginTop: u(16) }}>
          {c.body && <span><Ed path={["body"]} value={c.body} /></span>}
          {c.footnote && <span><Ed path={["footnote"]} value={c.footnote} /></span>}
        </div>
      );
      if (cover === "split") {
        return (
          <div style={{ display: "grid", gridTemplateColumns: "1.15fr 0.85fr", height: "100%" }}>
            <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: u(16), paddingRight: u(18) }}>
              {kicker}
              {headline()}
              {c.subtitle && <div style={{ fontSize: u(15), color: theme.colors.muted, maxWidth: u(520) }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
              {meta()}
            </div>
            <div style={{ position: "relative", background: theme.colors.primary, borderRadius: u(theme.spacing.radius), overflow: "hidden" }}>
              <div style={{ position: "absolute", right: u(-40), bottom: u(-50), width: u(230), height: u(230), borderRadius: "50%", background: withAlpha(theme.colors.accent, 0.55) }} />
              <div style={{ position: "absolute", left: u(24), top: u(24), width: u(46), height: u(4), background: withAlpha(theme.colors.onPrimary, 0.7) }} />
            </div>
          </div>
        );
      }
      if (cover === "band") {
        return (
          <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
            <div style={{ background: theme.colors.primary, margin: `${u(-52)} ${u(-theme.spacing.margin)} 0`, padding: `${u(30)} ${u(theme.spacing.margin)}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              {kicker}
              <span style={{ fontSize: u(9.5), letterSpacing: u(1.4), textTransform: "uppercase", color: withAlpha(theme.colors.onPrimary, 0.8) }}>{c.footnote ?? ""}</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", flex: 1, gap: u(16) }}>
              {headline()}
              <div style={{ display: "flex", alignItems: "center", gap: u(14) }}>
                <div style={{ width: u(64), height: u(4), background: theme.colors.accent }} />
                {c.subtitle && <div style={{ fontSize: u(14), color: theme.colors.muted }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
              </div>
              {meta()}
            </div>
          </div>
        );
      }
      if (cover === "editorial") {
        return (
          <div style={{ display: "flex", flexDirection: "column", height: "100%", justifyContent: "center" }}>
            <div style={{ borderTop: `1px solid ${theme.colors.ink}`, paddingTop: u(12), display: "flex", justifyContent: "space-between" }}>{kicker}</div>
            <div style={{ marginTop: u(18) }}>{headline()}</div>
            {c.subtitle && (
              <div style={{ fontSize: u(15), color: theme.colors.muted, marginTop: u(18), maxWidth: u(600), fontStyle: "italic" }}><Ed path={["subtitle"]} value={c.subtitle} /></div>
            )}
            <div style={{ borderBottom: `1px solid ${theme.colors.line}`, marginTop: u(22), paddingBottom: u(10) }}>{meta()}</div>
          </div>
        );
      }
      if (cover === "panel") {
        return (
          <div style={{ display: "flex", height: "100%", gap: u(26), alignItems: "center" }}>
            <div style={{ width: u(10), alignSelf: "stretch", background: theme.colors.accent }} />
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: u(16) }}>
              {kicker}
              {headline()}
              {c.subtitle && <div style={{ fontSize: u(14.5), color: theme.colors.muted }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
              {meta()}
            </div>
            {/* A quiet motif, never text: the cover carries only the deck's own words. */}
            <div style={{ position: "relative", width: u(190), height: u(190), flexShrink: 0, background: theme.colors.surfaceAlt, border: `1px solid ${theme.colors.line}`, borderRadius: u(theme.spacing.radius), overflow: "hidden" }}>
              <div style={{ position: "absolute", left: u(40), top: u(40), width: u(110), height: u(110), borderRadius: "50%", background: withAlpha(theme.colors.accent, 0.5) }} />
              <div style={{ position: "absolute", left: u(18), bottom: u(18), width: u(60), height: u(4), background: theme.colors.primary }} />
            </div>
          </div>
        );
      }
      if (cover === "centered") {
        return (
          <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", gap: u(16), padding: `0 ${u(40)}` }}>
            {kicker}
            {headline()}
            <div style={{ height: u(3), width: u(72), background: theme.colors.accent }} />
            {c.subtitle && <div style={{ fontSize: u(15), color: theme.colors.muted, maxWidth: u(640) }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
            <div style={{ display: "flex", justifyContent: "center" }}>{meta()}</div>
          </div>
        );
      }
      if (cover === "frame") {
        return (
          <>
            <div style={{ position: "absolute", inset: u(30), border: `${u(1.5)} solid ${theme.colors.ink}`, borderRadius: u(Math.min(theme.spacing.radius, 6)) }} />
            <div style={{ position: "absolute", left: u(30), top: u(30), width: u(16), height: u(16), background: theme.colors.accent }} />
            <div style={{ position: "relative", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", gap: u(16), padding: `0 ${u(30)}` }}>
              {kicker}
              {headline()}
              {c.subtitle && <div style={{ fontSize: u(15), color: theme.colors.muted, maxWidth: u(620) }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
              {meta()}
            </div>
          </>
        );
      }
      if (cover === "diagonal") {
        return (
          <>
            {/* Same geometry as the PPTX: an accent slant 20 px ahead of the primary block. */}
            <div style={{ position: "absolute", top: 0, right: 0, bottom: 0, width: u(560), background: withAlpha(theme.colors.accent, 0.85), clipPath: "polygon(35.71% 0, 100% 0, 100% 100%, 0 100%)" }} />
            <div style={{ position: "absolute", top: 0, right: 0, bottom: 0, width: u(540), background: theme.colors.primary, clipPath: "polygon(37.04% 0, 100% 0, 100% 100%, 0 100%)" }} />
            <div style={{ position: "relative", height: "100%", width: u(470), display: "flex", flexDirection: "column", justifyContent: "center", gap: u(16) }}>
              {kicker}
              {headline()}
              {c.subtitle && <div style={{ fontSize: u(14.5), color: theme.colors.muted }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
              {meta()}
            </div>
          </>
        );
      }
      if (cover === "circle") {
        return (
          <>
            <div style={{ position: "absolute", left: u(560), top: u(20), width: u(500), height: u(500), borderRadius: "50%", background: theme.colors.primary }} />
            <div style={{ position: "absolute", left: u(520), top: u(372), width: u(120), height: u(120), borderRadius: "50%", background: withAlpha(theme.colors.accent, 0.9) }} />
            <div style={{ position: "relative", height: "100%", width: u(500), display: "flex", flexDirection: "column", justifyContent: "center", gap: u(16) }}>
              {kicker}
              {headline()}
              {c.subtitle && <div style={{ fontSize: u(14.5), color: theme.colors.muted }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
              {meta()}
            </div>
          </>
        );
      }
      if (cover === "bottom") {
        return (
          <>
            <div style={{ position: "absolute", left: 0, top: 0, right: 0, height: u(232), background: theme.colors.primary }} />
            <div style={{ position: "absolute", left: u(theme.spacing.margin), top: u(228), width: u(120), height: u(8), background: theme.colors.accent }} />
            <div style={{ position: "absolute", left: u(theme.spacing.margin), top: u(178), right: u(theme.spacing.margin), fontSize: u(10), fontWeight: 700, letterSpacing: u(2.2), textTransform: "uppercase", color: theme.colors.onPrimary }}>
              <Ed path={["eyebrow"]} value={c.eyebrow ?? slide.eyebrow} />
            </div>
            <div style={{ position: "absolute", left: u(theme.spacing.margin), right: u(theme.spacing.margin), top: u(262), bottom: u(40), display: "flex", flexDirection: "column", gap: u(12) }}>
              {headline()}
              {c.subtitle && <div style={{ fontSize: u(14.5), color: theme.colors.muted }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
              {meta()}
            </div>
          </>
        );
      }
      return (
        <div style={{ height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", gap: u(16), paddingLeft: u(28) }}>          {kicker}
          {headline()}
          {c.subtitle && <div style={{ fontSize: u(16), color: theme.colors.muted, maxWidth: u(620) }}><Ed path={["subtitle"]} value={c.subtitle} /></div>}
          <div style={{ height: u(3), width: u(72), background: theme.colors.accent }} />
          {meta()}
        </div>
      );
    }
    default:
      return <Bullets items={c.bullets ?? [c.body ?? ""]} theme={theme} path={c.bullets ? ["bullets"] : undefined} />;
  }
}

/**
 * Visual layouts: draws the shared scene (design/visual-layouts.ts) that the PPTX exporter writes as native shapes —
 * pictures first, then one SVG layer for shapes, connectors and icons, then the text (click-to-edit like every layout).
 * Titled scenes sit inside the normal Frame (same header and footer as every other slide); their nodes are in slide
 * coordinates, so the layer covers the whole slide and only the text takes pointer events.
 */
function SceneView({ theme, slide, page, total, deckTitle }: { theme: ThemeTokens; slide: CanvasSlide; page: number; total: number; deckTitle: string }) {
  const c = slide.content;
  const scene = buildScene({ layout: String(slide.layout), title: slide.title || c.title, eyebrow: slide.eyebrow ?? c.eyebrow, content: c, theme, page, total, deckTitle, chrome: false });
  if (!scene) return null;
  const pct = (value: number, of: number) => `${((value / of) * 100).toFixed(3)}%`;
  const place = (box: { x: number; y: number; w: number; h: number }): CSSProperties => ({ position: "absolute", left: pct(box.x, 960), top: pct(box.y, 540), width: pct(box.w, 960), height: pct(box.h, 540) });
  const fontFor = (kind?: "heading" | "body" | "mono") => (kind === "heading" ? theme.fonts.heading : kind === "mono" ? theme.fonts.mono : theme.fonts.body);
  const images = scene.nodes.filter((node): node is SceneImage => node.kind === "image");
  const texts = scene.nodes.filter((node): node is SceneText => node.kind === "text");
  const shapes = scene.nodes.filter((node) => node.kind !== "image" && node.kind !== "text");
  const image = c.image && (c.image.dataUrl || c.image.url) ? c.image : null;
  return (
    <div className="sf-scene" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      {images.map((node, index) =>
        image ? (
          <div key={`img-${index}`} style={{ ...place(node), overflow: "hidden", borderRadius: u(node.radius ?? 0) }}>
            <SlotImage image={image} layout={String(slide.layout)} alt={image.alt ?? slide.title} absolute />
          </div>
        ) : (
          <div key={`img-${index}`} style={{ ...place(node), background: theme.colors.surfaceAlt, border: `1px solid ${theme.colors.line}`, borderRadius: u(node.radius ?? 0), display: "flex", alignItems: "center", justifyContent: "center", fontSize: u(9.5), color: theme.colors.muted }}>
            {c.image?.alt ?? "Image slot"}
          </div>
        ),
      )}
      <svg viewBox="0 0 960 540" preserveAspectRatio="none" aria-hidden style={{ position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" }}>
        {shapes.map((node, index) => {
          switch (node.kind) {
            case "rect":
              return <rect key={index} x={node.x} y={node.y} width={Math.max(0, node.w)} height={Math.max(0, node.h)} rx={node.radius ?? 0} fill={node.fill ?? "none"} fillOpacity={node.opacity ?? 1} stroke={node.stroke ?? "none"} strokeWidth={node.stroke ? (node.strokeWidth ?? 0.75) : 0} strokeDasharray={node.dash ? "5 4" : undefined} />;
            case "ellipse":
              return <ellipse key={index} cx={node.x + node.w / 2} cy={node.y + node.h / 2} rx={Math.max(0, node.w / 2)} ry={Math.max(0, node.h / 2)} fill={node.fill ?? "none"} fillOpacity={node.opacity ?? 1} stroke={node.stroke ?? "none"} strokeWidth={node.stroke ? (node.strokeWidth ?? 0.75) : 0} strokeDasharray={node.dash ? "5 4" : undefined} />;
            case "path":
              return <path key={index} d={pathToSvg(node.d)} fill={node.fill ?? "none"} fillOpacity={node.opacity ?? 1} stroke={node.stroke ?? "none"} strokeWidth={node.stroke ? (node.strokeWidth ?? 1) : 0} strokeDasharray={node.dash ? "5 4" : undefined} strokeLinejoin="round" />;
            case "line":
              return <line key={index} x1={node.x1} y1={node.y1} x2={node.x2} y2={node.y2} stroke={node.color} strokeWidth={node.width ?? 1} strokeDasharray={node.dash ? "5 4" : undefined} />;
            case "icon":
              return <path key={index} d={pathToSvg(iconPath(node.name, node.x, node.y, node.size))} fill="none" stroke={node.color} strokeWidth={iconStroke(node.size)} strokeLinecap="round" strokeLinejoin="round" />;
            default:
              return null;
          }
        })}
      </svg>
      {texts.map((node, index) => (
        <div
          key={`t-${index}`}
          style={{
            ...place(node),
            pointerEvents: "auto",
            display: "flex",
            flexDirection: "column",
            justifyContent: node.valign === "middle" ? "center" : node.valign === "bottom" ? "flex-end" : "flex-start",
            textAlign: node.align ?? "left",
            fontFamily: fontFor(node.font),
            fontSize: u(node.size),
            fontWeight: node.bold ? 700 : 400,
            fontStyle: node.italic ? "italic" : undefined,
            lineHeight: 1.18,
            letterSpacing: node.spacing ? u(node.spacing) : node.font === "heading" ? "-0.01em" : undefined,
            textTransform: node.upper ? "uppercase" : undefined,
            color: node.color,
            overflowWrap: "anywhere",
          }}
        >
          <span>{node.edit ? <Ed path={node.edit} value={node.text} /> : node.text}</span>
        </div>
      ))}
    </div>
  );
}

export function SlideCanvas({
  slide,
  theme: baseTheme,
  page = 1,
  total = 1,
  deckTitle = "Untitled deck",
  className,
  onEdit,
}: {
  slide: CanvasSlide;
  theme: ThemeTokens;
  page?: number;
  total?: number;
  deckTitle?: string;
  className?: string;
  /** Turns on click-to-edit for the slide's text (studio main canvas only). */
  onEdit?: EditHandler;
}) {
  // Per-layout template variants and the built-in background tone resolve to derived tokens (same object when nothing changes).
  const theme = applyLayoutVariant(baseTheme, String(slide.layout));
  const layout = String(slide.layout);
  const scene = isSceneLayout(layout) ? SCENE_SPECS[layout] : null;
  const bare = scene ? !scene.titled : ["title", "section", "quote", "image-focus", "qa"].includes(layout);
  return (
    <EditContext.Provider value={onEdit ?? null}>
      <div className={`${className ?? ""}${onEdit ? " sf-editing" : ""}`} style={{ aspectRatio: "16 / 9", width: "100%" }}>
        <Frame theme={theme} slide={slide} page={page} total={total} deckTitle={deckTitle} bare={bare}>
          {scene ? (
            <SceneView theme={theme} slide={slide} page={page} total={total} deckTitle={deckTitle} />
          ) : bare ? (
            <div style={{ position: "absolute", inset: 0, padding: `${u(52)} ${u(theme.spacing.margin)}` }}>
              <Content theme={layout === "title" && slide.content.background ? onPhoto(theme) : theme} slide={slide} />
            </div>
          ) : (
            <Content theme={theme} slide={slide} />
          )}
        </Frame>
      </div>
    </EditContext.Provider>
  );
}

/** Immutable "set value at path" for slide content (arrays and objects are copied along the path). */
export function setAtPath<T>(target: T, path: EditPath, value: unknown): T {
  if (!path.length) return value as T;
  const [head, ...rest] = path;
  const source = (target ?? (typeof head === "number" ? [] : {})) as Record<string | number, unknown>;
  const copy = (Array.isArray(source) ? [...source] : { ...source }) as Record<string | number, unknown>;
  copy[head] = setAtPath(source[head], rest, value);
  return copy as T;
}
