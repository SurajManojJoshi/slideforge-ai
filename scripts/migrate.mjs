/**
 * Creates or updates the tables in an external PostgreSQL (DATABASE_URL). Runs first in `npm run build`, so a deploy
 * never goes live without its tables. With DATABASE_URL empty the app keeps its data in local files and migrates them
 * itself (src/db/index.ts): nothing to do here, except on hosts that keep no files, where the build stops and says why.
 */
import { config } from "dotenv";
import pg from "pg";
import { migrate } from "./lib/migrate.mjs";

config({ path: [".env.local", ".env"], quiet: true });
const url = process.env.DATABASE_URL?.trim();

if (url) {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 20_000 });
  try {
    await client.connect();
    const ran = await migrate((sql, params) => client.query(sql, params));
    console.log(`[slideforge] Database ready: ${ran.length ? `ran ${ran.join(", ")}` : "tables are up to date"}.`);
  } catch (error) {
    console.error(`[slideforge] The database in DATABASE_URL could not be prepared: ${error.message || error.code}`);
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => undefined);
  }
} else if (process.env.NETLIFY || process.env.VERCEL) {
  console.error("[slideforge] DATABASE_URL is not set. This host keeps no files, so decks need a PostgreSQL database: add its connection string as DATABASE_URL in the site's environment variables, then deploy again.");
  process.exitCode = 1;
}
