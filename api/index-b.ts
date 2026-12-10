// api/index-b.ts
// Second Vercel function with the same handler as api/index.ts. vercel.json
// routes /api/{admin,assistant,bank,nav,v1,webshop,workspaces}/* here and ships
// only those route bundles with it, so neither function passes Vercel's
// 250 MB unzipped limit (one function was 279.8 MB on 2026-12-10).
// @ts-nocheck — CommonJS entry, like api/index.ts.
module.exports = require("./index");
