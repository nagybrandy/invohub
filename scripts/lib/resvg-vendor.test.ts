import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { RESVG_MAIN_PACKAGE, resvgPackagesToVendor } = require("./resvg-vendor.cjs");

describe("resvgPackagesToVendor", () => {
  let scopeDir: string;
  beforeEach(() => {
    scopeDir = fs.mkdtempSync(path.join(os.tmpdir(), "resvg-scope-"));
  });
  afterEach(() => fs.rmSync(scopeDir, { recursive: true, force: true }));

  it("returns the main package plus every installed platform binary, nothing else", () => {
    for (const d of ["resvg-js", "resvg-js-darwin-arm64", "resvg-js-linux-x64-gnu", "other-pkg"]) {
      fs.mkdirSync(path.join(scopeDir, d));
    }
    fs.writeFileSync(path.join(scopeDir, "resvg-js-stray-file"), "x");
    expect(resvgPackagesToVendor(scopeDir)).toEqual([
      RESVG_MAIN_PACKAGE,
      "@resvg/resvg-js-darwin-arm64",
      "@resvg/resvg-js-linux-x64-gnu",
    ]);
  });

  it("returns only the main package when no platform binary is installed", () => {
    fs.mkdirSync(path.join(scopeDir, "resvg-js"));
    expect(resvgPackagesToVendor(scopeDir)).toEqual([RESVG_MAIN_PACKAGE]);
  });
});
