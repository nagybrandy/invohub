import fs from "fs";
import path from "path";

const root = path.join(__dirname, "..", "..");
const vercel = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

// @vercel/node runs the package.json "vercel-build" script before it globs
// includeFiles; the static build then ran it a second time (~3 min wasted).
describe("Vercel build runs the Expo export once per deployment", () => {
  it("static build goes through the build-once guard", () => {
    expect(vercel.buildCommand).toBe("node scripts/vercel-build-once.mjs");
  });

  it("vercel-build stamps dist as its last step", () => {
    expect(pkg.scripts["vercel-build"]).toMatch(/&& node scripts\/write-build-stamp\.mjs$/);
  });
});
