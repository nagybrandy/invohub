import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { currentBuildId, writeStamp } = require("./lib/vercel-build-once.cjs");

const buildId = currentBuildId(process.env);
writeStamp(path.resolve(process.cwd(), "dist"), buildId);
console.log(`Stamped dist for build ${buildId ?? "(local, no deployment id)"}`);
