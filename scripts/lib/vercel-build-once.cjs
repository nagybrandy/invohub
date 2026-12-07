// A Vercel build runs package.json "vercel-build" twice (@vercel/node before
// it globs includeFiles, then the static build). "vercel-build" is this guard;
// the first run does the export ("vercel-build:export") and stamps dist, the
// second sees the stamp for the same deployment and reuses dist.
// Skips only on a positive match (same deployment id + complete dist); any
// doubt falls back to a full build.
const fs = require("fs");
const path = require("path");

const STAMP_FILE = ".vercel-build-stamp.json";

function currentBuildId(env) {
  return env.INVOHUB_BUILD_ID || env.VERCEL_DEPLOYMENT_ID || env.VERCEL_URL || null;
}

function distReady(distDir) {
  return (
    fs.existsSync(path.join(distDir, "server", "_expo", "routes.json")) &&
    fs.existsSync(path.join(distDir, "client", "_expo"))
  );
}

function readStamp(distDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(distDir, STAMP_FILE), "utf8"));
  } catch {
    return null;
  }
}

function writeStamp(distDir, buildId) {
  fs.writeFileSync(
    path.join(distDir, STAMP_FILE),
    JSON.stringify({ buildId, at: new Date().toISOString() }) + "\n",
  );
}

function shouldSkipBuild({ stamp, buildId, ready }) {
  return Boolean(buildId) && Boolean(stamp) && stamp.buildId === buildId && ready === true;
}

module.exports = { STAMP_FILE, currentBuildId, distReady, readStamp, writeStamp, shouldSkipBuild };
