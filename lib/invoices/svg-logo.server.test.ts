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

  it("does not import the addon at module load time", () => {
    const fs = jest.requireActual("fs") as typeof import("fs");
    const src = fs.readFileSync(require.resolve("@/lib/invoices/svg-logo.server"), "utf8");
    expect(src).not.toMatch(/^\s*import\s+\{[^}]*\}\s+from\s+["']@resvg\/resvg-js["']/m);
    expect(src).not.toMatch(/require\(["']@resvg\/resvg-js["']\)/);
  });
});
