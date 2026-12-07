import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { currentBuildId, distReady, readStamp, shouldSkipBuild } = require("./lib/vercel-build-once.cjs");

const distDir = path.resolve(process.cwd(), "dist");
const buildId = currentBuildId(process.env);
const stamp = readStamp(distDir);
const ready = distReady(distDir);

if (shouldSkipBuild({ stamp, buildId, ready })) {
  console.log(`vercel-build already ran in this deployment (${buildId}); reusing dist`);
  process.exit(0);
}

console.log(
  `Running vercel-build:export (stamp ${stamp?.buildId ?? "none"}, deployment ${buildId ?? "none"}, dist ready ${ready})`,
);
const result = spawnSync("npm", ["run", "vercel-build:export"], { stdio: "inherit" });
process.exit(result.status ?? 1);
