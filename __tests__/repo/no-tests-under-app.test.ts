import fs from "fs";
import path from "path";

// Expo Router bundles every file under app/ as a route. A test file there
// breaks `vercel-build` ("Unable to resolve module …test.ts"), so tests for
// app/ routes live under __tests__/ instead.
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

describe("app/ directory", () => {
  it("contains no test files", () => {
    const appDir = path.join(__dirname, "..", "..", "app");
    const offenders = walk(appDir)
      .filter((file) => /\.(test|spec)\.[jt]sx?$/.test(file))
      .map((file) => path.relative(appDir, file));
    expect(offenders).toEqual([]);
  });
});
