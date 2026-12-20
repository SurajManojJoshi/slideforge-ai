import { mkdir, writeFile } from "node:fs/promises";
import { runRenderLab } from "../src/lib/render/lab";

async function main() {
  const report = await runRenderLab();
  console.log(`status=${report.status} cases=${report.cases} passed=${report.passed} failed=${report.failed}`);
  console.log(`mean score=${report.meanScore} mean ink=${(report.meanInkCoverage * 100).toFixed(1)}% smallest font=${report.smallestFont}pt overflows=${report.overflows} critical=${report.critical}`);
  console.log("issues by code:", report.byCode);
  await mkdir("samples/renders", { recursive: true });
  for (const sample of report.samples) {
    const name = sample.id.replace(/[^a-z0-9:_-]+/gi, "_").replace(/:/g, "__");
    await writeFile(`samples/renders/${name}.png`, Buffer.from(sample.png, "base64"));
    console.log(`- ${sample.label} score=${sample.score} ink=${(sample.inkCoverage * 100).toFixed(1)}% font=${sample.smallestFont}pt issues=${sample.issues.map((issue) => issue.code).join(",") || "none"}`);
  }
  console.log(`wrote ${report.samples.length} sample render(s) to samples/renders/`);
  process.exit(report.status === "pass" ? 0 : 1);
}
void main();
