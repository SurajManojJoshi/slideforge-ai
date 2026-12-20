import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { migrate } from "../lib/migrate.mjs";

const drizzle = path.join(import.meta.dirname, "..", "..", "drizzle");
const tags = JSON.parse(readFileSync(path.join(drizzle, "meta", "_journal.json"), "utf8")).entries.map((entry) => entry.tag);
/** One in-memory PostgreSQL with the query(sql, params) shape of pg.Client (which accepts several statements at once). */
const database = () => {
  const raw = new PGlite();
  return { raw, query: async (sql, params) => (params ? raw.query(sql, params) : (await raw.exec(sql)).at(-1)) };
};

test("migrate: an empty database gets every table once; a second run changes nothing", async () => {
  const { raw, query } = database();
  assert.deepEqual(await migrate(query), tags);
  await raw.query("insert into projects (title, topic, owner_id) values ('Deck', 'Topic', 'ann')");
  assert.deepEqual(await migrate(query), []);
  assert.equal((await raw.query("select owner_id from projects")).rows[0].owner_id, "ann");
  await raw.close();
});

test("migrate: tables made with drizzle-kit push are adopted, not created again", async () => {
  const { raw, query } = database();
  await migrate(query);
  await raw.exec("drop table slideforge_migrations"); // what a pushed database looks like
  assert.deepEqual(await migrate(query), []);
  assert.equal((await raw.query("select count(*)::int as n from slideforge_migrations")).rows[0].n, tags.length);
  await raw.close();
});

test("migrate: a broken file leaves the database as it was", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "sf-migrate-"));
  cpSync(drizzle, dir, { recursive: true });
  writeFileSync(path.join(dir, `${tags.at(-1)}.sql`), "create table half_done (id int); select no_such_column;");
  const { raw, query } = database();
  await assert.rejects(migrate(query, dir), /no_such_column/);
  assert.equal((await raw.query("select 1 from information_schema.tables where table_schema = 'public'")).rows.length, 0);
  await raw.close();
  rmSync(dir, { recursive: true, force: true });
});
