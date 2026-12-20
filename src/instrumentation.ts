/**
 * Runs once when the server starts. In file-backed mode (no DATABASE_URL) this creates and migrates the local
 * data folder before the first request is served. With an external PostgreSQL server it does nothing.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { dbReady } = await import("@/db");
  await dbReady().catch((error) => {
    console.error("[slideforge] Storage failed to start:", error instanceof Error ? error.message : error);
  });
}
