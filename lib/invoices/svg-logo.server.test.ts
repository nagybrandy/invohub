import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadResvg, rasterizeSvgLogo, resetResvgForTests } from "@/lib/invoices/svg-logo.server";

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#123456"/></svg>';

describe("svg-logo.server", () => {
  const original = (process as unknown as { getBuiltinModule?: unknown }).getBuiltinModule;
  afterEach(() => {
    (process as unknown as { getBuiltinModule?: unknown }).getBuiltinModule = original;
    resetResvgForTests();
    jest.restoreAllMocks();
  });

  it("loads the native rasterizer lazily and renders a PNG", () => {
    expect(loadResvg()).not.toBeNull();
    const png = rasterizeSvgLogo(SVG);
    expect(png?.subarray(1, 4).toString()).toBe("PNG");
  });

  it("returns null (monogram fallback) instead of throwing when the addon cannot be loaded", () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    (process as unknown as { getBuiltinModule?: unknown }).getBuiltinModule = () => {
      throw new Error("Cannot find module");
    };
    resetResvgForTests();
    expect(loadResvg()).toBeNull();
    expect(rasterizeSvgLogo(SVG)).toBeNull();
  });

  describe("vendored lookup", () => {
    let tmp: string;
    beforeEach(() => {
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), "resvg-vendor-"));
    });
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

    it("prefers dist/server/vendor/node_modules/@resvg/resvg-js under a search root", () => {
      const dir = path.join(tmp, "dist/server/vendor/node_modules/@resvg/resvg-js");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "package.json"), '{"name":"@resvg/resvg-js","main":"index.js"}');
      fs.writeFileSync(path.join(dir, "index.js"), "class Resvg { static fake = true }; module.exports = { Resvg };");
      resetResvgForTests();
      const Ctor = loadResvg([tmp]) as unknown as { fake?: boolean } | null;
      expect(Ctor?.fake).toBe(true);
    });

    it("falls back to the cwd require when no root has a vendored copy", () => {
      resetResvgForTests();
      const Ctor = loadResvg([tmp]) as unknown as { fake?: boolean } | null;
      expect(Ctor).not.toBeNull();
      expect(Ctor?.fake).toBeUndefined();
    });

    it("returns null without throwing when neither location works", () => {
      jest.spyOn(console, "error").mockImplementation(() => {});
      (process as unknown as { getBuiltinModule?: unknown }).getBuiltinModule = undefined;
      resetResvgForTests();
      expect(() => loadResvg([tmp])).not.toThrow();
      expect(loadResvg([tmp])).toBeNull();
    });
  });

  it("does not import the addon at module load time", () => {
    const fs = jest.requireActual("fs") as typeof import("fs");
    const src = fs.readFileSync(require.resolve("@/lib/invoices/svg-logo.server"), "utf8");
    expect(src).not.toMatch(/^\s*import\s+\{[^}]*\}\s+from\s+["']@resvg\/resvg-js["']/m);
    expect(src).not.toMatch(/require\(["']@resvg\/resvg-js["']\)/);
  });
});
