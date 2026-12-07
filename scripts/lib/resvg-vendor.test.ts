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

describe("resvgVendorSources", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { resvgVendorSources } = require("./resvg-vendor.cjs");
  let scopeDir: string;
  let extraDir: string;
  beforeEach(() => {
    scopeDir = fs.mkdtempSync(path.join(os.tmpdir(), "resvg-scope-"));
    extraDir = fs.mkdtempSync(path.join(os.tmpdir(), "resvg-extra-"));
    for (const d of ["resvg-js", "resvg-js-darwin-arm64"]) fs.mkdirSync(path.join(scopeDir, d));
    fs.mkdirSync(path.join(extraDir, "resvg-js-linux-x64-gnu"));
  });
  afterEach(() => {
    fs.rmSync(scopeDir, { recursive: true, force: true });
    fs.rmSync(extraDir, { recursive: true, force: true });
  });

  it("without an extra dir, vendors what npm installed here", () => {
    expect(resvgVendorSources(scopeDir)).toEqual([
      { name: "@resvg/resvg-js", src: path.join(scopeDir, "resvg-js") },
      { name: "@resvg/resvg-js-darwin-arm64", src: path.join(scopeDir, "resvg-js-darwin-arm64") },
    ]);
  });

  it("adds platform binaries from the extra dir (a local build for Vercel's Linux runtime)", () => {
    expect(resvgVendorSources(scopeDir, extraDir)).toContainEqual({
      name: "@resvg/resvg-js-linux-x64-gnu",
      src: path.join(extraDir, "resvg-js-linux-x64-gnu"),
    });
  });

  it("fails loudly when the extra dir was requested but is missing", () => {
    expect(() => resvgVendorSources(scopeDir, path.join(extraDir, "nope"))).toThrow(/INVOHUB_EXTRA_RESVG_SCOPE_DIR/);
  });
});
