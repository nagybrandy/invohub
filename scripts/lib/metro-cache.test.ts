import path from "node:path";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { metroCacheStores, METRO_CACHE_DIR } = require("./metro-cache.cjs");

class FakeFileStore {
  constructor(public options: { root: string }) {}
}

describe("metroCacheStores", () => {
  const root = "/project";

  it("puts the Metro cache under node_modules/.cache on Vercel, so the build cache carries it to the next build", () => {
    const stores = metroCacheStores({ VERCEL: "1" }, root, FakeFileStore);
    expect(stores).toHaveLength(1);
    expect(stores[0]).toBeInstanceOf(FakeFileStore);
    expect(stores[0].options.root).toBe(path.join(root, METRO_CACHE_DIR));
    expect(METRO_CACHE_DIR).toBe(path.join("node_modules", ".cache", "metro"));
  });

  it("keeps Metro's default cache everywhere else (local dev, worktrees sharing node_modules)", () => {
    expect(metroCacheStores({}, root, FakeFileStore)).toBeUndefined();
    expect(metroCacheStores({ VERCEL: "" }, root, FakeFileStore)).toBeUndefined();
  });

  it("can be switched on outside Vercel with INVOHUB_PERSIST_METRO_CACHE=1", () => {
    expect(metroCacheStores({ INVOHUB_PERSIST_METRO_CACHE: "1" }, root, FakeFileStore)).toHaveLength(1);
  });
});
