import { Icon } from "@/components/icons";

/**
 * Shown in the AI slide editor while a change is being applied: a mini slide whose selected title and text lines are
 * wiped and rewritten on a loop, with a sparkle. Pure CSS (globals.css: .sf-edit-*), so it costs nothing when idle
 * and stops for visitors who ask for reduced motion.
 */
export function EditingAnimation({ label = "Applying your change…" }: { label?: string }) {
  return (
    <div className="sf-edit-anim mt-2 flex items-center gap-3 rounded-[12px] p-2" role="status" aria-live="polite" style={{ border: "1px solid rgba(183,198,194,0.3)" }}>
      <div aria-hidden className="relative shrink-0 overflow-hidden" style={{ width: 112, height: 70, borderRadius: 8, background: "#ffffff", boxShadow: "0 6px 14px -8px rgba(0,0,0,.6)" }}>
        <span className="absolute" style={{ left: 9, top: 8, width: 26, height: 3, borderRadius: 2, background: "#ca0013" }} />
        {/* Selected title, being rewritten */}
        <span className="absolute" style={{ left: 7, top: 14, width: 70, height: 14, borderRadius: 3, outline: "1.5px solid #0ea5a4", outlineOffset: 1 }}>
          <span className="sf-edit-line absolute" style={{ left: 2, top: 3, height: 8, borderRadius: 2, background: "#171e19", ["--w" as string]: "64px" }} />
          {[
            { left: -3, top: -3 },
            { right: -3, top: -3 },
            { left: -3, bottom: -3 },
            { right: -3, bottom: -3 },
          ].map((pos, index) => (
            <span key={index} className="absolute" style={{ ...pos, width: 5, height: 5, borderRadius: "50%", background: "#fff", border: "1.5px solid #0ea5a4" }} />
          ))}
        </span>
        {/* Body lines, rewritten one after another */}
        {[36, 45, 54].map((top, index) => (
          <span key={top} className="absolute flex items-center" style={{ left: 9, top, gap: 4 }}>
            <span style={{ width: 4, height: 4, borderRadius: 1, background: "#ca0013" }} />
            <span className="sf-edit-line" style={{ height: 4, borderRadius: 2, background: "#9aa8a2", ["--w" as string]: `${[48, 38, 44][index]}px`, animationDelay: `${0.35 + index * 0.25}s` }} />
          </span>
        ))}
        {/* A rising mini chart */}
        <span className="absolute flex items-end" style={{ right: 8, bottom: 8, gap: 2, height: 22 }}>
          {[8, 13, 18].map((h, index) => (
            <span key={h} className="sf-edit-bar" style={{ width: 5, height: h, borderRadius: 1, background: "#ca0013", opacity: 0.45 + index * 0.25, animationDelay: `${0.2 + index * 0.15}s` }} />
          ))}
        </span>
        <span className="sf-edit-spark absolute" style={{ right: 5, top: 4, color: "#ca0013" }}>
          <Icon name="redesign" size={13} strokeWidth={2.2} />
        </span>
      </div>
      <div className="min-w-0">
        <p className="text-[11.5px] font-extrabold text-[#eeebe3]">{label}</p>
        <p className="mt-0.5 text-[10px] font-semibold leading-snug text-[#9aa8a2]">Rewriting the text and re-checking the layout.</p>
      </div>
    </div>
  );
}
