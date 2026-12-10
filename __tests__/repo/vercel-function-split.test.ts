import fs from "fs";
import path from "path";
import { minimatch } from "minimatch";

// Every Expo API route is its own ~2 MB bundle (each carries the whole auth +
// DB graph). With 134 routes the single api/index function reached 279.8 MB
// unzipped on 2026-12-10, over Vercel's 250 MB limit. So the routes are split
// across two functions: api/index-b serves the directories below, api/index
// serves everything else. vercel.json must agree with this list in three places.
const { SPLIT_API_DIRS, MAIN_API_DIRS } = require("../../scripts/lib/prebuilt-deploy.cjs");

const root = path.join(__dirname, "..", "..");
const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
const main = vercel.functions["api/index.ts"];
const split = vercel.functions["api/index-b.ts"];
const match = (file: string, pattern: string) => minimatch(file, pattern, { dot: true });
const shipsMain = (file: string) => match(file, main.includeFiles);
const shipsSplit = (file: string) => match(file, split.includeFiles);

function routeTo(url: string): string | undefined {
  for (const { source, destination } of vercel.rewrites) {
    const re = new RegExp(`^${source.replace(/\(\.\*\)/g, "(.*)")}$`);
    if (re.test(url)) return destination;
  }
  return undefined;
}

describe("API routes split across two Vercel functions", () => {
  it("names the split directories", () => {
    expect(SPLIT_API_DIRS).toEqual(["admin", "assistant", "bank", "nav", "v1", "webshop", "workspaces"]);
  });

  it("every app/api folder ships with exactly one function", () => {
    const dirs = fs
      .readdirSync(path.join(root, "app", "api"), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    expect([...MAIN_API_DIRS, ...SPLIT_API_DIRS].sort()).toEqual(dirs);
    for (const dir of dirs) {
      const file = `dist/server/_expo/functions/api/${dir}/x+api.js`;
      expect([dir, shipsMain(file)]).toEqual([dir, !SPLIT_API_DIRS.includes(dir)]);
      expect([dir, shipsSplit(file)]).toEqual([dir, SPLIT_API_DIRS.includes(dir)]);
    }
  });

  it("api/index uses no excludeFiles (the prebuilt build ignores it)", () => {
    expect(main.excludeFiles).toBeUndefined();
  });

  it("api/index-b.ts re-exports the same handler", () => {
    const entry = fs.readFileSync(path.join(root, "api", "index-b.ts"), "utf8");
    expect(entry).toMatch(/module\.exports\s*=\s*require\(["']\.\/index["']\)/);
  });

  it.each(SPLIT_API_DIRS as string[])("api/%s/** ships with api/index-b only and is routed there", (dir) => {
    const file = `dist/server/_expo/functions/api/${dir}/x/[id]/y+api.js`;
    expect(shipsSplit(file)).toBe(true);
    expect(shipsMain(file)).toBe(false);
    expect(routeTo(`/api/${dir}/x/123/y`)).toBe("/api/index-b");
  });

  it.each([
    ["/api/workspaces", "dist/server/_expo/functions/api/workspaces+api.js"],
    ["/api/invoices/abc/pdf", "dist/server/_expo/functions/api/invoices/[id]/pdf+api.js"],
    ["/api/health", "dist/server/_expo/functions/api/health+api.js"],
    ["/api/cron/recurring-invoices", "dist/server/_expo/functions/api/cron/recurring-invoices+api.js"],
    ["/api/admin-like", "dist/server/_expo/functions/api/admin-like+api.js"],
    ["/sitemap.xml", "dist/server/_expo/functions/sitemap.xml+api.js"],
  ])("%s stays on api/index", (url, file) => {
    expect(routeTo(url)).toBe("/api/index");
    expect(shipsMain(file)).toBe(true);
  });

  it("page routes stay on api/index", () => {
    expect(routeTo("/admin")).toBe("/api/index");
    expect(routeTo("/bank/import")).toBe("/api/index");
  });

  it.each([
    "dist/server/_expo/routes.json",
    "dist/server/index.html",
    "dist/server/assets/pdf-fonts/NotoSans-Regular.ttf",
    "dist/server/vendor/node_modules/@resvg/resvg-js-linux-x64-gnu/resvgjs.linux-x64-gnu.node",
  ])("api/index-b also ships %s (manifest, PDF rendering)", (file) => {
    expect(shipsSplit(file)).toBe(true);
  });

  it("api/index-b does not ship the other routes or the client build", () => {
    expect(shipsSplit("dist/server/_expo/functions/api/invoices/[id]/pdf+api.js")).toBe(false);
    expect(shipsSplit("dist/client/favicon.ico")).toBe(false);
  });
});
