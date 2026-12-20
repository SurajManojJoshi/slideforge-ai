import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db";
import { documents, exportsTable, projects } from "../src/db/schema";
import { extractDocument } from "../src/lib/documents/extract";
import { runPipeline } from "../src/lib/pipeline";

const CSV = `Quarter,Workloads,Availability %,Cost per workload (index)
Q1,180,99.2,100
Q2,240,99.4,94
Q3,310,99.5,87
Q4,400,99.6,79`;

const BRIEF = `Platform reliability review\n\nThe estate grew from 180 to 400 managed workloads in four quarters while cost per workload fell by 21 index points.\n\nOwnership is documented for the control plane but not for the workload platform, which creates an escalation gap during incidents.\n\nChange failure rate is measured weekly; rollback rehearsals are not yet mandatory.\n\nSecurity controls are enforced as policy in the delivery pipeline for two of the four paved-road templates.\n\nThe platform team owns reliability for every tier; FinOps reviews cost per workload monthly.`;

async function main() {
  const existing = await db.select().from(projects).where(eq(projects.topic, "Enterprise server infrastructure strategy for the next 18 months"));
  if (existing.length) {
    console.log(`Seed deck already present: ${existing[0].id}`);
  } else {
    const csv = await extractDocument({ filename: "platform-quarters.csv", mimeType: "text/csv", buffer: Buffer.from(CSV, "utf8") });
    const brief = await extractDocument({ filename: "reliability-review.md", mimeType: "text/markdown", buffer: Buffer.from(BRIEF, "utf8") });

    const [project] = await db
      .insert(projects)
      .values({
        title: "Enterprise server infrastructure strategy",
        topic: "Enterprise server infrastructure strategy for the next 18 months",
        audience: "Executive leadership team",
        purpose: "Approve a phased platform investment",
        tone: "executive",
        slideTarget: 12,
        themeId: "executive-business",
        status: "generating",
        stage: "queued",
        engine: "blueprint",
      })
      .returning();

    for (const extracted of [csv, brief]) {
      await db.insert(documents).values({
        projectId: project.id,
        filename: extracted.filename,
        kind: extracted.kind,
        mimeType: extracted.mimeType,
        bytes: extracted.bytes,
        charCount: extracted.charCount,
        pageCount: extracted.pageCount,
        chunkCount: extracted.chunks.length,
        status: "ready",
        ocrUsed: extracted.ocrUsed,
        warnings: extracted.warnings,
        content: extracted.content,
        meta: { ...extracted.meta, chunks: extracted.chunks, numericSeries: extracted.numericSeries },
      });
    }

    const result = await runPipeline({ projectId: project.id, mode: "full" });
    console.log(`Generated sample deck ${project.id}`);
    console.log(`Engine: ${result.engine} · slides: ${result.slideCount} · quality: ${result.qualityScore}/100 · export: ${result.exportId}`);
    console.log(`Integrity: ${JSON.stringify(result.validation.integrity)}`);

    const [exportRow] = await db.select().from(exportsTable).where(eq(exportsTable.id, result.exportId)).limit(1);
    if (exportRow) {
      await mkdir("samples", { recursive: true });
      await writeFile(`samples/${exportRow.filename}`, Buffer.from(exportRow.dataBase64, "base64"));
      console.log(`Sample written to samples/${exportRow.filename} (${Math.round(exportRow.bytes / 1024)} KB)`);
    }
  }

  const [sample] = await db.select().from(projects).where(eq(projects.topic, "Enterprise server infrastructure strategy for the next 18 months")).limit(1);
  console.log(`Studio URL: /studio/${sample.id}`);
  await pool.end();
}

void main().catch(async (error) => {
  console.error(error);
  await pool.end();
  process.exit(1);
});
