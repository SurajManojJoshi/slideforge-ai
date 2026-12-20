import "dotenv/config";
import { desc } from "drizzle-orm";
import { pool, db } from "../src/db";
import { projects } from "../src/db/schema";
import { renderProjectSlides } from "../src/lib/render/visual";

async function main() {
  const [project] = await db.select().from(projects).orderBy(desc(projects.createdAt)).limit(1);
  const { audit, renders } = await renderProjectSlides(project.id);
  console.log(`audit: ${audit.slides} slides · clean ${audit.passed} · issues ${audit.issues} · score ${audit.score}`);
  for (const render of renders.filter((entry) => entry.issues.length)) {
    console.log(`  slide ${render.page} ${render.layout} score ${render.score}`);
    for (const issue of render.issues) console.log(`    ${issue.severity} ${issue.code} — ${issue.message.slice(0, 90)}`);
  }
  console.log(`ink ${(Math.min(...renders.map((r) => r.metrics.inkCoverage)) * 100).toFixed(1)}–${(Math.max(...renders.map((r) => r.metrics.inkCoverage)) * 100).toFixed(1)}% · smallest font ${Math.min(...renders.map((r) => r.metrics.smallestFont))}pt · overflow ${renders.reduce((s, r) => s + r.metrics.overflowCount, 0)}`);
  await pool.end();
}
void main();
