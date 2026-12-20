import { handleRouteError, jsonError } from "@/lib/api";
import { getProjectBundle } from "@/lib/repo";
import { projectPassages, searchProject } from "@/lib/context/store";
import { groupBySource } from "@/lib/context/retrieve";
import { ownedParams } from "@/lib/security/visitor";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Ask the project knowledge base. Answering is extractive on purpose: the response quotes the
 * passages that matched and never generates a fact, page number or citation that is not in the store.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const { id } = await ownedParams(params);
    const project = await getProjectBundle(id);
    if (!project) return jsonError("Project not found", 404);
    const body = (await request.json().catch(() => null)) as { question?: string; sourceIds?: string[] } | null;
    const question = body?.question?.trim();
    if (!question) return jsonError("Ask a question about the project sources.", 422);

    const passages = await projectPassages(id, body?.sourceIds);
    if (!passages.length) {
      return Response.json({
        answer: "No sources are attached to this project yet, so there is nothing to quote. Add documents or notes and ask again.",
        citations: [],
        coverage: 0,
      });
    }
    const results = await searchProject(id, question, { sourceIds: body?.sourceIds, limit: 6 });
    const groups = groupBySource(results);
    const citations = groups.map((group) => ({
      source: group.source,
      locators: group.passages.map((passage) => passage.locator).slice(0, 3),
      score: Number(group.score.toFixed(2)),
      quotes: group.passages.slice(0, 2).map((passage) => passage.text.slice(0, 320)),
    }));

    const answer = results.length
      ? `The project sources most relevant to “${question}” are quoted below. ${citations.length} source(s) matched; the strongest match is ${citations[0].source}. Open the quoted passages rather than treating this as a verified answer.`
      : `No passage in the attached sources matches “${question}”. Nothing will be invented to fill the gap — refine the question, add a source, or attach the missing document.`;

    return Response.json({
      answer,
      citations,
      coverage: Number((Math.min(1, results.length / 6) * 100).toFixed(0)),
      note: "Extractive answer: quotes only, no generated facts or citations.",
      documents: project.documents.length,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
