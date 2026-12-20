import { notFound } from "next/navigation";
import type { CapabilityReport } from "@/lib/types";
import { getProjectBundle } from "@/lib/repo";
import { getCapabilities } from "@/lib/capabilities";
import { Studio } from "@/components/studio/Studio";
import { AdFreeZone } from "@/components/ads/AdSense";
import { owns } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

export default async function StudioPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ open?: string }> }) {
  const { id } = await params;
  const { open } = await searchParams;
  let project = null;
  try {
    if (await owns("project", id)) project = await getProjectBundle(id);
  } catch {
    project = null;
  }
  if (!project) notFound();
  let capabilities: CapabilityReport | null = null;
  try {
    capabilities = await getCapabilities();
  } catch {
    capabilities = null;
  }
  return (
    <>
      <AdFreeZone />
      <Studio initialProject={project} capabilities={capabilities} initialOpen={open === "script" ? "script" : null} />
    </>
  );
}
