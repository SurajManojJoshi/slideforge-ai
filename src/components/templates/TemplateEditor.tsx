"use client";

import { COVER_STYLES, DECORATIONS } from "@/lib/types";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { SlideCanvas } from "@/components/SlideCanvas";
import { apiFetch } from "@/lib/client-api";
import { LAYOUTS } from "@/lib/layouts";
import { contrastRatio } from "@/lib/themes";
import { EDITOR_SAMPLES } from "@/lib/template-samples";
import { templateTokens } from "@/lib/resolve-theme";
import {
  SAFE_FONTS,
  canonicalJson,
  checkSpecContrast,
  exportNotes,
  fontWarnings,
  ignoredVariantKeys,
  isSafeFont,
  repairSpecContrast,
  validateSpec,
  type LayoutVariant,
  type TemplateSpecV1,
} from "@/lib/template-spec";
import { canRedo, canUndo, commit, createHistory, redo, undo, type History } from "@/lib/visuals/history";
import type { LayoutId } from "@/lib/types";

type Detail = { id: string; name: string; description: string; category: string; tags: string[]; currentVersion: number; isDefault: boolean; spec: TemplateSpecV1; decksUsing: number };
type VersionInfo = { versionNo: number; note: string; createdAt: string; valid: boolean };

const input = "sf-input";
const lab = "mb-1 block text-[10px] font-bold uppercase tracking-[0.1em] text-[#6d7a72]";
const card = "rounded-[18px] border bg-white p-3";
const border = { borderColor: "rgba(183,198,194,0.5)" };
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const COLOR_FIELDS: { key: keyof TemplateSpecV1["tokens"]["colors"]; label: string; hint: string }[] = [
  { key: "background", label: "Background", hint: "Slide background" },
  { key: "surface", label: "Surface", hint: "Cards and panels" },
  { key: "ink", label: "Text", hint: "Body text (must be readable on background and surface)" },
  { key: "muted", label: "Secondary text", hint: "Captions and footers" },
  { key: "primary", label: "Primary", hint: "Headings accents, key shapes" },
  { key: "secondary", label: "Secondary", hint: "Supporting shapes and charts" },
  { key: "accent", label: "Accent", hint: "Rules, highlights" },
  { key: "neutral", label: "Lines", hint: "Borders and dividers" },
];

function ColorField({ label, hint, value, onChange }: { label: string; hint: string; value: string; onChange: (hex: string) => void }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    // Derived state: follow the spec when it changes from elsewhere (undo, repair, restore).
    setSeen(value);
    setText(value);
  }
  const valid = HEX.test(text);
  const id = `color-${label.replace(/\W/g, "")}`;
  return (
    <div>
      <label className={lab} htmlFor={id}>{label}</label>
      <div className="flex items-center gap-1.5">
        <input type="color" aria-label={`${label} colour picker`} value={HEX.test(value) && value.length === 7 ? value : "#000000"} onChange={(event) => onChange(event.target.value)} className="h-9 w-10 cursor-pointer rounded border p-0.5" style={border} />
        <input
          id={id}
          className={input}
          value={text}
          spellCheck={false}
          aria-invalid={!valid}
          aria-describedby={`${id}-hint`}
          onChange={(event) => {
            setText(event.target.value);
            if (HEX.test(event.target.value)) onChange(event.target.value.toLowerCase());
          }}
        />
      </div>
      <p id={`${id}-hint`} className={`mt-0.5 text-[9.5px] font-semibold ${valid ? "text-[#8a978f]" : "text-[#8f000e]"}`}>{valid ? hint : "Enter a hex colour like #1a2b3c"}</p>
    </div>
  );
}

function NumberField({ label, value, min, max, onChange, suffix }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void; suffix?: string }) {
  const id = `num-${label.replace(/\W/g, "")}`;
  return (
    <div>
      <label className={lab} htmlFor={id}>{label}{suffix ? ` (${suffix})` : ""}</label>
      <input id={id} type="number" className={input} min={min} max={max} value={value} onChange={(event) => { const n = Number(event.target.value); if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, Math.round(n)))); }} />
    </div>
  );
}

