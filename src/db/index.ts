import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzleNodePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { Pool } from "pg";

/**
 * Storage modes (the rest of the app is identical in both; every query and migration is unchanged):
 *
 *  1. DATABASE_URL set   -> a normal PostgreSQL server, exactly as before.
 *  2. DATABASE_URL empty -> nothing to install or configure: data is kept as plain files in a local folder
 *     (SLIDEFORGE_DATA_DIR, default ./.data/slideforge-db) by an in-process engine (PGlite), and the
 *     bundled migrations are applied automatically on first use.
 *
 * Nothing connects at import time, so unrelated pages and build steps never touch storage.
 */

type AppDb = ReturnType<typeof createPgDb>;

type Embedded = {
  raw: PGlite;
  db: AppDb;
  ready: Promise<void>;
};

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
  // One engine per process: two instances over the same folder would corrupt it, and dev reloads re-run this module.
  __slideforgeEmbedded?: Embedded;
};

let poolInstance: Pool | undefined;
let dbInstance: AppDb | undefined;
let embeddedPoolInstance: Pool | undefined;

export function usingExternalPostgres(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function dataDirectory(): string {
  return process.env.SLIDEFORGE_DATA_DIR?.trim() || path.join(process.cwd(), ".data", "slideforge-db");
}

/* ------------------------------ external PostgreSQL ------------------------------ */

function getPool(): Pool {
  if (poolInstance) return poolInstance;
  poolInstance = globalForDb.__arenaNextJsPostgresqlPool;
  if (!poolInstance) {
    poolInstance = new Pool({ connectionString: process.env.DATABASE_URL });
    // Hosted databases close idle connections when they sleep. Without a listener that error would end the process; the
    // pool drops the connection itself and opens a new one for the next query.
    poolInstance.on("error", (error) => console.warn("[slideforge] An idle database connection was closed:", error.message));
  }
  if (process.env.NODE_ENV !== "production") {
    globalForDb.__arenaNextJsPostgresqlPool = poolInstance;
  }
  return poolInstance;
}

function createPgDb() {
  return drizzleNodePg(getPool());
}

/* ------------------------------ file-backed engine ------------------------------ */

/** Applies drizzle/*.sql in journal order, remembering what ran in the data folder itself. */
async function applyMigrations(raw: PGlite): Promise<void> {
  await raw.waitReady;
  const dir = path.join(process.cwd(), "drizzle");
  const journal = JSON.parse(readFileSync(path.join(dir, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };

  await raw.exec("create table if not exists slideforge_migrations (tag text primary key, applied_at timestamptz not null default now())");
  const done = await raw.query<{ tag: string }>("select tag from slideforge_migrations");
  const applied = new Set(done.rows.map((row) => row.tag));

  for (const { tag } of journal.entries) {
    if (applied.has(tag)) continue;
    const statements = readFileSync(path.join(dir, `${tag}.sql`), "utf8");
    await raw.transaction(async (tx) => {
      await tx.exec(statements);
      await tx.query("insert into slideforge_migrations (tag) values ($1)", [tag]);
    });
  }
}

/** Every call made through the app waits until the folder is migrated; the migration itself uses `raw` directly. */
function gated(raw: PGlite, ready: Promise<void>): PGlite {
  return new Proxy(raw, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (typeof value !== "function") return value;
      return async (...args: unknown[]) => {
        await ready;
        return value.apply(target, args);
      };
    },
  });
}

function getEmbedded(): Embedded {
  const existing = globalForDb.__slideforgeEmbedded;
  if (existing) return existing;

  const dir = dataDirectory();
  mkdirSync(dir, { recursive: true });
  const raw = new PGlite(dir);
  const ready = applyMigrations(raw);
  ready.catch((error) => console.error("[slideforge] Could not prepare the local data folder:", error));

  const embedded: Embedded = {
    raw,
    ready,
    db: drizzlePglite({ client: gated(raw, ready) }) as unknown as AppDb,
  };
  globalForDb.__slideforgeEmbedded = embedded;
  return embedded;
}

/** Small stand-in for the parts of pg.Pool that this project uses (connect/query/end). */
function getEmbeddedPool(): Pool {
  if (embeddedPoolInstance) return embeddedPoolInstance;
  const shim = {
    async connect() {
      const embedded = getEmbedded();
      await embedded.ready;
      return {
        query: (text: string, params?: unknown[]) => embedded.raw.query(text, params),
        release() {},
      };
    },
    async query(text: string, params?: unknown[]) {
      const embedded = getEmbedded();
      await embedded.ready;
      return embedded.raw.query(text, params);
    },
    async end() {
      const embedded = globalForDb.__slideforgeEmbedded;
      if (!embedded) return;
      await embedded.ready.catch(() => undefined);
      await embedded.raw.close();
      globalForDb.__slideforgeEmbedded = undefined;
      embeddedPoolInstance = undefined;
    },
  };
  embeddedPoolInstance = shim as unknown as Pool;
  return embeddedPoolInstance;
}

/* ------------------------------ lazy public exports ------------------------------ */

function resolvePool(): Pool {
  return usingExternalPostgres() ? getPool() : getEmbeddedPool();
}

function resolveDb(): AppDb {
  if (usingExternalPostgres()) return (dbInstance ??= createPgDb());
  return getEmbedded().db;
}

/** Resolves once storage is usable (folder created and migrated). Used at server start and by scripts. */
export async function dbReady(): Promise<void> {
  if (usingExternalPostgres()) return;
  await getEmbedded().ready;
}

/** Defers resolving the real object until a property is accessed; behaviour afterwards is identical. */
function lazy<T extends object>(resolve: () => T): T {
  return new Proxy({} as T, {
    get(_target, prop) {
      // Never let promise-resolution / inspection probes trigger storage start-up.
      if (prop === "then" || typeof prop === "symbol") return undefined;
      const real = resolve();
      const value = Reflect.get(real, prop, real);
      return typeof value === "function" ? value.bind(real) : value;
    },
    has(_target, prop) {
      return Reflect.has(resolve(), prop);
    },
  });
}

export const pool: Pool = lazy(resolvePool);
export const db: AppDb = lazy(resolveDb);
