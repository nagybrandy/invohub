import fs from "fs";
import path from "path";
import { minimatch } from "minimatch";

// Every Expo API route is its own ~2 MB bundle (each carries the whole auth +
// DB graph). With 134 routes the single api/index function reached 279.8 MB
// unzipped on 2026-12-10, over Vercel's 250 MB limit. So
// scripts/split-server-bundles.mjs moves the SPLIT_API_DIRS bundles to
// dist/server-b, served by a second function (api/index-b).
const { SPLIT_API_DIRS, FUNCTIONS } = require("../../scripts/lib/prebuilt-deploy.cjs");

const root = path.join(__dirname, "..", "..");
const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const main = vercel.functions["api/index.ts"];
const split = vercel.functions["api/index-b.ts"];
const match = (file: string, pattern: string) => minimatch(file, pattern, { dot: true });

function routeTo(url: string): string | undefined {
  for (const { source, destination } of vercel.rewrites) {
    if (new RegExp(`^${source}$`).test(url)) return destination;
  }
  return undefined;
}

describe("API routes split across two Vercel functions", () => {
  it("names the split directories, all of which exist under app/api", () => {
    expect(SPLIT_API_DIRS).toEqual(["admin", "assistant", "bank", "nav", "v1", "webshop", "workspaces"]);
    for (const dir of SPLIT_API_DIRS) expect(fs.existsSync(path.join(root, "app", "api", dir))).toBe(true);
  });

  it("the build moves the bundles after expo export and stripping source maps", () => {
    const steps = pkg.scripts["vercel-build:export"].split("&&").map((s: string) => s.trim());
    const at = steps.indexOf("node scripts/split-server-bundles.mjs");
    expect(at).toBeGreaterThan(steps.indexOf("node scripts/strip-server-sourcemaps.mjs"));
    expect(at).toBeGreaterThan(steps.findIndex((s: string) => s.startsWith("expo export")));
  });

  it("api/index-b.ts serves dist/server-b with the same handler", () => {
    const entry = fs.readFileSync(path.join(root, "api", "index-b.ts"), "utf8");
    expect(entry).toMatch(/process\.env\.INVOHUB_SERVER_FOLDER\s*=\s*["']server-b["']/);
    expect(entry).toMatch(/module\.exports\s*=\s*require\(["']\.\/index["']\)\.createHandler\(\)/);
  });

  it("api/index.ts takes the server folder from the environment, never a parameter the tracer reads as a wildcard", () => {
    const code = fs.readFileSync(path.join(root, "api", "index.ts"), "utf8").replace(/\/\/.*$/gm, "");
    expect(code).toMatch(/function createHandler\(\)/);
    expect(code).toMatch(/const SERVER_DIR = path\.join\(DIST_DIR, "server"\);/);
    expect(code).toMatch(/const SERVER_B_DIR = path\.join\(DIST_DIR, "server-b"\);/);
    expect(code).toMatch(/build:\s*process\.env\.INVOHUB_SERVER_FOLDER === "server-b" \? SERVER_B_DIR : SERVER_DIR/);
  });

  it.each(["api/index.ts", "api/index-b.ts"])("%s includeFiles stays within Vercel's 256-character limit", (fn) => {
    expect(vercel.functions[fn].includeFiles.length).toBeLessThanOrEqual(256);
    expect(vercel.functions[fn].excludeFiles).toBeUndefined();
  });

  it.each(SPLIT_API_DIRS as string[])("/api/%s/* is routed to api/index-b, which ships the moved bundles", (dir) => {
    expect(routeTo(`/api/${dir}/x/123/y`)).toBe("/api/index-b");
    const moved = `dist/server-b/_expo/functions/api/${dir}/x/[id]/y+api.js`;
    expect(match(moved, split.includeFiles)).toBe(true);
    expect(match(moved, main.includeFiles)).toBe(false);
  });

  it.each([
    "/api/workspaces",
    "/api/invoices/abc/pdf",
    "/api/health",
    "/api/cron/recurring-invoices",
    "/api/admin-like",
    "/sitemap.xml",
    "/admin",
    "/bank/import",
  ])("%s stays on api/index", (url) => {
    expect(routeTo(url)).toBe("/api/index");
  });

  it.each([
    "dist/server-b/_expo/routes.json",
    "dist/server-b/+not-found.html",
    "dist/server/assets/pdf-fonts/NotoSans-Regular.ttf",
    "dist/server/vendor/node_modules/@resvg/resvg-js-linux-x64-gnu/resvgjs.linux-x64-gnu.node",
  ])("api/index-b ships %s (manifest, 404, PDF rendering)", (file) => {
    expect(match(file, split.includeFiles)).toBe(true);
  });

  it("api/index-b does not ship the other routes or the client build", () => {
    expect(match("dist/server/_expo/functions/api/invoices/[id]/pdf+api.js", split.includeFiles)).toBe(false);
    expect(match("dist/client/favicon.ico", split.includeFiles)).toBe(false);
  });

  it("deploy:prod checks both built functions against their own server folder", () => {
    expect(FUNCTIONS).toEqual([
      { dir: "api/index.func", serverDir: "dist/server", pages: true },
      { dir: "api/index-b.func", serverDir: "dist/server-b", pages: false },
    ]);
  });
});
