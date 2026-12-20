/**
 * Persists optional Wikipedia research as an ordinary source document of the project (source_type = "web").
 *
 * - Researched once per project: regeneration reuses the stored article instead of calling Wikipedia again.
 * - Visible and removable like any upload (Knowledge panel); once a project has researched, a removed article is not
 *   silently fetched again (settings.researchedAt records that research already happened).
 * - Never blocks generation: every failure returns a reason and the deck is built offline.
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { documents, projects } from "@/db/schema";
import { topicKeywords, type SourceDocument } from "@/lib/generate/evidence";
import { researchTopic, webResearchDisabled, type FetchJson } from "@/lib/generate/research";
import { researchWebPages } from "@/lib/generate/web-pages";
import { recaseFromTitle, researchFallbacks, researchSubjects, respellFromText, understandTopic } from "@/lib/generate/understand";
import { resolveLanguage } from "@/lib/i18n/languages";
import { hashString } from "@/lib/text";
import { commonWords } from "@/lib/generate/common-words";

/** `topic`: the topic with its spelling corrected, when a misspelt subject was found under Wikipedia's suggestion. */
export type ResearchOutcome = { status: "added" | "reused" | "skipped" | "failed"; message: string; title?: string; url?: string; topic?: string };

export async function ensureResearch(input: {
  projectId: string;
  topic: string;
  settings: { research?: boolean; language?: string; researchedAt?: string } & Record<string, unknown>;
  audience?: string;
  purpose?: string;
  fetchJson?: FetchJson;
}): Promise<ResearchOutcome> {
  if (input.settings.research === false) return { status: "skipped", message: "Topic research is switched off for this deck." };
  // A pitch is about the founder's own company: pages found by its name are other companies or competitors' copy.
  if (understandTopic({ topic: input.topic, audience: input.audience, purpose: input.purpose }).kind === "pitch") {
    return { status: "skipped", message: "Web research is off for an investor pitch: pages found by your company's name are usually other companies. Add your own documents (plan, website copy, figures)." };
  }
  if (webResearchDisabled()) return { status: "skipped", message: "Topic research is disabled on this server." };

  const existing = await db
    .select({ id: documents.id, filename: documents.filename, meta: documents.meta })
    .from(documents)
    .where(and(eq(documents.projectId, input.projectId), eq(documents.sourceType, "web")))
    .limit(1);
  if (existing.length) {
    const meta = existing[0].meta as { title?: string; url?: string };
    return { status: "reused", message: `Reused the stored research article “${meta.title ?? existing[0].filename}”.`, title: meta.title, url: meta.url };
  }
  if (input.settings.researchedAt) {
    return { status: "skipped", message: "Research ran before and its article was removed, so it was not fetched again." };
  }

  // Search for the subject only: time frames and audience tails ("for the next 18 months", "for the board") are noise.
  // A comparison looks up both sides, one after the other (Wikipedia asks clients not to burst).
  const subjects = researchSubjects(input.topic).map((subject) =>
    subject
      .replace(/\s+(for|across|over|to)\s+(the\s+)?(next|coming|last|past)\s+\d+\s+(months?|years?|quarters?|weeks?).*$/i, "")
      .replace(/\s+(for|to|with)\s+(the\s+)?(board|leadership|executive team|team|students|teachers|class\s*\d+|grade\s*\d+|high school|beginners|investors)\b.*$/i, "")
      .trim(),
  );
  const language = resolveLanguage(String(input.settings.language ?? "English"))?.code ?? "en";
  const found: { result: NonNullable<Awaited<ReturnType<typeof researchTopic>>["result"]>; reason: string }[] = [];
  let reason = "";
  let transient = false;
  // A school class (class/grade 1–10, pupils, children) reads Simple English Wikipedia first: "Photosynthesis is the
  // process by which plants make their food" opens the deck instead of "photopigment-bearing autotrophic organisms". The
  // full article is still read after it, for depth.
  const school = language === "en" && /\b(class|grade|year|std\.?|standard)\s*(?:[1-9]|10)\b|\b(pupils?|kids?|children|primary|elementary|middle school|ks[1-3])\b/i.test(input.audience ?? "");
  if (school && subjects.length === 1) {
    const simple = await researchTopic({ query: subjects[0], keywords: topicKeywords(subjects[0]), language: "simple", fetchJson: input.fetchJson });
    if (simple.result) found.push({ result: simple.result, reason: simple.reason });
  }
  for (const subject of subjects) {
    const outcome = await researchTopic({ query: subject, keywords: topicKeywords(subject), language, fetchJson: input.fetchJson });
    reason = outcome.reason;
    transient ||= Boolean(outcome.transient);
    if (outcome.result && !found.some((entry) => entry.result.url === outcome.result!.url)) found.push({ result: outcome.result, reason: outcome.reason });
  }
  // Nothing for the full subject: try it shorter, one look-up at a time, and stop at the first article.
  const fromFullSubject = found.length > 0;
  if (!found.length && !transient && subjects.length === 1) {
    for (const alternative of researchFallbacks(subjects[0])) {
      const outcome = await researchTopic({ query: alternative, keywords: topicKeywords(alternative), language, fetchJson: input.fetchJson });
      transient ||= Boolean(outcome.transient);
      if (outcome.result) {
        found.push({ result: outcome.result, reason: outcome.reason });
        break;
      }
      if (outcome.transient) break;
    }
  }
  // Beyond Wikipedia (no API key): the pages the articles cite and the web's top results, robots.txt honoured.
  const subjectText = subjects.join(" ");
  const web = input.fetchJson
    ? { documents: [], reason: "" } // tests stub Wikipedia only: stay offline
    : await researchWebPages({ query: subjectText, keywords: topicKeywords(subjectText), citedUrls: found.flatMap((entry) => entry.result.citedUrls ?? []), language }).catch(() => ({ documents: [], reason: "" }));

  // A misspelt topic found under Wikipedia's suggested spelling: the deck uses the corrected words from here on.
  const spelling = subjects.length === 1 && fromFullSubject ? found[0]?.result.spelling : undefined;
  let topic: string | undefined;
  // Else a space typed off ("Mango i sking of the fruits"), fixed from common English words and the pages found, so it
  // works offline too. Wikipedia is asked again with the corrected subject when the typo found nothing there.
  const respelled = spelling || language !== "en" ? input.topic : respellFromText(input.topic, [...found.map((entry) => entry.result.document.content), ...web.documents.map((document) => document.content)].join("\n"), commonWords());
  if (respelled !== input.topic) {
    topic = respelled;
    if (!found.length && !transient) {
      const subject = researchSubjects(respelled)[0];
      const outcome = await researchTopic({ query: subject, keywords: topicKeywords(subject), language, fetchJson: input.fetchJson });
      if (outcome.result) found.push({ result: outcome.result, reason: outcome.reason });
    }
  }

  // Nothing found (or a timeout) is not "research done": researchedAt stays unset, so the next step looks again. A miss
  // is cached for an hour by researchTopic, so that costs no extra request. A corrected spelling is kept all the same.
  if (!found.length && !web.documents.length) {
    if (topic) await db.update(projects).set({ topic, title: topic.slice(0, 140) }).where(eq(projects.id, input.projectId));
    return { status: "failed", message: [reason, topic ? `Spelling corrected to “${topic}”.` : ""].filter(Boolean).join(" "), ...(topic ? { topic } : {}) };
  }
  if (spelling) {
    const fixed = recaseFromTitle(spelling, found[0].result.title);
    const corrected = `${fixed.charAt(0).toUpperCase()}${fixed.slice(1)}`;
    const at = input.topic.toLowerCase().indexOf(subjects[0].toLowerCase());
    topic = at >= 0 ? `${input.topic.slice(0, at)}${corrected}${input.topic.slice(at + subjects[0].length)}`.trim() : corrected;
    if (at === 0) topic = `${topic.charAt(0).toUpperCase()}${topic.slice(1)}`;
  }
  const researchedAt = new Date().toISOString();
  await db
    .update(projects)
    .set({ settings: { ...input.settings, researchedAt } as never, ...(topic ? { topic, title: topic.slice(0, 140) } : {}) })
    .where(eq(projects.id, input.projectId));

  for (const { result } of found) await storeArticle(input.projectId, result.document);
  for (const document of web.documents) await storeArticle(input.projectId, document);
  const titles = found.map((entry) => entry.result.title);
  const wiki = !found.length ? "" : found.length > 1 ? `Researched Wikipedia: ${titles.map((title) => `“${title}”`).join(" and ")}.` : found[0].reason;
  return {
    status: "added",
    message: [wiki, web.reason, topic ? `Spelling corrected to “${topic}”.` : ""].filter(Boolean).join(" "),
    title: [...titles, ...web.documents.map((document) => document.filename)].join(" · "),
    url: found[0]?.result.url ?? String(web.documents[0]?.meta?.url ?? ""),
    ...(topic ? { topic } : {}),
  };
}

async function storeArticle(projectId: string, document: SourceDocument) {
  await db.insert(documents).values({
    projectId,
    filename: document.filename,
    kind: "web",
    mimeType: "text/plain",
    bytes: Buffer.byteLength(document.content, "utf8"),
    charCount: document.content.length,
    pageCount: null,
    chunkCount: document.chunks.length,
    status: "ready",
    sourceType: "web",
    contentHash: hashString(document.content),
    warnings: [],
    content: document.content,
    meta: { ...document.meta, chunks: document.chunks, numericSeries: [] },
  });
}
