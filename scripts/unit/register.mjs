// Lets Node run pure project modules in tests: resolves the "@/..." alias to src/ and adds the .ts extension.
import { register } from "node:module";
register("./alias-loader.mjs", import.meta.url);
