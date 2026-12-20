import { notFound } from "next/navigation";
import { getProjectBundle } from "@/lib/repo";
import { PresentMode } from "@/components/PresentMode";
import { AdFreeZone } from "@/components/ads/AdSense";
import { owns } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

export default async function PresentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = (await owns("project", id)) ? await getProjectBundle(id).catch(() => null) : null;
  if (!project) notFound();
  return (
    <>
      <AdFreeZone />
      <PresentMode project={project} />
    </>
  );
}
