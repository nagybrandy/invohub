import fs from "fs";
import path from "path";

const root = path.join(__dirname, "..", "..");
const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const guard = fs.readFileSync(path.join(root, "scripts", "vercel-build-once.mjs"), "utf8");

// A Vercel build runs the package.json "vercel-build" script twice: once in
// @vercel/node (before it globs includeFiles) and once in the static build,
// which prefers that script over buildCommand (seen in the 2026-12-07 build
// log). So the script itself must be the guard; the real work lives in
// "vercel-build:export".
describe("Vercel build runs the Expo export once per deployment", () => {
  it("vercel-build is the build-once guard", () => {
    expect(pkg.scripts["vercel-build"]).toBe("node scripts/vercel-build-once.mjs");
    expect(vercel.buildCommand).toBe("npm run vercel-build");
  });

  it("the export script does the work and stamps dist last", () => {
    expect(pkg.scripts["vercel-build:export"]).toMatch(/^expo export -p web && /);
    expect(pkg.scripts["vercel-build:export"]).toMatch(/&& node scripts\/write-build-stamp\.mjs$/);
  });

  it("the guard runs the export script, never itself", () => {
    expect(guard).toContain('"vercel-build:export"');
    expect(guard).not.toMatch(/\["run", "vercel-build"\]/);
  });
});

describe("production deploys build locally", () => {
  it("npm run deploy:prod runs the prebuilt deploy script", () => {
    expect(pkg.scripts["deploy:prod"]).toBe("node scripts/deploy-prebuilt.mjs");
    const script = fs.readFileSync(path.join(root, "scripts", "deploy-prebuilt.mjs"), "utf8");
    expect(script).toContain('"deploy", "--prebuilt", "--prod"');
    expect(script).not.toContain('"pull"');
  });
});
