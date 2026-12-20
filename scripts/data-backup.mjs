#!/usr/bin/env node
// Usage:
//   node scripts/data-backup.mjs backup  [--out ./backups]
//   node scripts/data-backup.mjs restore <backup-folder>
// The data folder is SLIDEFORGE_DATA_DIR or ./.data/slideforge-db. Stop the app before running.
import path from "node:path";
import { createBackup, restoreBackup } from "./lib/data-backup.mjs";

const [command, ...rest] = process.argv.slice(2);
const dataDir = path.resolve(process.env.SLIDEFORGE_DATA_DIR?.trim() || path.join(process.cwd(), ".data", "slideforge-db"));

try {
  if (command === "backup") {
    const outIndex = rest.indexOf("--out");
    const outDir = path.resolve(outIndex >= 0 && rest[outIndex + 1] ? rest[outIndex + 1] : "backups");
    const result = createBackup(dataDir, outDir);
    console.log(`Backup written to ${result.path} (${result.files} files, ${result.bytes} bytes).`);
  } else if (command === "restore" && rest[0]) {
    const result = restoreBackup(path.resolve(rest[0]), dataDir);
    console.log(`Restored ${result.files} files into ${dataDir}.${result.previousKeptAt ? ` Previous data kept at ${result.previousKeptAt}.` : ""}`);
  } else {
    console.error("Usage: node scripts/data-backup.mjs backup [--out DIR] | restore <backup-folder>");
    process.exit(2);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
