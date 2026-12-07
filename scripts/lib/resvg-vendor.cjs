// scripts/lib/resvg-vendor.cjs
// Which @resvg packages prepare-server-pdf-deps.mjs must copy into
// dist/server/vendor/node_modules. Kept dependency-free so a jest test can load it.
const fs = require("node:fs");
const path = require("node:path");

const RESVG_MAIN_PACKAGE = "@resvg/resvg-js";
const PLATFORM_PREFIX = "resvg-js-";

/**
 * @param {string} scopeDir the installed `node_modules/@resvg` directory
 * @returns {string[]} package names: the main package, then every installed
 *   `@resvg/resvg-js-<platform>` binary package (npm installs only the ones
 *   matching the build machine's os/cpu, so this is darwin on a Mac and
 *   linux-x64-gnu on Vercel).
 */
function resvgPackagesToVendor(scopeDir) {
  const platforms = fs
    .readdirSync(scopeDir, { withFileTypes: true })
    .filter((e) => (e.isDirectory() || e.isSymbolicLink()) && e.name.startsWith(PLATFORM_PREFIX))
    .map((e) => `@resvg/${e.name}`)
    .sort();
  return [RESVG_MAIN_PACKAGE, ...platforms];
}

/**
 * Where to copy each @resvg package from. `extraScopeDir` (set through
 * INVOHUB_EXTRA_RESVG_SCOPE_DIR by scripts/deploy-prebuilt.mjs) holds platform
 * binaries npm will not install on this machine, e.g. linux-x64-gnu for a
 * production build made on a Mac.
 * @param {string} scopeDir
 * @param {string} [extraScopeDir]
 * @returns {{ name: string, src: string }[]}
 */
function resvgVendorSources(scopeDir, extraScopeDir) {
  const sources = resvgPackagesToVendor(scopeDir).map((name) => ({
    name,
    src: path.join(scopeDir, name.split("/")[1]),
  }));
  if (!extraScopeDir) return sources;
  if (!fs.existsSync(extraScopeDir)) {
    throw new Error(`INVOHUB_EXTRA_RESVG_SCOPE_DIR does not exist: ${extraScopeDir}`);
  }
  for (const name of resvgPackagesToVendor(extraScopeDir).slice(1)) {
    if (sources.some((s) => s.name === name)) continue;
    sources.push({ name, src: path.join(extraScopeDir, name.split("/")[1]) });
  }
  return sources;
}

module.exports = { RESVG_MAIN_PACKAGE, resvgPackagesToVendor, resvgVendorSources };
