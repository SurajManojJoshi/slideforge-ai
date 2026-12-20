import { and, asc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { slides } from "@/db/schema";
import { handleRouteError, jsonError, slideContentProblem } from "@/lib/api";
import { getProjectBundle, logRevision } from "@/lib/repo";
import { LAYOUT_MAP } from "@/lib/layouts";
import type { LayoutId, SlideContent } from "@/lib/types";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** A deck holds at most a few dozen slides; this only bounds a hostile request. */
const MAX_BULK_UPDATES = 200;

const PLACEHOLDER: SlideContent = {
  title: "New slide",
  eyebrow: "Draft",
  body: "Describe the point this slide makes, then replace this placeholder.",
  bullets: ["First supporting point", "Second supporting point", "Third supporting point"],
  footnote: "Added manually in the SlideForge editor",
};

export async function GET(_request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const rows = await db.select().from(slides).where(eq(slides.projectId, id)).orderBy(asc(slides.position));
    return Response.json({ slides: rows });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const body = (await request.json().catch(() => ({}))) as {
      action?: "add" | "duplicate";
      layout?: string;
      slideId?: string;
      index?: number;
    };
    const existing = await db.select().from(slides).where(eq(slides.projectId, id)).orderBy(asc(slides.position));
    if (body.action === "duplicate" && body.slideId) {
      const source = existing.find((slide) => slide.id === body.slideId);
      if (!source) return jsonError("Slide not found", 404);
      const insertion = source.position + 1;
      await db.transaction(async (tx) => {
        // One statement shifts every later slide (was one UPDATE per slide); the transaction keeps shift + insert atomic.
        await tx
          .update(slides)
          .set({ position: sql`${slides.position} + 1` })
          .where(and(eq(slides.projectId, id), gte(slides.position, insertion)));
        await tx.insert(slides).values({
          projectId: id,
          position: insertion,
          layout: source.layout,
          title: `${source.title} (copy)`,
          eyebrow: source.eyebrow,
          purpose: source.purpose,
          notes: source.notes,
          content: { ...source.content, title: `${source.content.title} (copy)` },
          sources: source.sources,
          origin: "manual",
        });
      });
      await logRevision(id, "duplicated", `Duplicated slide “${source.title}”.`);
      const bundle = await getProjectBundle(id);
      return Response.json({ project: bundle }, { status: 201 });
    }

    const layout = (body.layout && LAYOUT_MAP[body.layout as LayoutId] ? body.layout : "bullets") as LayoutId;
    const position = existing.length;
    await db.insert(slides).values({
      projectId: id,
      position,
      layout,
      title: PLACEHOLDER.title,
      eyebrow: PLACEHOLDER.eyebrow,
      purpose: LAYOUT_MAP[layout].purpose,
      content: { ...PLACEHOLDER, title: PLACEHOLDER.title },
      sources: [],
      origin: "manual",
    });
    await logRevision(id, "added", `Added a ${LAYOUT_MAP[layout].label} slide.`);
    const bundle = await getProjectBundle(id);
    return Response.json({ project: bundle }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PUT(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const body = (await request.json().catch(() => null)) as { order?: string[] } | null;
    if (!body?.order?.length) return jsonError("A complete slide order is required.", 422);
    const existing = await db.select({ id: slides.id }).from(slides).where(eq(slides.projectId, id));
    const valid = new Set(existing.map((slide) => slide.id));
    const order = body.order;
    // Must be a permutation: every slide exactly once (duplicates like [a, a, b] used to pass the length check).
    if (order.some((slideId) => !valid.has(slideId)) || order.length !== existing.length || new Set(order).size !== order.length) {
      return jsonError("The supplied order does not match the slides in this deck.", 422);
    }
    const now = new Date();
    await db.transaction(async (tx) => {
      for (const [index, slideId] of order.entries()) {
        await tx.update(slides).set({ position: index, updatedAt: now }).where(and(eq(slides.projectId, id), eq(slides.id, slideId)));
      }
    });
    await logRevision(id, "reordered", `Reordered ${body.order.length} slides.`);
    const bundle = await getProjectBundle(id);
    return Response.json({ project: bundle });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const body = (await request.json().catch(() => null)) as {
      updates?: { id: string; title?: string; notes?: string | null; content?: SlideContent; layout?: LayoutId }[];
    } | null;
    if (!Array.isArray(body?.updates) || !body.updates.length) return jsonError("No slide updates supplied.", 422);
    if (body.updates.length > MAX_BULK_UPDATES) return jsonError(`At most ${MAX_BULK_UPDATES} slides can be saved at once.`, 422);
    // Validate everything before writing anything, with the same nested-content rules as the single-slide PATCH.
    // Content identical to what is already stored (undo/redo resends whole slides) is not re-judged, so decks saved
    // before these rules existed can still be undone; anything new or changed is checked.
    const stored = new Map(
      (await db.select({ id: slides.id, content: slides.content }).from(slides).where(eq(slides.projectId, id))).map((row) => [row.id, JSON.stringify(row.content)]),
    );
    for (const update of body.updates) {
      if (!update || typeof update.id !== "string") return jsonError("Each update needs a slide id.", 422);
      if (update.content !== undefined) {
        if (!update.content || typeof update.content !== "object" || Array.isArray(update.content)) return jsonError("Slide content must be an object.", 422);
        if (stored.get(update.id) === JSON.stringify(update.content)) continue;
        const problem = slideContentProblem(update.content as Record<string, unknown>);
        if (problem) return jsonError(problem.message, 422, { path: problem.path, slideId: update.id });
      }
    }
    const updates = body.updates;
    const now = new Date();
    let applied = 0;
    await db.transaction(async (tx) => {
      for (const update of updates) {
        const patch: Record<string, unknown> = { updatedAt: now };
        if (update.title !== undefined) patch.title = update.title;
        if (update.notes !== undefined) patch.notes = update.notes;
        if (update.content !== undefined) {
          patch.content = update.content;
          patch.title = update.title ?? update.content.title;
          patch.eyebrow = update.content.eyebrow ?? null;
        }
        if (update.layout && LAYOUT_MAP[update.layout]) patch.layout = update.layout;
        // Scoped to this project: an id from another deck is ignored instead of being overwritten.
        const written = await tx
          .update(slides)
          .set(patch)
          .where(and(eq(slides.projectId, id), eq(slides.id, update.id)))
          .returning({ id: slides.id });
        applied += written.length;
      }
    });
    await logRevision(id, "edited", `Autosaved ${applied} slide(s).`);
    const bundle = await getProjectBundle(id);
    return Response.json({ project: bundle });
  } catch (error) {
    return handleRouteError(error);
  }
}
