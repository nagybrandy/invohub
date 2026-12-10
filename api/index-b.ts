// api/index-b.ts
// Second Vercel function with the same handler as api/index.ts, serving the
// Expo build folder dist/server-b. vercel.json routes
// /api/{admin,assistant,bank,nav,v1,webshop,workspaces}/* here, and
// scripts/split-server-bundles.mjs moves those route bundles into server-b,
// so neither function passes Vercel's 250 MB unzipped limit (one function was
// 279.8 MB on 2026-12-10).
// @ts-nocheck — CommonJS entry, like api/index.ts.
process.env.INVOHUB_SERVER_FOLDER = "server-b";
module.exports = require("./index").createHandler();
