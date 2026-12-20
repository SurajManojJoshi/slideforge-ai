"use client";

import { useRef, useState, type ReactNode } from "react";

/** Saves a Blob as a file. */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const downloadText = (text: string, filename: string, type = "text/plain") => downloadBlob(new Blob([text], { type: `${type};charset=utf-8` }), filename);

export const fileSafe = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "slideforge";

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="sf-btn sf-btn-secondary"
      style={{ padding: "8px 14px", fontSize: 12 }}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        });
      }}
    >
      {done ? "Copied ✓" : label}
    </button>
  );
}

export function ToolPanel({ children }: { children: ReactNode }) {
  return (
    <section className="sf-card relative overflow-hidden p-5 sm:p-6">
      <span className="sf-blob" style={{ width: 190, height: 190, top: -70, right: -60 }} />
      <div className="relative">{children}</div>
    </section>
  );
}

export const fieldLabel = "text-[12.5px] font-extrabold text-charcoal";

export type FileOrText = { file: File | null; text: string; tab: "file" | "text" };

/** Upload-or-paste input used by the summarizer and script writer. */
export function FileOrTextInput({
  value,
  onChange,
  accept,
  fileHint,
  textPlaceholder,
  textHint,
}: {
  value: FileOrText;
  onChange: (next: FileOrText) => void;
  accept: string;
  fileHint: string;
  textPlaceholder: string;
  textHint?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div>
      <div className="grid grid-cols-2 gap-1 rounded-[14px] p-1" style={{ background: "rgba(183,198,194,0.22)" }} role="tablist">
        {(["file", "text"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={value.tab === tab}
            onClick={() => onChange({ ...value, tab })}
            className={`rounded-[11px] px-2 py-1.5 text-[12px] font-extrabold transition ${value.tab === tab ? "bg-charcoal text-white" : "text-charcoal hover:bg-white/70"}`}
          >
            {tab === "file" ? "📎 Upload a file" : "✍️ Paste text"}
          </button>
        ))}
      </div>
      {value.tab === "file" ? (
        <>
          <button
            type="button"
            onClick={() => ref.current?.click()}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const dropped = event.dataTransfer.files?.[0];
              if (dropped) onChange({ ...value, file: dropped });
            }}
            className="mt-2 flex w-full flex-col items-center justify-center gap-1 rounded-[18px] px-4 py-7 text-center transition hover:border-charcoal"
            style={{ border: "2px dashed rgba(183,198,194,0.9)", background: value.file ? "rgba(29,122,69,0.05)" : "var(--sf-white)" }}
          >
            <span aria-hidden className="text-[26px] leading-none">{value.file ? "✅" : "📎"}</span>
            <span className="text-[13px] font-extrabold text-charcoal">{value.file ? value.file.name : "Choose a file or drop it here"}</span>
            <span className="text-[11.5px] font-semibold text-[#5c6a63]">{fileHint}</span>
          </button>
          <input ref={ref} type="file" accept={accept} className="hidden" aria-label="Choose a file" onChange={(event) => onChange({ ...value, file: event.target.files?.[0] ?? null })} />
        </>
      ) : (
        <>
          <textarea className="sf-input sf-textarea mt-2" style={{ minHeight: 180 }} value={value.text} onChange={(event) => onChange({ ...value, text: event.target.value })} placeholder={textPlaceholder} aria-label="Text" />
          {textHint && <p className="mt-1 text-[11.5px] font-semibold text-[#5c6a63]">{textHint}</p>}
        </>
      )}
    </div>
  );
}

/** Posts the file (multipart) or the pasted text (JSON) to a tool endpoint. */
export async function postToolInput<T>(url: string, input: FileOrText, fields: Record<string, string>): Promise<T> {
  let response: Response;
  if (input.tab === "file") {
    if (!input.file) throw new Error("Choose a file first.");
    const form = new FormData();
    form.append("file", input.file);
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    response = await fetch(url, { method: "POST", body: form });
  } else {
    if (input.text.trim().length < 20) throw new Error("Paste a little more text first.");
    response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...fields, text: input.text }) });
  }
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error ?? `Request failed (HTTP ${response.status}).`);
  return payload;
}
