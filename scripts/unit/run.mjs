// Cross-version unit test runner. Node < 22.18 cannot load .ts files unless type stripping is enabled by a flag;
// newer Node enables it by default. This picks the right flags so `npm run test:unit` works without manual setup.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 6)) {
  console.error(`Node ${process.versions.node} cannot run the TypeScript unit tests. Use Node 22.6 or newer (22.18+ recommended).`);
  process.exit(1);
}

const stripsByDefault = Boolean(process.features && process.features.typescript);
const args = [];
if (!stripsByDefault) args.push("--experimental-strip-types", "--disable-warning=ExperimentalWarning");
// --import takes a module specifier: on Windows a bare "D:\..." path is read as URL scheme "d:" and rejected.
args.push("--import", pathToFileURL(path.join(here, "register.mjs")).href, "--test");
args.push(...readdirSync(here).filter((f) => f.endsWith(".test.mjs")).sort().map((f) => path.join(here, f)));

const r = spawnSync(process.execPath, args, { stdio: "inherit" });
process.exit(r.status ?? 1);
