// Backup / restore for the file-backed (PGlite) data folder. Node built-ins only, so it runs without `npm install`.
// IMPORTANT: stop the app first. Only one process may use the folder, and copying it while it is being written can
// produce an inconsistent backup.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const MANIFEST = "slideforge-backup.json";

function walk(dir) {
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const inner = walk(full);
      files += inner.files;
      bytes += inner.bytes;
    } else if (entry.isFile()) {
      files += 1;
      bytes += statSync(full).size;
    }
  }
  return { files, bytes };
}

function stamp(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, "-");
}

/** Copies dataDir into <outDir>/slideforge-<timestamp>/ and writes a manifest. Returns the backup path. */
export function createBackup(dataDir, outDir, now = new Date()) {
  if (!existsSync(dataDir) || !statSync(dataDir).isDirectory()) throw new Error(`Data folder not found: ${dataDir}`);
  const target = path.join(outDir, `slideforge-${stamp(now)}`);
  if (existsSync(target)) throw new Error(`Backup target already exists: ${target}`);
  if (path.resolve(target).startsWith(path.resolve(dataDir) + path.sep)) throw new Error("The backup folder must not be inside the data folder.");
  mkdirSync(target, { recursive: true });
  const dataCopy = path.join(target, "data");
  cpSync(dataDir, dataCopy, { recursive: true });
  const totals = walk(dataCopy);
  writeFileSync(path.join(target, MANIFEST), JSON.stringify({ createdAt: now.toISOString(), source: path.resolve(dataDir), ...totals }, null, 2));
  return { path: target, ...totals };
}

/** Replaces dataDir with the backup's data. The previous folder is kept as <dataDir>.pre-restore-<timestamp>. */
export function restoreBackup(backupDir, dataDir, now = new Date()) {
  const manifestPath = path.join(backupDir, MANIFEST);
  const dataCopy = path.join(backupDir, "data");
  if (!existsSync(manifestPath) || !existsSync(dataCopy)) throw new Error(`Not a SlideForge backup folder: ${backupDir}`);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const actual = walk(dataCopy);
  if (actual.files !== manifest.files || actual.bytes !== manifest.bytes) {
    throw new Error(`Backup is incomplete or modified (expected ${manifest.files} files / ${manifest.bytes} bytes, found ${actual.files} / ${actual.bytes}). Nothing was changed.`);
  }
  let previous = null;
  if (existsSync(dataDir)) {
    previous = `${dataDir}.pre-restore-${stamp(now)}`;
    renameSync(dataDir, previous);
  }
  try {
    mkdirSync(path.dirname(dataDir), { recursive: true });
    cpSync(dataCopy, dataDir, { recursive: true });
  } catch (error) {
    rmSync(dataDir, { recursive: true, force: true });
    if (previous) renameSync(previous, dataDir);
    throw error;
  }
  return { restoredFrom: backupDir, previousKeptAt: previous, ...actual };
}
