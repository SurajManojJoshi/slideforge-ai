"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/client-api";
import type { ProjectBundle } from "@/lib/repo";
import type { ApplyReport } from "@/lib/template-report";

type UpdatePreview = { current: number; latest: number; upToDate: boolean; report: ApplyReport };

/**
 * Shown in the studio's design panel. A deck that uses a custom template holds its OWN copy (snapshot-on-apply), so editing or
 * deleting the template never changes it. Picking up a newer version is an explicit, previewed action; the last template change
 * can be undone.
 */
export function TemplateStatus({ project, onReload }: { project: ProjectBundle; onReload: (project: ProjectBundle) => void }) {
  const [preview, setPreview] = useState<UpdatePreview | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const call = async <T,>(action: string, key: string): Promise<T | null> => {
    setBusy(key);
    setError(null);
    try {
      return await apiFetch<T>(`/api/projects/${project.id}/template`, { method: "POST", body: JSON.stringify({ action }) });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "That did not work");
      return null;
    } finally {
      setBusy(null);
    }
  };

  const link = `/templates?projectId=${project.id}#my-templates`;
  if (!project.template) {
    return (
      <p className="mb-2 text-[10px] font-semibold text-[#8a978f]">
        This deck uses a built-in design. <a href={link} target="_blank" rel="noreferrer" className="uppercase tracking-wider text-[#ca0013] hover:text-[#ff8a96]">Use one of your templates →</a>
      </p>
    );
  }
  return (
    <div className="mb-2 rounded-lg border p-2" style={{ borderColor: "rgba(202,0,19,0.4)", background: "rgba(202,0,19,0.08)" }} aria-label="Custom template">
      <p className="text-[10.5px] font-extrabold uppercase tracking-[0.06em]">Custom template: {project.template.name} · v{project.template.version}</p>
      <p className="mt-0.5 text-[9.5px] text-[#8a978f]">This deck keeps its own copy. Changes to the template do not affect it until you update.</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={busy !== null}
          className="rounded border px-2 py-1 text-[9.5px] font-bold uppercase tracking-wider"
          style={{ borderColor: "rgba(183,198,194,0.4)" }}
          onClick={async () => {
            const result = await call<UpdatePreview>("update-preview", "check");
            if (result) {
              setPreview(result);
              setMessage(result.upToDate ? "Already on the latest version." : null);
            }
          }}
        >
          {busy === "check" ? "Checking…" : "Check for updates"}
        </button>
        <button
          type="button"
          disabled={busy !== null}
          className="rounded border px-2 py-1 text-[9.5px] font-bold uppercase tracking-wider"
          style={{ borderColor: "rgba(183,198,194,0.4)" }}
          onClick={async () => {
            const result = await call<{ project: ProjectBundle }>("revert", "revert");
            if (result) {
              onReload(result.project);
              setPreview(null);
              setMessage("Reverted to the design this deck had before the last template change.");
            }
          }}
        >
          Undo last template change
        </button>
      </div>
      {preview && !preview.upToDate && (
        <div className="mt-2 text-[10.5px] font-semibold">
          <p>Version {preview.latest} is available (this deck is on {preview.current}).</p>
          <p className="text-[#8a978f]">{preview.report.summary}</p>
          <button
            type="button"
            disabled={busy !== null || preview.report.blocking}
            className="mt-1 rounded bg-[#ca0013] px-2 py-1 text-[9.5px] font-bold uppercase tracking-wider text-white disabled:opacity-50"
            onClick={async () => {
              const result = await call<{ project: ProjectBundle }>("update-latest", "update");
              if (result) {
                onReload(result.project);
                setPreview(null);
                setMessage(`Updated to the latest version. A restorable version was saved first.`);
              }
            }}
          >
            {busy === "update" ? "Updating…" : `Update to v${preview.latest}`}
          </button>
        </div>
      )}
      {message && <p role="status" className="mt-1 text-[10px] font-semibold text-[#8ad4a8]">{message}</p>}
      {error && <p role="alert" className="mt-1 text-[10px] font-semibold text-[#ff8a96]">{error}</p>}
    </div>
  );
}
