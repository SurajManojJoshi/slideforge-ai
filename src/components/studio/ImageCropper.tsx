"use client";

import { useRef, useState } from "react";
import type { SlideContent } from "@/lib/types";
import { cropMatchesSlot, maxCrop, moveCrop, resizeCrop, type Crop, type Focal } from "@/lib/visuals/image-crop";

type Image = NonNullable<SlideContent["image"]>;
type Mode = "crop" | "focal";

const label = "mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-[#6d7a72]";
const pct = (value: number) => `${(value * 100).toFixed(2)}%`;

/**
 * Crop rectangle (aspect-locked to the slide's image slot) + focal-point picker.
 * Everything is also reachable from the keyboard: focus the rectangle and use the arrow keys to move it (Shift = bigger
 * steps), "+" / "-" to resize; the focal point has x/y sliders. Changes are committed on release / key up.
 */
export function ImageCropper({
  image,
  size,
  slotAspect,
  onChange,
}: {
  image: Image;
  size: { w: number; h: number };
  slotAspect: number;
  onChange: (patch: { crop?: Crop; focal?: Focal; clear?: boolean }) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>("crop");
  const initialCrop = image.crop && cropMatchesSlot(image.crop, size.w, size.h, slotAspect, 0.03) ? image.crop : maxCrop(size.w, size.h, slotAspect, image.focal ?? { x: 0.5, y: 0.5 });
  const [crop, setCrop] = useState<Crop>(initialCrop);
  const [focal, setFocal] = useState<Focal>(image.focal ?? { x: 0.5, y: 0.5 });
  const drag = useRef<{ kind: "move" | "resize"; x: number; y: number; start: Crop } | null>(null);
  const isCovered = image.fit !== "contain";

  const delta = (event: React.PointerEvent) => {
    const rect = box.current!.getBoundingClientRect();
    return { dx: (event.clientX - drag.current!.x) / rect.width, dy: (event.clientY - drag.current!.y) / rect.height };
  };
  const begin = (kind: "move" | "resize", event: React.PointerEvent) => {
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag.current = { kind, x: event.clientX, y: event.clientY, start: crop };
  };
  const move = (event: React.PointerEvent) => {
    if (!drag.current) return;
    const { dx, dy } = delta(event);
    setCrop(drag.current.kind === "move" ? moveCrop(drag.current.start, dx, dy) : resizeCrop(drag.current.start, dx, size.w, size.h, slotAspect));
  };
  const end = () => {
    if (!drag.current) return;
    drag.current = null;
    onChange({ crop, focal });
  };
  const onRectKey = (event: React.KeyboardEvent) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    let next: Crop | null = null;
    if (event.key === "ArrowLeft") next = moveCrop(crop, -step, 0);
    else if (event.key === "ArrowRight") next = moveCrop(crop, step, 0);
    else if (event.key === "ArrowUp") next = moveCrop(crop, 0, -step);
    else if (event.key === "ArrowDown") next = moveCrop(crop, 0, step);
    else if (event.key === "+" || event.key === "=") next = resizeCrop(crop, step, size.w, size.h, slotAspect);
    else if (event.key === "-" || event.key === "_") next = resizeCrop(crop, -step, size.w, size.h, slotAspect);
    if (next) {
      event.preventDefault();
      setCrop(next);
      onChange({ crop: next, focal });
    }
  };
  const pickFocal = (event: React.MouseEvent) => {
    if (mode !== "focal") return;
    const rect = box.current!.getBoundingClientRect();
    const next = { x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)), y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)) };
    setFocal(next);
    onChange({ crop, focal: next });
  };

  const src = image.dataUrl ?? image.url;
  return (
    <div className="space-y-2">
      <div className="flex gap-1.5" role="group" aria-label="Crop mode">
        {(["crop", "focal"] as Mode[]).map((value) => (
          <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)} disabled={!isCovered} className={`sf-btn ${mode === value ? "sf-btn-primary" : "sf-btn-secondary"}`} style={{ padding: "5px 9px", fontSize: 10.5 }}>
            {value === "crop" ? "Crop" : "Focal point"}
          </button>
        ))}
        <span className="flex-1" />
        <button type="button" onClick={() => onChange({ clear: true })} disabled={!image.crop && !image.focal} className="sf-btn sf-btn-secondary" style={{ padding: "5px 9px", fontSize: 10.5 }}>
          Reset
        </button>
      </div>
      {!isCovered && <p className="text-[9.5px] font-semibold text-[#8a978f]">Crop and focal point apply to &ldquo;Fill&rdquo; only. Switch the fit to Fill to use them.</p>}

      <div
        ref={box}
        onPointerMove={move}
        onPointerUp={end}
        onClick={pickFocal}
        className="relative w-full select-none overflow-hidden rounded-lg border bg-[#eef2f0]"
        style={{ aspectRatio: `${size.w} / ${size.h}`, borderColor: "rgba(183,198,194,0.6)", cursor: mode === "focal" ? "crosshair" : "default", touchAction: "none" }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" draggable={false} className="absolute inset-0 h-full w-full" />
        {isCovered && (
          <>
            {/* Dim everything outside the crop using one rectangle with a huge shadow. */}
            <div
              role="application"
              tabIndex={0}
              aria-label={`Crop rectangle. Arrow keys move it, plus and minus resize it. Currently ${Math.round(crop.w * 100)} percent wide.`}
              onPointerDown={mode === "crop" ? (event) => begin("move", event) : undefined}
              onKeyDown={onRectKey}
              className="absolute cursor-move outline-none focus-visible:ring-2 focus-visible:ring-[#8f000e]"
              style={{ left: pct(crop.x), top: pct(crop.y), width: pct(crop.w), height: pct(crop.h), boxShadow: "0 0 0 9999px rgba(0,0,0,0.45)", border: "2px solid #fff", pointerEvents: mode === "crop" ? "auto" : "none" }}
            >
              {mode === "crop" && (
                <span
                  aria-hidden
                  onPointerDown={(event) => begin("resize", event)}
                  className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border-2 border-white bg-[#8f000e]"
                />
              )}
            </div>
            <span aria-hidden className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#8f000e]/80" style={{ left: pct(focal.x), top: pct(focal.y) }} />
          </>
        )}
      </div>

      {isCovered && (
        <div className="grid grid-cols-2 gap-2">
          {(["x", "y"] as const).map((axis) => (
            <div key={axis}>
              <label className={label} htmlFor={`focal-${axis}`}>
                Focal {axis.toUpperCase()} · {Math.round(focal[axis] * 100)}%
              </label>
              <input
                id={`focal-${axis}`}
                type="range"
                min={0}
                max={100}
                value={Math.round(focal[axis] * 100)}
                onChange={(event) => setFocal({ ...focal, [axis]: Number(event.target.value) / 100 })}
                onPointerUp={() => onChange({ crop, focal })}
                onKeyUp={() => onChange({ crop, focal })}
                className="w-full"
              />
            </div>
          ))}
        </div>
      )}
      <p className="text-[9.5px] font-semibold leading-snug text-[#8a978f]">The original image is never changed. The crop is applied when displaying and exporting.</p>
    </div>
  );
}