function SelectField<T extends string | number>({ label, value, options, onChange, disabled, reason }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; disabled?: boolean; reason?: string }) {
  const id = `sel-${label.replace(/\W/g, "")}`;
  return (
    <div>
      <label className={lab} htmlFor={id}>{label}</label>
      <select id={id} className={input} value={String(value)} disabled={disabled} title={disabled ? reason : undefined} onChange={(event) => onChange((typeof value === "number" ? Number(event.target.value) : event.target.value) as T)}>
        {options.map((option) => <option key={String(option.value)} value={String(option.value)}>{option.label}</option>)}
      </select>
      {disabled && reason && <p className="mt-0.5 text-[9.5px] font-semibold text-[#8a978f]">{reason}</p>}
    </div>
  );
}

function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (value: boolean) => void; hint?: string }) {
  return (
    <label className="flex items-start gap-2 text-[12px] font-semibold">
      <input type="checkbox" className="mt-0.5" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}{hint && <span className="block text-[10px] font-medium text-[#8a978f]">{hint}</span>}</span>
    </label>
  );
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function TemplateEditor({ initial }: { initial: Detail }) {
  const [meta, setMeta] = useState({ name: initial.name, description: initial.description, category: initial.category, tags: initial.tags.join(", ") });
  const [history, setHistory] = useState<History<TemplateSpecV1>>(() => createHistory(initial.spec));
  const historyRef = useRef(history);
  const stamp = useRef({ key: "" });
  const [version, setVersion] = useState(initial.currentVersion);
  const [savedKey, setSavedKey] = useState(() => canonicalJson({ spec: initial.spec, meta: { name: initial.name, description: initial.description, category: initial.category, tags: initial.tags.join(", ") } }));
  const [sampleId, setSampleId] = useState("title");
  const [variantLayout, setVariantLayout] = useState<LayoutId>("title");
  const [status, setStatus] = useState<{ kind: "idle" | "saving" | "error" | "ok"; message?: string }>({ kind: "idle" });
  const [versions, setVersions] = useState<VersionInfo[] | null>(null);
  const [note, setNote] = useState("");

  const spec = history.present;
  const dirty = canonicalJson({ spec, meta }) !== savedKey;
  const theme = useMemo(() => templateTokens(spec, { id: initial.id, name: meta.name || "Untitled", description: meta.description }), [spec, initial.id, meta.name, meta.description]);
  const contrast = useMemo(() => checkSpecContrast(spec), [spec]);
  const blockers = contrast.filter((issue) => issue.severity === "block");
  const fontIssues = useMemo(() => fontWarnings(spec), [spec]);
  const notes = useMemo(() => exportNotes(spec), [spec]);
  const sample = EDITOR_SAMPLES.find((entry) => entry.id === sampleId) ?? EDITOR_SAMPLES[0];

  // Unsaved-changes protection for tab close / reload. (In-app links ask first; see confirmLeave.)
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  /** Apply a change. Consecutive edits to the same control (`key`: a slider drag, typing) coalesce into one undo step; leaving the control ends the group. */
  const edit = (mutate: (draft: TemplateSpecV1) => void, key = "") => {
    const draft = clone(historyRef.current.present);
    mutate(draft);
    const valid = validateSpec(draft);
    if (!valid.ok) {
      setStatus({ kind: "error", message: valid.message });
      return;
    }
    const coalesce = Boolean(key) && stamp.current.key === key;
    stamp.current = { key };
    const next = coalesce ? { ...historyRef.current, present: valid.spec } : commit(historyRef.current, valid.spec);
    historyRef.current = next;
    setHistory(next);
    setStatus({ kind: "idle" });
  };
  const doUndo = () => { historyRef.current = undo(historyRef.current); setHistory(historyRef.current); stamp.current = { key: "" }; };
  const doRedo = () => { historyRef.current = redo(historyRef.current); setHistory(historyRef.current); stamp.current = { key: "" }; };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) && !(event.metaKey || event.ctrlKey)) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
      if (["INPUT", "TEXTAREA"].includes(target.tagName)) return; // let text fields keep their own undo
      event.preventDefault();
      if (event.shiftKey) doRedo();
      else doUndo();
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void save();
    }
  };

  const save = async () => {
    if (blockers.length) {
      setStatus({ kind: "error", message: `${blockers[0].message} Use “Fix contrast” first.` });
      return;
    }
    setStatus({ kind: "saving" });
    try {
      const response = await apiFetch<{ template: { currentVersion: number } }>(`/api/templates/${initial.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          meta: { name: meta.name, description: meta.description, category: meta.category, tags: meta.tags.split(",").map((tag) => tag.trim()).filter(Boolean) },
          spec,
          note: note.trim() || "Edited in the template editor",
          expectedVersion: version,
        }),
      });
      setVersion(response.template.currentVersion);
      setSavedKey(canonicalJson({ spec, meta }));
      setNote("");
      setVersions(null);
      setStatus({ kind: "ok", message: `Saved as version ${response.template.currentVersion}. Decks that already use this template keep their own copy; use “Update to latest” in a deck to adopt it.` });
    } catch (error) {
      setStatus({ kind: "error", message: error instanceof Error ? error.message : "Could not save" });
    }
  };

  const loadVersions = async () => {
    try {
      setVersions((await apiFetch<{ versions: VersionInfo[] }>(`/api/templates/${initial.id}/versions`)).versions);
    } catch (error) {
      setStatus({ kind: "error", message: error instanceof Error ? error.message : "Could not load versions" });
    }
  };
  const restore = async (versionNo: number) => {
    if (dirty && !window.confirm("Restoring replaces your unsaved changes. Continue?")) return;
    try {
      const response = await apiFetch<{ template: { currentVersion: number; spec: TemplateSpecV1 } }>(`/api/templates/${initial.id}/versions`, { method: "POST", body: JSON.stringify({ restore: versionNo }) });
      const fresh = createHistory(response.template.spec);
      historyRef.current = fresh;
      setHistory(fresh);
      setVersion(response.template.currentVersion);
      setSavedKey(canonicalJson({ spec: response.template.spec, meta }));
      setVersions(null);
      setStatus({ kind: "ok", message: `Restored version ${versionNo} as version ${response.template.currentVersion}.` });
    } catch (error) {
      setStatus({ kind: "error", message: error instanceof Error ? error.message : "Could not restore" });
    }
  };

  const fixContrast = () => {
    const repaired = repairSpecContrast(spec);
    if (!repaired.changes.length) return;
    edit((draft) => { draft.tokens.colors = repaired.spec.tokens.colors; });
    setStatus({ kind: "ok", message: `Fixed: ${repaired.changes.join("; ")}` });
  };

  const variant: LayoutVariant = spec.layoutVariants[variantLayout] ?? {};
  const setVariant = (patch: Partial<LayoutVariant> | null, key: string) =>
    edit((draft) => {
      const next: Record<string, unknown> = { ...(draft.layoutVariants[variantLayout] ?? {}) };
      for (const [k, v] of Object.entries(patch ?? {})) if (v === undefined) delete next[k]; else next[k] = v;
      if (patch === null || Object.keys(next).length === 0) delete draft.layoutVariants[variantLayout];
      else draft.layoutVariants[variantLayout] = next as LayoutVariant;
    }, key);
  const ignored = ignoredVariantKeys(variantLayout, variant);
  const pairs: { label: string; fg: string; bg: string; need: number }[] = [
    { label: "Text on background", fg: spec.tokens.colors.ink, bg: spec.tokens.colors.background, need: 4.5 },
    { label: "Text on cards", fg: spec.tokens.colors.ink, bg: spec.tokens.colors.surface, need: 4.5 },
    { label: "Secondary text", fg: spec.tokens.colors.muted, bg: spec.tokens.colors.background, need: 4.5 },
    { label: "Accent", fg: spec.tokens.colors.accent, bg: spec.tokens.colors.background, need: 3 },
    { label: "Primary", fg: spec.tokens.colors.primary, bg: spec.tokens.colors.background, need: 3 },
  ];
  const optionOn = (value: boolean | undefined) => (value === undefined ? "inherit" : value ? "on" : "off");
  const boolFrom = (value: string) => (value === "inherit" ? undefined : value === "on");

  return (
    <div onKeyDown={onKeyDown} onBlur={() => { stamp.current = { key: "" }; }} className="mx-auto w-full max-w-[1400px] px-3 py-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href="/templates"
          onClick={(event) => { if (dirty && !window.confirm("You have unsaved changes. Leave without saving?")) event.preventDefault(); }}
          className="sf-btn sf-btn-secondary"
          style={{ padding: "8px 12px", fontSize: 11 }}
        >
          ← Templates
        </Link>
        <div className="min-w-[200px] flex-1">
          <label className="sr-only" htmlFor="tpl-name">Template name</label>
          <input id="tpl-name" className={`${input} !text-[15px] !font-extrabold`} value={meta.name} maxLength={80} onChange={(event) => setMeta({ ...meta, name: event.target.value })} />
        </div>
        <span className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#6d7a72]" role="status" aria-live="polite">
          v{version}{initial.isDefault ? " · default" : ""}{dirty ? " · unsaved changes" : " · saved"}
        </span>
        <button type="button" className="sf-btn sf-btn-secondary" style={{ padding: "8px 12px", fontSize: 11 }} onClick={doUndo} disabled={!canUndo(history)} aria-label="Undo (Ctrl/Cmd+Z)">Undo</button>
        <button type="button" className="sf-btn sf-btn-secondary" style={{ padding: "8px 12px", fontSize: 11 }} onClick={doRedo} disabled={!canRedo(history)} aria-label="Redo (Ctrl/Cmd+Shift+Z)">Redo</button>
        <button type="button" className="sf-btn sf-btn-primary" style={{ padding: "8px 14px", fontSize: 11 }} onClick={() => void save()} disabled={!dirty || status.kind === "saving" || blockers.length > 0} title={blockers.length ? "Fix the text contrast first" : !dirty ? "No changes to save" : "Save as a new version (Ctrl/Cmd+S)"}>
          {status.kind === "saving" ? "Saving…" : "Save version"}
        </button>
      </div>
      {status.message && (
        <p role={status.kind === "error" ? "alert" : "status"} className={`mt-2 rounded-xl px-3 py-2 text-[12px] font-semibold ${status.kind === "error" ? "bg-[#fdeaea] text-[#8f000e]" : "bg-[#eaf6ef] text-[#1f6b46]"}`}>{status.message}</p>
      )}
      <p className="mt-2 text-[10.5px] font-semibold text-[#8a978f]">
        Workspace template: anyone using this app can edit it (there is no sign-in yet). {initial.decksUsing > 0 ? `${initial.decksUsing} deck(s) use it; saving does not change them.` : "No decks use it yet."}
      </p>

      <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        {/* Controls: above the preview on narrow screens */}
        <div className="space-y-3 lg:max-h-[calc(100vh-130px)] lg:overflow-y-auto lg:pr-1">
          <section className={card} style={border} aria-label="Details">
            <h2 className={lab}>Details</h2>
            <label className={lab} htmlFor="tpl-desc">Description</label>
            <textarea id="tpl-desc" className={input} rows={2} maxLength={280} value={meta.description} onChange={(event) => setMeta({ ...meta, description: event.target.value })} />
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div><label className={lab} htmlFor="tpl-cat">Category</label><input id="tpl-cat" className={input} maxLength={40} value={meta.category} onChange={(event) => setMeta({ ...meta, category: event.target.value })} /></div>
              <div><label className={lab} htmlFor="tpl-tags">Tags (comma separated)</label><input id="tpl-tags" className={input} value={meta.tags} onChange={(event) => setMeta({ ...meta, tags: event.target.value })} /></div>
            </div>
          </section>

          <section className={card} style={border} aria-label="Colours">
            <div className="flex items-center justify-between">
              <h2 className={lab}>Colours</h2>
              <button type="button" className="sf-btn sf-btn-secondary" style={{ padding: "5px 10px", fontSize: 10.5 }} onClick={fixContrast} disabled={contrast.length === 0} title={contrast.length ? "Nudge failing colours until they pass" : "All contrast checks pass"}>Fix contrast</button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {COLOR_FIELDS.map((field) => (
                <ColorField key={field.key} label={field.label} hint={field.hint} value={spec.tokens.colors[field.key]} onChange={(hex) => edit((draft) => { draft.tokens.colors[field.key] = hex; }, `color-${field.key}`)} />
              ))}
            </div>
            <ul className="mt-2 space-y-1" aria-label="Contrast checks">
              {pairs.map((pair) => {
                const ratio = contrastRatio(pair.fg, pair.bg);
                const pass = ratio >= pair.need;
                const blocking = !pass && pair.label.startsWith("Text");
                return (
                  <li key={pair.label} className="flex items-center justify-between text-[11px] font-semibold">
                    <span>{pair.label}</span>
                    <span className={pass ? "text-[#1f6b46]" : blocking ? "text-[#8f000e]" : "text-[#9a6a00]"}>{ratio.toFixed(2)}:1 {pass ? "✓" : blocking ? `✗ needs ${pair.need}:1 — blocks saving` : `⚠ below ${pair.need}:1`}</span>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className={card} style={border} aria-label="Fonts and type">
            <h2 className={lab}>Fonts &amp; type</h2>
            <div className="grid grid-cols-2 gap-2">
              {(["heading", "body"] as const).map((role) => (
                <div key={role}>
                  <label className={lab} htmlFor={`font-${role}`}>{role === "heading" ? "Heading font" : "Body font"}</label>
                  <input id={`font-${role}`} className={input} list="safe-fonts" value={spec.tokens.fonts[role]} maxLength={40} onChange={(event) => edit((draft) => { draft.tokens.fonts[role] = event.target.value; }, `font-${role}`)} aria-describedby={`font-${role}-note`} />
                  <p id={`font-${role}-note`} className={`mt-0.5 text-[9.5px] font-semibold ${isSafeFont(spec.tokens.fonts[role]) ? "text-[#8a978f]" : "text-[#9a6a00]"}`}>{isSafeFont(spec.tokens.fonts[role]) ? "Installed with PowerPoint" : "May be missing on other computers"}</p>
                </div>
              ))}
              <datalist id="safe-fonts">{SAFE_FONTS.map((font) => <option key={font} value={font} />)}</datalist>
            </div>
            <div className="mt-2"><Toggle label="Use safe fonts in PowerPoint" checked={spec.export.safeFonts} onChange={(value) => edit((draft) => { draft.export.safeFonts = value; })} hint="Replaces fonts that are not installed everywhere with the nearest safe family in the .pptx" /></div>
            <h3 className={`${lab} mt-3`}>Type scale (pt)</h3>
            <div className="grid grid-cols-4 gap-2">
              {([["display", 28, 96], ["title", 20, 60], ["h1", 16, 48], ["h2", 12, 36], ["body", 11, 24], ["small", 9, 18], ["caption", 8, 14]] as const).map(([key, min, max]) => (
                <NumberField key={key} label={key} value={spec.tokens.typeScale[key]} min={min} max={max} onChange={(value) => edit((draft) => { draft.tokens.typeScale[key] = value; }, `scale-${key}`)} />
              ))}
            </div>
            <p className="mt-1 text-[9.5px] font-semibold text-[#8a978f]">Sizes can only stay equal or shrink from display down to caption; the smallest allowed body text is 11 pt.</p>
          </section>

          <section className={card} style={border} aria-label="Spacing and style">
            <h2 className={lab}>Spacing &amp; style</h2>
            {([["margin", "Slide margin", 24, 96], ["gutter", "Gutter", 8, 48], ["radius", "Corner radius", 0, 32]] as const).map(([key, label, min, max]) => (
              <div key={key} className="mb-2">
                <label className={lab} htmlFor={`sp-${key}`}>{label}: {spec.tokens.spacing[key]}</label>
                <input id={`sp-${key}`} type="range" className="w-full" min={min} max={max} value={spec.tokens.spacing[key]} onChange={(event) => edit((draft) => { draft.tokens.spacing[key] = Number(event.target.value); }, `sp-${key}`)} />
              </div>
            ))}
            <div className="grid grid-cols-2 gap-2">
              <SelectField label="Cover style" value={spec.signature.coverStyle} options={COVER_STYLES.map((v) => ({ value: v, label: v }))} onChange={(value) => edit((draft) => { draft.signature.coverStyle = value; })} />
              <SelectField label="Accent usage" value={spec.signature.accentUsage} options={(["rule", "sidebar", "block", "none"] as const).map((v) => ({ value: v, label: v }))} onChange={(value) => edit((draft) => { draft.signature.accentUsage = value; })} />
              <SelectField label="Table style" value={spec.signature.tableStyle} options={(["zebra", "lines", "block"] as const).map((v) => ({ value: v, label: v }))} onChange={(value) => edit((draft) => { draft.signature.tableStyle = value; })} />
              <SelectField label="Heading weight" value={spec.signature.headingWeight} options={([600, 700, 800] as const).map((v) => ({ value: v, label: String(v) }))} onChange={(value) => edit((draft) => { draft.signature.headingWeight = value; })} />
              <SelectField label="Chart style" value={spec.signature.chartStyle} options={(["flat", "outline", "gradient"] as const).map((v) => ({ value: v, label: v }))} onChange={() => undefined} disabled reason="Not rendered by the studio or PowerPoint yet, so it is locked to flat." />
              <SelectField label="Background decoration" value={spec.chrome.decoration} options={DECORATIONS.map((v) => ({ value: v, label: v }))} onChange={(value) => edit((draft) => { draft.chrome.decoration = value; })} />
            </div>
            <div className="mt-2 space-y-1.5">
              <Toggle label="Footer" checked={spec.chrome.footer} onChange={(value) => edit((draft) => { draft.chrome.footer = value; })} />
              <Toggle label="Page numbers" checked={spec.chrome.pageNumbers} onChange={(value) => edit((draft) => { draft.chrome.pageNumbers = value; })} />
              <Toggle label="Rule above the eyebrow" checked={spec.chrome.eyebrowRule} onChange={(value) => edit((draft) => { draft.chrome.eyebrowRule = value; })} />
              <Toggle label="Uppercase eyebrow text" checked={spec.chrome.uppercaseEyebrow} onChange={(value) => edit((draft) => { draft.chrome.uppercaseEyebrow = value; })} />
            </div>
          </section>

          <section className={card} style={border} aria-label="Layout variants">
            <h2 className={lab}>Per-layout variants</h2>
            <p className="mb-2 text-[10px] font-semibold leading-snug text-[#8a978f]">Override a few options for one layout. These change colours, type size, margins and chrome only; they cannot move or add elements.</p>
            <SelectField label="Layout" value={variantLayout} options={LAYOUTS.map((layout) => ({ value: layout.id as LayoutId, label: `${layout.label}${spec.layoutVariants[layout.id as LayoutId] ? " •" : ""}` }))} onChange={(value) => { setVariantLayout(value); const match = EDITOR_SAMPLES.find((entry) => entry.layout === value); if (match) setSampleId(match.id); }} />
            <div className="mt-2 grid grid-cols-2 gap-2">
              <SelectField label="Density" value={variant.density ?? "inherit"} options={[{ value: "inherit", label: "Template default" }, { value: "compact", label: "Compact" }, { value: "regular", label: "Regular" }, { value: "airy", label: "Airy" }]} onChange={(value) => setVariant({ density: value === "inherit" ? undefined : (value as LayoutVariant["density"]) }, "v-density")} />
              <SelectField label="Margin" value={variant.margin ?? "inherit"} options={[{ value: "inherit", label: "Template default" }, { value: "narrow", label: "Narrow (−16)" }, { value: "standard", label: "Standard" }, { value: "wide", label: "Wide (+16)" }]} onChange={(value) => setVariant({ margin: value === "inherit" ? undefined : (value as LayoutVariant["margin"]) }, "v-margin")} />
              <SelectField label="Accent usage" value={variant.accentUsage ?? "inherit"} options={[{ value: "inherit", label: "Template default" }, ...(["rule", "sidebar", "block", "none"] as const).map((v) => ({ value: v as string, label: v }))]} onChange={(value) => setVariant({ accentUsage: value === "inherit" ? undefined : (value as LayoutVariant["accentUsage"]) }, "v-accent")} />
              <SelectField label="Decoration" value={variant.decoration ?? "inherit"} options={[{ value: "inherit", label: "Template default" }, ...DECORATIONS.map((v) => ({ value: v as string, label: v }))]} onChange={(value) => setVariant({ decoration: value === "inherit" ? undefined : (value as LayoutVariant["decoration"]) }, "v-deco")} />
              <SelectField label="Eyebrow rule" value={optionOn(variant.eyebrowRule)} options={[{ value: "inherit", label: "Template default" }, { value: "on", label: "On" }, { value: "off", label: "Off" }]} onChange={(value) => setVariant({ eyebrowRule: boolFrom(value) }, "v-rule")} />
              <SelectField label="Uppercase eyebrow" value={optionOn(variant.uppercaseEyebrow)} options={[{ value: "inherit", label: "Template default" }, { value: "on", label: "On" }, { value: "off", label: "Off" }]} onChange={(value) => setVariant({ uppercaseEyebrow: boolFrom(value) }, "v-upper")} />
              <SelectField label="Cover style" value={variant.coverStyle ?? "inherit"} disabled={variantLayout !== "title"} reason="Only the cover (Title) layout has a cover style." options={[{ value: "inherit", label: "Template default" }, ...COVER_STYLES.map((v) => ({ value: v as string, label: v }))]} onChange={(value) => setVariant({ coverStyle: value === "inherit" ? undefined : (value as LayoutVariant["coverStyle"]) }, "v-cover")} />
              <SelectField label="Table style" value={variant.tableStyle ?? "inherit"} disabled={variantLayout !== "table"} reason="Only the Table layout has a table style." options={[{ value: "inherit", label: "Template default" }, ...(["zebra", "lines", "block"] as const).map((v) => ({ value: v as string, label: v }))]} onChange={(value) => setVariant({ tableStyle: value === "inherit" ? undefined : (value as LayoutVariant["tableStyle"]) }, "v-table")} />
            </div>
            {ignored.length > 0 && <p className="mt-2 text-[10.5px] font-bold text-[#9a6a00]">Ignored on this layout: {ignored.join(", ")}.</p>}
            <button type="button" className="sf-btn sf-btn-secondary mt-2" style={{ padding: "5px 10px", fontSize: 10.5 }} disabled={!spec.layoutVariants[variantLayout]} onClick={() => setVariant(null, "")}>Clear this layout&apos;s variant</button>
          </section>

          <section className={card} style={border} aria-label="PowerPoint export notes">
            <h2 className={lab}>What exports differently in PowerPoint</h2>
            <ul className="space-y-1.5">
              {notes.map((item, index) => (
                <li key={`${item.topic}-${index}`} className={`text-[11px] font-semibold leading-snug ${item.level === "warn" ? "text-[#9a6a00]" : "text-[#4c5a52]"}`}><strong>{item.topic}:</strong> {item.message}</li>
              ))}
              {fontIssues.length === 0 && <li className="text-[11px] font-semibold text-[#1f6b46]">Both fonts are installed with PowerPoint.</li>}
            </ul>
          </section>

          <section className={card} style={border} aria-label="Version history">
            <div className="flex items-center justify-between">
              <h2 className={lab}>Versions</h2>
              <button type="button" className="text-[10px] font-extrabold uppercase text-[#8f000e]" onClick={() => void loadVersions()}>{versions ? "Refresh" : "Show history"}</button>
            </div>
            <label className={lab} htmlFor="tpl-note">Note for the next version</label>
            <input id="tpl-note" className={input} maxLength={120} value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Darker cover" />
            {versions && (
              <ul className="mt-2 space-y-1">
                {versions.map((entry) => (
                  <li key={entry.versionNo} className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                    <span>v{entry.versionNo} · {entry.note || "—"} <span className="text-[#8a978f]">{new Date(entry.createdAt).toLocaleString()}</span></span>
                    {entry.versionNo !== version && <button type="button" className="text-[10px] font-extrabold uppercase text-[#8f000e] disabled:opacity-40" disabled={!entry.valid} onClick={() => void restore(entry.versionNo)}>Restore</button>}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-[9.5px] font-semibold text-[#8a978f]">The newest 20 versions are kept.</p>
          </section>
        </div>

        {/* Live preview: the real SlideCanvas */}
        <div className="lg:sticky lg:top-3 lg:self-start">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Preview slide">
            {EDITOR_SAMPLES.map((entry) => (
              <button key={entry.id} type="button" role="tab" aria-selected={entry.id === sampleId} onClick={() => setSampleId(entry.id)} className={`rounded-full border px-3 py-1 text-[10.5px] font-extrabold uppercase tracking-[0.06em] ${entry.id === sampleId ? "border-[#171e19] bg-[#171e19] text-white" : "bg-white text-[#39463f]"}`} style={entry.id === sampleId ? undefined : border}>{entry.label}</button>
            ))}
          </div>
          <div className="mt-2 overflow-hidden rounded-[20px] border shadow-sm" style={border} aria-label="Slide preview">
            <SlideCanvas slide={{ layout: sample.layout, title: sample.title, eyebrow: sample.content.eyebrow, content: sample.content }} theme={theme} page={1} total={8} deckTitle={meta.name || "Preview"} />
          </div>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {EDITOR_SAMPLES.map((entry) => (
              <button key={entry.id} type="button" onClick={() => setSampleId(entry.id)} aria-label={`Preview ${entry.label}`} className={`overflow-hidden rounded-xl border ${entry.id === sampleId ? "ring-2 ring-[#8f000e]" : ""}`} style={border}>
                <SlideCanvas slide={{ layout: entry.layout, title: entry.title, eyebrow: entry.content.eyebrow, content: entry.content }} theme={theme} page={1} total={8} deckTitle={meta.name || "Preview"} />
              </button>
            ))}
          </div>
          <p className="mt-2 text-[10.5px] font-semibold text-[#8a978f]">This preview uses the same renderer as the studio and presenter mode.</p>
        </div>
      </div>
    </div>
  );
}
