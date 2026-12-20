import { runDiagnostics } from "../src/lib/diagnostics";

async function main() {
const report = await runDiagnostics();
for (const test of report.tests) {
  const mark = test.status === "passed" ? "PASS" : test.status === "failed" ? "FAIL" : "SKIP";
  console.log(`[${mark}] ${test.id} ${test.name} (${test.durationMs}ms)\n       ${test.detail}`);
}
const counts = report.tests.reduce<Record<string, number>>((acc, test) => {
  acc[test.status] = (acc[test.status] ?? 0) + 1;
  return acc;
}, {});
console.log(`\nGenerator: ${report.generator}\nRenderer: ${report.renderer}`);
console.log(`Summary: ${counts.passed ?? 0} passed, ${counts.failed ?? 0} failed, ${counts.skipped ?? 0} skipped`);
process.exit(counts.failed ? 1 : 0);

}

void main();
