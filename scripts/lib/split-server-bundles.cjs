// Moves the API route bundles of SPLIT_API_DIRS from dist/server into
// dist/server-b, the build folder of the second Vercel function (api/index-b).
// Every Expo API route is its own ~2 MB bundle; with all 134 in one function
// it was 279.8 MB unzipped on 2026-12-10, over Vercel's 250 MB limit. Moving
// the files (rather than listing folders in vercel.json) keeps both
// includeFiles globs short: Vercel rejects one longer than 256 characters,
// and `vercel build` ignores excludeFiles.
const fs = require("node:fs");
const path = require("node:path");
const { SPLIT_API_DIRS } = require("./prebuilt-deploy.cjs");

const FUNCTIONS_API = path.join("_expo", "functions", "api");
const ROUTES_JSON = path.join("_expo", "routes.json");
const NOT_FOUND_HTML = "+not-found.html";

function dirBytes(dir) {
  let bytes = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    bytes += e.isDirectory() ? dirBytes(p) : fs.statSync(p).size;
  }
  return bytes;
}

/**
 * dist/server/_expo/functions/api/<dir> -> dist/server-b/_expo/functions/api/<dir>
 * for each split dir, plus a copy of routes.json and +not-found.html so the
 * Expo handler in api/index-b can start and answer unknown paths with 404.
 * Idempotent: a dir that was already moved is left as it is.
 */
function splitServerBundles(distDir, dirs = SPLIT_API_DIRS) {
  const serverDir = path.join(distDir, "server");
  const targetDir = path.join(distDir, "server-b");
  const routes = path.join(serverDir, ROUTES_JSON);
  if (!fs.existsSync(routes)) throw new Error(`${routes} is missing: run expo export first`);

  fs.mkdirSync(path.join(targetDir, FUNCTIONS_API), { recursive: true });
  fs.copyFileSync(routes, path.join(targetDir, ROUTES_JSON));
  const notFound = path.join(serverDir, NOT_FOUND_HTML);
  if (fs.existsSync(notFound)) fs.copyFileSync(notFound, path.join(targetDir, NOT_FOUND_HTML));

  const moved = [];
  let bytes = 0;
  for (const dir of dirs) {
    const from = path.join(serverDir, FUNCTIONS_API, dir);
    const to = path.join(targetDir, FUNCTIONS_API, dir);
    if (!fs.existsSync(from)) continue;
    if (fs.existsSync(to)) fs.rmSync(to, { recursive: true, force: true });
    bytes += dirBytes(from);
    fs.renameSync(from, to);
    moved.push(dir);
  }
  return { moved, bytes };
}

module.exports = { splitServerBundles };
