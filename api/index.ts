// api/index.ts
// Vercel serverless entry — serves exported client assets, then Expo Router SSR/API.
// @ts-nocheck — CommonJS entry; __dirname is provided by the Node runtime.
const fs = require("node:fs");
const path = require("node:path");
const { createRequestHandler } = require("expo-server/adapter/vercel");
const { getDomainRedirect } = require("../lib/domain-routing");
const {
  MARKETING_STATIC_DIR,
  resolveMarketingHtmlPath,
} = require("../lib/marketing/static-site");

// The build output is shipped with this function by vercel.json `includeFiles`
// ("dist/**"). The folder name comes from the environment on purpose: a
// literal path lets Vercel's file tracer (nft) follow it and parse all ~100
// server route bundles, which ran the 8 GB build machine out of memory
// (2026-12-06). Tracing them adds nothing, includeFiles already ships them.
const DIST_DIR = path.join(__dirname, "..", process.env.INVOHUB_DIST_DIR || "dist");
const CLIENT_DIR = path.join(DIST_DIR, "client");
const SERVER_DIR = path.join(DIST_DIR, "server");
const SERVER_B_DIR = path.join(DIST_DIR, "server-b");

const MIME_BY_EXT = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/vnd.microsoft.icon",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".xml": "application/xml; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function resolveClientFile(pathname) {
  try {
    const decoded = decodeURIComponent(pathname.split("?")[0]);
    const relative = decoded.replace(/^\/+/, "");
    const absolute = path.resolve(CLIENT_DIR, relative);
    const clientRoot = `${CLIENT_DIR}${path.sep}`;

    if (absolute !== CLIENT_DIR && !absolute.startsWith(clientRoot)) {
      return null;
    }

    if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
      return null;
    }

    return absolute;
  } catch {
    return null;
  }
}

function serveClientFile(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_BY_EXT[ext] ?? "application/octet-stream";

  res.statusCode = 200;
  res.setHeader("Content-Type", contentType);

  // Marketing files are not content-hashed, so they must stay revalidatable.
  if (filePath.includes(`${path.sep}${MARKETING_STATIC_DIR}${path.sep}`)) {
    res.setHeader("Cache-Control", "public, max-age=300, must-revalidate");
  } else if (ext === ".js" || ext === ".css" || ext === ".woff2" || ext === ".woff") {
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  }

  if (req.method === "HEAD") {
    res.end();
    return;
  }

  fs.createReadStream(filePath).pipe(res);
}

/**
 * The handler for one Vercel function, serving the Expo server build folder
 * dist/<INVOHUB_SERVER_FOLDER>: "server" for api/index, "server-b" for
 * api/index-b (the API route folders scripts/split-server-bundles.mjs moved
 * there). Both paths are fixed top-level constants picked by comparison: a
 * computed folder (function parameter, or env || "server") made the tracer
 * treat the path as a wildcard and pack the whole repo into both functions
 * (470 MB each, 2026-12-10).
 */
function createHandler() {
  const expoHandler = createRequestHandler({
    build: process.env.INVOHUB_SERVER_FOLDER === "server-b" ? SERVER_B_DIR : SERVER_DIR,
  });

  return async (req, res) => {
    const canonicalRedirect = getDomainRedirect(
      req.headers["x-forwarded-host"] ?? req.headers.host,
      req.url ?? "/",
      {
        marketingHost: process.env.MARKETING_HOST ?? "invohub.hu",
        appHost: process.env.APP_HOST ?? "app.invohub.hu",
      },
    );

    if (canonicalRedirect) {
      res.statusCode = 308;
      res.setHeader("Location", canonicalRedirect);
      res.end();
      return;
    }

    if (req.method === "GET" || req.method === "HEAD") {
      // Hand-authored marketing pages win over the app shell; fall through when absent.
      const marketingPath = resolveMarketingHtmlPath(req.url ?? "/");
      if (marketingPath) {
        const marketingFile = resolveClientFile(`/${marketingPath}`);
        if (marketingFile) {
          serveClientFile(req, res, marketingFile);
          return;
        }
      }

      const filePath = resolveClientFile(req.url ?? "/");
      if (filePath) {
        serveClientFile(req, res, filePath);
        return;
      }
    }

    return expoHandler(req, res);
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
