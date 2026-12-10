// See scripts/lib/split-server-bundles.cjs.
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { splitServerBundles } = require("./lib/split-server-bundles.cjs");

const { moved, bytes } = splitServerBundles(path.resolve(process.cwd(), "dist"));
console.log(`Moved ${moved.length} API route folders (${(bytes / 1048576).toFixed(1)} MB) to dist/server-b: ${moved.join(", ")}`);
