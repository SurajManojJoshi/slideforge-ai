import { handleRouteError, jsonError } from "@/lib/api";
import { getProjectBundle, listVersions, restoreVersion, snapshotProject } from "@/lib/repo";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const project = await getProjectBundle(id);
    if (!project) return jsonError("Project not found", 404);
    return Response.json({ versions: await listVersions(id) });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const body = (await request.json().catch(() => ({}))) as { label?: string; versionId?: string; action?: string };
    const project = await getProjectBundle(id);
    if (!project) return jsonError("Project not found", 404);

    if (body.action === "restore") {
      if (!body.versionId) return jsonError("A versionId is required to restore.", 422);
      await snapshotProject({ projectId: id, label: "Before restore", action: "pre-restore" });
      const restored = await restoreVersion(id, body.versionId);
      const bundle = await getProjectBundle(id);
      return Response.json({ project: bundle, restored, versions: await listVersions(id) });
    }

    if (!project.slides.length) return jsonError("There are no slides to snapshot yet.", 422);
    const version = await snapshotProject({
      projectId: id,
      label: body.label?.trim() || `Manual snapshot · ${project.slides.length} slides`,
      action: "manual",
    });
    return Response.json({ version, versions: await listVersions(id) }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
