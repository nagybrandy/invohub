// Helpers for scripts/deploy-prebuilt.mjs: build production on this machine
// (`vercel build`) and upload the result (`vercel deploy --prebuilt`), so no
// paid remote build runs. Dependency-free so jest can load it.
const fs = require("node:fs");
const path = require("node:path");

// The value the Vercel production build inlined into the client bundle
// (read from the live entry bundle on 2026-12-07). Public, not a secret.
const PROD_AUTH_BASE_URL = "https://invohub.vercel.app";
const FUNCTION_SIZE_LIMIT_BYTES = 250 * 1024 * 1024;
const LINUX_RESVG = "@resvg/resvg-js-linux-x64-gnu";

// API route directories served by the second function (api/index-b): one
// function with all 134 route bundles was 279.8 MB unzipped on 2026-12-10.
// Each function lists its own route folders in vercel.json includeFiles
// (excludeFiles is ignored by the prebuilt build). Keep in step with
// vercel.json; a test fails when an app/api folder is in neither list.
const SPLIT_API_DIRS = ["admin", "assistant", "bank", "nav", "v1", "webshop", "workspaces"];
const MAIN_API_DIRS = ["account", "analytics", "api-keys", "auth", "billing", "clients", "company", "cron", "dashboard", "dev", "email-templates", "exchange-rates", "import", "invoices", "m2m", "notifications", "partners", "products", "receipts", "reminders", "stripe"];
// Built function directories `vercel build` writes; each is checked before upload.
const FUNCTION_DIRS = ["api/index.func", "api/index-b.func"];

/**
 * Environment for the local production build. Drops every EXPO_PUBLIC_* from
 * the caller and disables .env loading, so dev-only flags in the developer's
 * .env (EXPO_PUBLIC_ALLOW_DEV_SEED, localhost URLs) never reach production.
 */
function prebuiltBuildEnv(baseEnv, { buildId, extraResvgScopeDir }) {
  const env = {};
  for (const [k, v] of Object.entries(baseEnv)) {
    if (!k.startsWith("EXPO_PUBLIC_")) env[k] = v;
  }
  env.EXPO_NO_DOTENV = "1";
  env.EXPO_PUBLIC_AUTH_BASE_URL = PROD_AUTH_BASE_URL;
  env.INVOHUB_BUILD_ID = buildId;
  env.INVOHUB_EXTRA_RESVG_SCOPE_DIR = extraResvgScopeDir;
  return env;
}

/** `vercel build` needs a settings block; without `vercel pull` we write it ourselves. */
function withProjectSettings(project) {
  if (project.settings) return project;
  return {
    ...project,
    settings: {
      framework: null,
      buildCommand: null,
      outputDirectory: null,
      installCommand: null,
      devCommand: null,
      rootDirectory: null,
      nodeVersion: "22.x",
    },
  };
}

function linuxResvgSpec(resvgPackageJson) {
  const version = resvgPackageJson.optionalDependencies?.[LINUX_RESVG];
  if (!version) throw new Error(`@resvg/resvg-js no longer lists ${LINUX_RESVG} as an optional dependency`);
  return `${LINUX_RESVG}@${version}`;
}

function walk(dir, base, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, base, out);
    else out.push(path.relative(base, abs));
  }
}

/** Files and unzipped size of the built function, including filePathMap entries. */
function inspectFunction(funcDir, projectRoot) {
  const config = JSON.parse(fs.readFileSync(path.join(funcDir, ".vc-config.json"), "utf8"));
  const own = [];
  walk(funcDir, funcDir, own);
  const files = new Set();
  let bytes = 0;
  for (const rel of own) {
    if (rel === ".vc-config.json") continue;
    files.add(rel);
    bytes += fs.statSync(path.join(funcDir, rel)).size;
  }
  for (const [rel, src] of Object.entries(config.filePathMap || {})) {
    if (files.has(rel)) continue;
    files.add(rel);
    bytes += fs.statSync(path.resolve(projectRoot, src)).size;
  }
  return { bytes, files: [...files] };
}

function functionProblems({ bytes, files }) {
  const problems = [];
  if (bytes > FUNCTION_SIZE_LIMIT_BYTES) {
    problems.push(`function is ${(bytes / 1048576).toFixed(1)} MB unzipped, over Vercel's 250 MB limit`);
  }
  if (!files.includes("dist/server/_expo/routes.json")) problems.push("dist/server/_expo/routes.json is missing");
  if (!files.some((f) => /^dist\/server\/[^/]+\.html$/.test(f))) problems.push("no rendered dist/server/*.html pages");
  if (!files.some((f) => f.includes(`${LINUX_RESVG}/`) && f.endsWith(".node"))) {
    problems.push(`no ${LINUX_RESVG} .node binary (SVG logos would break on Vercel's Linux runtime)`);
  }
  return problems;
}

module.exports = {
  PROD_AUTH_BASE_URL,
  FUNCTION_SIZE_LIMIT_BYTES,
  LINUX_RESVG,
  SPLIT_API_DIRS,
  MAIN_API_DIRS,
  FUNCTION_DIRS,
  prebuiltBuildEnv,
  withProjectSettings,
  linuxResvgSpec,
  inspectFunction,
  functionProblems,
};
