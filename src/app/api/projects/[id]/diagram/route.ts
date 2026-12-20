import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { assets, slides } from "@/db/schema";
import { handleRouteError, jsonError } from "@/lib/api";
import { getProjectBundle, logRevision } from "@/lib/repo";
import { sanitizeSvg } from "@/lib/visuals/svg-sanitize";
import { bakeManualLayout, diagramFromContent, diagramToMermaid, layoutDiagram, parseDiagramSource, readDiagram, safeParseDiagram, type DiagramSpec } from "@/lib/visuals/diagram";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Create, parse or regenerate a diagram on a slide. The stored model is the source of truth. */
export async function POST(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const project = await getProjectBundle(id);
    if (!project) return jsonError("Project not found", 404);
    const body = (await request.json().catch(() => null)) as { slideId?: string; source?: string; spec?: unknown; action?: string; svg?: unknown; mermaid?: unknown; title?: unknown } | null;
    if (!body?.slideId) return jsonError("A slideId is required.", 422);
    const [slide] = await db
      .select()
      .from(slides)
      .where(and(eq(slides.projectId, id), eq(slides.id, body.slideId)))
      .limit(1);
    if (!slide) return jsonError("Slide not found", 404);

    // A native diagram replacing an image diagram (or vice versa) must not leave an orphaned SVG asset behind.
    const previous = readDiagram(slide.content.diagram);
    const releasePreviousPicture = async () => {
      if (previous?.render === "image" && previous.imageAssetId) {
        await db.delete(assets).where(and(eq(assets.projectId, id), eq(assets.id, previous.imageAssetId)));
      }
    };

    if (body.action === "image-from-svg") {
      // Image diagram: Mermaid the native parser could not express, rendered in the browser. NOT editable shapes.
      if (typeof body.svg !== "string" || typeof body.mermaid !== "string" || !body.mermaid.trim()) {
        return jsonError("An svg and the Mermaid source it came from are required.", 422);
      }
      if (body.mermaid.length > 4000) return jsonError("The Mermaid source is limited to 4,000 characters.", 413);
      const clean = sanitizeSvg(body.svg);
      if (!clean.ok) return jsonError(clean.reason, 422);
      const svgBuffer = Buffer.from(clean.svg, "utf8");
      const title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 120) : "Mermaid diagram";
      const sha = createHash("sha256").update(svgBuffer).digest("hex").slice(0, 24);
      const [asset] = await db
        .insert(assets)
        .values({
          projectId: id,
          kind: "diagram-svg",
          filename: `diagram-${sha.slice(0, 8)}.svg`,
          mimeType: "image/svg+xml",
          bytes: svgBuffer.byteLength,
          width: Math.round(clean.width),
          height: Math.round(clean.height),
          orientation: clean.width / clean.height > 1.08 ? "landscape" : clean.width / clean.height < 0.92 ? "portrait" : "square",
          origin: "mermaid",
          altText: title,
          sha,
          dataBase64: svgBuffer.toString("base64"),
          sourceText: body.mermaid,
        })
        .returning({ id: assets.id });
      const picture = safeParseDiagram({
        version: 2,
        type: "flowchart",
        title,
        nodes: [],
        edges: [],
        layout: "auto",
        render: "image",
        imageAssetId: asset.id,
        imageUrl: `/api/projects/${id}/assets/${asset.id}`,
        mermaidSource: body.mermaid,
      });
      if (!picture.success) return jsonError(picture.message, 422);
      await releasePreviousPicture();
      const content = { ...slide.content, diagram: picture.data, title: slide.title };
      await db.update(slides).set({ layout: "diagram", content, eyebrow: slide.eyebrow ?? "Diagram", updatedAt: new Date() }).where(eq(slides.id, slide.id));
      await logRevision(id, "diagram", `Mermaid diagram added to “${slide.title}” as a picture (not editable shapes).`);
      const bundle = await getProjectBundle(id);
      return Response.json({
        project: bundle,
        diagram: picture.data,
        native: false,
        removedFromSvg: clean.removed,
        note: "Exported as a picture, not editable shapes. The Mermaid source is kept so it can be regenerated.",
      });
    }

    let spec = null as DiagramSpec | null;
    if (body.action === "from-content") {
      spec = diagramFromContent({
        title: slide.title,
        steps: slide.content.steps?.map((step) => step.title),
        tiers: slide.content.tiers,
        hierarchy: slide.content.hierarchy,
        timeline: slide.content.timeline?.map((item) => ({ period: item.period, title: item.title })),
      });
      if (!spec) return jsonError("This slide's content does not describe a flow, hierarchy, timeline or architecture. Add steps or tiers first, or paste a Mermaid definition.", 422);
    } else if (typeof body.source === "string") {
      spec = parseDiagramSource(body.source);
      if (!spec) return jsonError("That diagram definition could not be parsed. Supported: flowchart/graph with --> edges, sequenceDiagram, timeline, mindmap.", 422);
    } else if (body.action === "update-spec") {
      // Editor save: the DiagramSpec is the single source of truth. Invalid models are rejected, never repaired.
      const parsed = safeParseDiagram(body.spec);
      if (!parsed.success) return jsonError(parsed.message, 422);
      if (parsed.data.render !== "native") return jsonError("update-spec only saves native diagrams.", 422);
      spec = parsed.data;
    } else if (body.action === "to-manual") {
      const existing = readDiagram(slide.content.diagram);
      if (!existing) return jsonError("This slide has no diagram to edit.", 422);
      spec = bakeManualLayout(existing);
    } else {
      const parsed = safeParseDiagram(body.spec);
      if (!parsed.success) return jsonError(parsed.message, 422);
      spec = parsed.data;
    }

    await releasePreviousPicture();
    const layout = layoutDiagram({ spec });
    const content = { ...slide.content, diagram: spec, title: slide.title };
    await db
      .update(slides)
      .set({ layout: "diagram", content, eyebrow: slide.eyebrow ?? "Diagram", updatedAt: new Date() })
      .where(eq(slides.id, slide.id));
    await logRevision(
      id,
      "diagram",
      body.action === "update-spec"
        ? `Diagram on “${slide.title}” edited (${spec.nodes.length} nodes, ${spec.edges.length} connectors, ${spec.layout} layout).`
        : `${spec.type} diagram with ${spec.nodes.length} nodes added to “${slide.title}”.`,
    );
    const bundle = await getProjectBundle(id);
    return Response.json({
      project: bundle,
      diagram: spec,
      layout,
      mermaid: diagramToMermaid(spec),
      native: true,
      note: "Nodes and connectors are exported as native PowerPoint shapes and arrows, so the diagram stays editable.",
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
