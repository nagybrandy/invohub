// Where Metro keeps its transform cache during the production build.
// By default Metro writes to the OS temp dir, which Vercel throws away, so
// every deploy re-transformed all ~4000 modules for ~106 route bundles
// (about 7 of an 11-minute build, 2026-12-06). Vercel's build cache restores
// node_modules, so a FileStore under node_modules/.cache/metro survives to the
// next build and only changed files are transformed again.
// Off locally: worktrees share one symlinked node_modules, and dev servers
// should keep Metro's own cache.
const path = require("node:path");

const METRO_CACHE_DIR = path.join("node_modules", ".cache", "metro");

function metroCacheStores(env, projectRoot, FileStore) {
  const enabled = Boolean(env.VERCEL) || env.INVOHUB_PERSIST_METRO_CACHE === "1";
  if (!enabled) return undefined;
  return [new FileStore({ root: path.join(projectRoot, METRO_CACHE_DIR) })];
}

module.exports = { metroCacheStores, METRO_CACHE_DIR };
