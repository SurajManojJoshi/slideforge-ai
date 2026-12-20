import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createBackup, restoreBackup } from "../lib/data-backup.mjs";

function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), "sf-backup-"));
  const data = path.join(root, "db");
  mkdirSync(path.join(data, "base", "1"), { recursive: true });
  writeFileSync(path.join(data, "PG_VERSION"), "17");
  writeFileSync(path.join(data, "base", "1", "rel"), "deck-v1");
  return { root, data };
}

test("backup then restore round-trips and keeps the previous folder", () => {
  const { root, data } = fixture();
  const backup = createBackup(data, path.join(root, "backups"), new Date("2026-10-31T10:00:00Z"));
  assert.equal(backup.files, 2);
  writeFileSync(path.join(data, "base", "1", "rel"), "deck-v2-corrupted");
  const restored = restoreBackup(backup.path, data, new Date("2026-10-31T11:00:00Z"));
  assert.equal(readFileSync(path.join(data, "base", "1", "rel"), "utf8"), "deck-v1");
  assert.ok(restored.previousKeptAt && existsSync(restored.previousKeptAt));
  assert.equal(readFileSync(path.join(restored.previousKeptAt, "base", "1", "rel"), "utf8"), "deck-v2-corrupted");
  rmSync(root, { recursive: true, force: true });
});

test("a tampered backup is refused and live data is untouched", () => {
  const { root, data } = fixture();
  const backup = createBackup(data, path.join(root, "backups"));
  writeFileSync(path.join(backup.path, "data", "PG_VERSION"), "99999");
  assert.throws(() => restoreBackup(backup.path, data), /incomplete or modified/);
  assert.equal(readFileSync(path.join(data, "PG_VERSION"), "utf8"), "17");
  assert.deepEqual(readdirSync(root).filter((n) => n.includes("pre-restore")), []);
  rmSync(root, { recursive: true, force: true });
});

test("guards: missing data folder, backup inside data folder, non-backup folder", () => {
  const { root, data } = fixture();
  assert.throws(() => createBackup(path.join(root, "nope"), root), /not found/);
  assert.throws(() => createBackup(data, path.join(data, "backups")), /must not be inside/);
  assert.throws(() => restoreBackup(root, data), /Not a SlideForge backup/);
  rmSync(root, { recursive: true, force: true });
});
