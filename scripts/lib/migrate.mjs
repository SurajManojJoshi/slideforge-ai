import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("../../drizzle/", import.meta.url));

/**
 * Runs the drizzle/*.sql files a PostgreSQL database does not have yet, in journal order, all or nothing.
 * `query(sql, params?)` must always use the same connection. Returns the files that ran. The record table is the one
 * the file-backed mode uses (src/db/index.ts).
 */
export async function migrate(query, dir = DIR) {
  const tags = JSON.parse(readFileSync(path.join(dir, "meta", "_journal.json"), "utf8")).entries.map((entry) => entry.tag);
  const record = (tag) => query("insert into slideforge_migrations (tag) values ($1)", [tag]);
  await query("begin");
  try {
    // Two deploys at once: the second waits here, then finds nothing left to do.
    await query("select pg_advisory_xact_lock(5120407)");
    await query("create table if not exists slideforge_migrations (tag text primary key, applied_at timestamptz not null default now())");
    const applied = new Set((await query("select tag from slideforge_migrations")).rows.map((row) => row.tag));
    if (!applied.size) {
      // Tables made earlier with `drizzle-kit push` have no record. projects.owner_id came with 0003: all up to it is there.
      const pushed = await query("select 1 from information_schema.columns where table_schema = 'public' and table_name = 'projects' and column_name = 'owner_id'");
      if (pushed.rows.length) {
        for (const tag of tags.filter((name) => name <= "0003_visitor_owner")) {
          await record(tag);
          applied.add(tag);
        }
      }
    }
    const missing = tags.filter((tag) => !applied.has(tag));
    for (const tag of missing) {
      await query(readFileSync(path.join(dir, `${tag}.sql`), "utf8"));
      await record(tag);
    }
    await query("commit");
    return missing;
  } catch (error) {
    await query("rollback").catch(() => undefined); // the connection may be gone; the server then rolls back by itself
    throw error;
  }
}
