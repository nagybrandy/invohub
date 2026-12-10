// Deletes the source maps Expo writes next to every server bundle
// (dist/server/_expo/**.js.map). vercel.json ships `dist/**` with the
// api/index.ts function, and with ~100 route bundles the maps alone are
// >200 MB: packaging them ran the Standard build machine (8 GB) out of memory
// (2026-12-06). Nothing reads them at runtime (no --enable-source-maps).
// Vendored node_modules are left untouched.
const fs = require("node:fs");
const path = require("node:path");

function stripServerSourceMaps(serverDir) {
  const result = { files: 0, bytes: 0 };
  if (!fs.existsSync(serverDir)) return result;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules") continue;
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith(".map")) {
        result.bytes += fs.statSync(full).size;
        fs.rmSync(full);
        result.files += 1;
      }
    }
  };
  walk(serverDir);
  return result;
}

module.exports = { stripServerSourceMaps };
