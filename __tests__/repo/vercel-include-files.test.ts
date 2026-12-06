import fs from "fs";
import path from "path";
import { minimatch } from "minimatch";

// Vercel treats `includeFiles` as ONE glob. The old value was a comma list
// ("dist/**, dist/server/vendor/...") that matched nothing, so the function
// only worked because the file tracer happened to follow api/index.ts into
// dist (and that ran the build machine out of memory, 2026-12-06).
const vercel = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "vercel.json"), "utf8"));
const pattern: string = vercel.functions["api/index.ts"].includeFiles;
const ships = (file: string) => minimatch(file, pattern, { dot: true });

describe("vercel.json includeFiles for api/index.ts", () => {
  it("is a single glob (brace list), not a comma-separated string", () => {
    expect(pattern).not.toMatch(/,\s/);
    expect(pattern.startsWith("{") && pattern.endsWith("}")).toBe(true);
  });

  it.each([
    "dist/server/_expo/routes.json",
    "dist/server/_expo/functions/api/health+api.js",
    "dist/server/_expo/functions/api/invoices/[id]/pdf+api.js",
    "dist/server/assets/pdfkit-data/Helvetica.afm",
    "dist/server/assets/pdf-fonts/NotoSans-Regular.ttf",
    "dist/server/vendor/node_modules/@resvg/resvg-js/package.json",
    "dist/server/vendor/node_modules/@resvg/resvg-js-linux-x64-gnu/resvgjs.linux-x64-gnu.node",
    "dist/client/marketing/index.html",
    "dist/client/favicon.ico",
  ])("ships %s", (file) => {
    expect(ships(file)).toBe(true);
  });

  it.each([
    "dist/server/vendor/node_modules/pdfkit/js/pdfkit.js",
    "node_modules/pdfkit/js/pdfkit.js",
  ])("does not ship %s (unused at runtime, keeps the function under the size limit)", (file) => {
    expect(ships(file)).toBe(false);
  });
});
