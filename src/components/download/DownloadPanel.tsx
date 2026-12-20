"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { AdSlot } from "@/components/ads/AdSense";
import { Icon } from "@/components/icons";
import type { AdSenseConfig } from "@/lib/adsense";

export type DownloadPanelProps = {
  projectId: string;
  projectTitle: string;
  exportId: string;
  filename: string;
  bytes: number;
  slideCount: number;
  createdAt: string;
  verification: { state: "verified" | "unverified" | "failed"; score: number | null; problems: string[] };
  slides: { title: string; layout: string }[];
  autoStart: boolean;
  ads: AdSenseConfig | null;
};

type DownloadState =
  | { phase: "idle" }
  | { phase: "downloading"; received: number; total: number }
  | { phase: "done" }
  | { phase: "error"; message: string };

const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

function formatBytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(2)} MB`;
}

export function DownloadPanel(props: DownloadPanelProps) {
  const { projectId, exportId, filename, bytes, ads, verification, autoStart } = props;
  const href = `/api/projects/${projectId}/export/${exportId}`;
  const [state, setState] = useState<DownloadState>({ phase: "idle" });
  const startedRef = useRef(false);
  const runningRef = useRef(false);

  const startDownload = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setState({ phase: "downloading", received: 0, total: bytes });
    try {
      const response = await fetch(href, { cache: "no-store" });
      if (!response.ok) {
        let message = `The server answered ${response.status}.`;
        try {
          const body = (await response.json()) as { error?: string };
          if (body.error) message = body.error;
        } catch {
          /* non-JSON error body */
        }
        throw new Error(message);
      }
      const total = Number(response.headers.get("content-length")) || bytes;
      const chunks: Uint8Array[] = [];
      let received = 0;
      if (response.body) {
        const reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.byteLength;
            setState({ phase: "downloading", received, total });
          }
        }
      } else {
        const buffer = new Uint8Array(await response.arrayBuffer());
        chunks.push(buffer);
        received = buffer.byteLength;
      }
      // A PPTX is a ZIP: it must start with "PK" and match the size the server declared.
      if (received === 0) throw new Error("The downloaded file was empty.");
      if (total && received !== total) throw new Error(`The download was cut short (${formatBytes(received)} of ${formatBytes(total)}).`);
      const head = chunks[0];
      if (!(head && head[0] === 0x50 && head[1] === 0x4b)) throw new Error("The downloaded file is not a valid PowerPoint archive.");

      const blobParts = chunks.map((chunk) => chunk.slice().buffer as ArrayBuffer);
      const url = URL.createObjectURL(new Blob(blobParts, { type: PPTX_MIME }));
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setState({ phase: "done" });
    } catch (error) {
      setState({ phase: "error", message: error instanceof Error ? error.message : "The download failed." });
    } finally {
      runningRef.current = false;
    }
  }, [href, bytes, filename]);

  // Fresh export → start the download automatically (this is what the editor did before this page existed).
  useEffect(() => {
    if (!autoStart || startedRef.current) return;
    startedRef.current = true;
    void startDownload();
  }, [autoStart, startDownload]);

  const onDownloadClick = (event: MouseEvent<HTMLAnchorElement>) => {
    // Let the browser handle modified clicks (open in new tab, save-as). Otherwise show progress.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    void startDownload();
  };

  const downloading = state.phase === "downloading";
  const percent = state.phase === "downloading" && state.total ? Math.min(100, Math.round((state.received / state.total) * 100)) : 0;
  // Ads appear only for a valid, verified export and never alongside a download error.
  const showAds = Boolean(ads) && verification.state === "verified" && state.phase !== "error";

  return (
    <div className="sf-site cf mx-auto w-full max-w-3xl px-4 pb-10 pt-6 sm:px-6">
      <nav className="mb-6 flex items-center justify-between text-[12px] font-bold">
        <Link href="/" className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-[var(--sf-red)] text-[12px] font-black text-[var(--sf-on-red)]">SF</span>
          <span className="text-[14px] font-black text-[var(--sf-charcoal)]">SlideForge AI</span>
        </Link>
        <div className="flex items-center gap-3">
          <Link href={`/studio/${projectId}`} className="inline-flex items-center gap-1.5 text-[13px] text-[var(--sf-muted)] transition-colors hover:text-[var(--sf-red-text)]">
            Back to editor
          </Link>
        </div>
      </nav>

      <main>
        <section className="rounded-[28px] border border-[var(--sf-border-strong)] bg-[var(--sf-white)] p-6 shadow-[var(--sf-shadow)] sm:p-8">
          <h1 className="text-[26px] font-black leading-tight text-[var(--sf-charcoal)] [overflow-wrap:break-word] sm:text-[30px]">{props.projectTitle}</h1>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[var(--sf-muted)]">
            <span>{props.slideCount} editable slides</span>
            <span>{formatBytes(bytes)}</span>
            {/* Server and browser format dates differently (narrow spaces, time zone); the browser's reading wins. */}
            <span suppressHydrationWarning>Exported {new Date(props.createdAt).toLocaleString()}</span>
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-[11.5px] font-bold">
            {verification.state === "verified" && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sf-good-tint)] px-3 py-1 text-[var(--sf-good)]">
                <Icon name="check" size={14} />
                Ready: the PowerPoint file was checked{verification.score !== null ? `, quality ${verification.score}/100` : ""}
              </span>
            )}
            {verification.state === "unverified" && (
              <span className="rounded-full bg-[var(--sf-fill)] px-3 py-1 text-[var(--sf-text-2)]">Archive check not recorded for this older export</span>
            )}
            {verification.state === "failed" && (
              <span className="rounded-full bg-[var(--sf-red-tint)] px-3 py-1 text-[var(--sf-red-text)]">The file check found problems: export again from the editor</span>
            )}
          </div>
          {verification.state === "failed" && verification.problems.length > 0 && (
            <ul className="mt-3 list-disc pl-5 text-[12px] text-[var(--sf-red-text)]">
              {verification.problems.slice(0, 5).map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <a
              href={href}
              download={filename}
              onClick={onDownloadClick}
              aria-disabled={downloading}
              data-testid="download-button"
              className="inline-flex items-center gap-2 rounded-full bg-[var(--sf-red)] px-6 py-3 text-[14px] font-black text-[var(--sf-on-red)] shadow-[var(--sf-shadow-red)] transition hover:bg-[var(--sf-red-hover)] aria-disabled:opacity-70"
            >
              {downloading ? `Downloading… ${percent}%` : state.phase === "done" ? "Download again" : "Download PPTX"}
            </a>
            <Link
              href={`/present/${projectId}`}
              target="_blank"
              className="rounded-full border border-[var(--sf-border-strong)] px-5 py-3 text-[13px] font-bold text-[var(--sf-charcoal)] transition hover:border-[var(--sf-red)] hover:text-[var(--sf-red-text)]"
            >
              Present
            </Link>
          </div>

          <div aria-live="polite" className="mt-4 min-h-[20px] text-[12.5px]">
            {state.phase === "downloading" && (
              <div>
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent}
                  className="h-2 w-full max-w-md overflow-hidden rounded-full bg-[var(--sf-fill)]"
                >
                  <div className="h-full origin-left bg-[var(--sf-red)] transition-transform motion-reduce:transition-none" style={{ transform: `scaleX(${percent / 100})` }} />
                </div>
                <p className="mt-1 text-[var(--sf-muted)]">
                  {formatBytes(state.received)} of {formatBytes(state.total)}
                </p>
              </div>
            )}
            {state.phase === "done" && <p className="font-bold text-[var(--sf-good)]">Download complete: check your Downloads folder.</p>}
            {state.phase === "error" && (
              <div role="alert" className="rounded-[14px] border border-[var(--sf-red-line)] bg-[var(--sf-red-tint)] p-3 text-[var(--sf-red-text)]">
                <p className="font-bold">{state.message}</p>
                <div className="mt-2 flex flex-wrap gap-3">
                  <button type="button" onClick={() => void startDownload()} className="rounded-full bg-[var(--sf-red)] px-4 py-1.5 text-[12px] font-bold text-[var(--sf-on-red)] hover:bg-[var(--sf-red-hover)]">
                    Retry download
                  </button>
                  <a href={href} download={filename} className="py-1.5 text-[12px] font-bold underline">
                    Use direct link
                  </a>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="mt-8">
          <h2 className="text-[16px] font-black text-[var(--sf-charcoal)]">Inside this presentation</h2>
          <ol className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
            {props.slides.map((slide, index) => (
              <li key={`${index}-${slide.title}`} className="flex min-w-0 items-start gap-3 rounded-[16px] border border-[var(--sf-border-strong)] bg-[var(--sf-white)] px-3 py-2.5">
                <span className="mt-px w-5 shrink-0 text-[13px] font-extrabold tabular-nums text-[var(--sf-muted)]">{index + 1}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-bold text-[var(--sf-charcoal)]">{slide.title}</span>
                  <span className="block text-[11px] text-[var(--sf-muted)]">{slide.layout}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>

        {/* Ads live in their own section, well clear of the download button, and are never required for the download. */}
        {showAds && ads && (
          <section className="mt-14 border-t border-[var(--sf-border-strong)] pt-8" data-testid="ad-section">
            <AdSlot config={ads} />
          </section>
        )}
      </main>

      <footer className="mt-12 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--sf-border-strong)] pt-4 text-[12px] font-bold text-[var(--sf-muted)]">
        <span>SlideForge AI</span>
        <Link href="/privacy" className="hover:text-[var(--sf-red-text)]">
          Privacy &amp; advertising
        </Link>
      </footer>
    </div>
  );
}
