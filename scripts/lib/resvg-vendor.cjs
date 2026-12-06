// scripts/lib/resvg-vendor.cjs
// Which @resvg packages prepare-server-pdf-deps.mjs must copy into
// dist/server/vendor/node_modules. Kept dependency-free so a jest test can load it.
const fs = require("node:fs");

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

module.exports = { RESVG_MAIN_PACKAGE, resvgPackagesToVendor };
