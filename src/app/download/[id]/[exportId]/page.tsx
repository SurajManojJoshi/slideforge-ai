import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getAdSenseConfig } from "@/lib/adsense";
import { getExportSummary, getProjectBundle } from "@/lib/repo";
import { LAYOUT_MAP } from "@/lib/layouts";
import { DownloadPanel } from "@/components/download/DownloadPanel";
import { owns } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

// A utility page: keep it out of search indexes (and therefore out of AdSense's "low-value page" territory).
export const metadata: Metadata = {
  title: "Download your presentation — SlideForge AI",
  robots: { index: false, follow: false },
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function DownloadPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; exportId: string }>;
  searchParams: Promise<{ auto?: string }>;
}) {
  const [{ id, exportId }, query] = await Promise.all([params, searchParams]);
  if (!UUID.test(exportId) || !(await owns("project", id))) notFound();

  const [project, summary] = await Promise.all([
    getProjectBundle(id).catch(() => null),
    getExportSummary(id, exportId).catch(() => null),
  ]);
  if (!project || !summary) notFound();

  const integrity = summary.validation?.integrity;
  const verification = !integrity
    ? { state: "unverified" as const, score: summary.validation?.score ?? null, problems: [] }
    : integrity.ok
      ? { state: "verified" as const, score: summary.validation?.score ?? null, problems: [] }
      : { state: "failed" as const, score: summary.validation?.score ?? null, problems: integrity.problems };

  return (
    <DownloadPanel
      projectId={project.id}
      projectTitle={project.title}
      exportId={summary.id}
      filename={summary.filename}
      bytes={summary.bytes}
      slideCount={summary.slideCount}
      createdAt={summary.createdAt.toISOString()}
      verification={verification}
      slides={project.slides.map((slide) => ({ title: slide.title, layout: LAYOUT_MAP[slide.layout]?.label ?? slide.layout }))}
      autoStart={query.auto === "1"}
      ads={getAdSenseConfig("download")}
    />
  );
}
