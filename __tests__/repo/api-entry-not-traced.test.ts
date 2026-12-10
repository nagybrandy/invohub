import fs from "fs";
import path from "path";

// vercel.json ships dist/** with api/index.ts through `includeFiles`. If the
// entry names the build folder as a literal path, Vercel's file tracer (nft)
// follows it and parses every server route bundle; on 2026-12-06 that ran the
// 8 GB build machine out of memory. Keep the folder name non-literal.
const entry = fs.readFileSync(path.join(__dirname, "..", "..", "api", "index.ts"), "utf8");

describe("api/index.ts (Vercel function entry)", () => {
  it("does not name the dist folder as a literal path the tracer can follow", () => {
    const code = entry.replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/["'`][^"'`]*dist\/(server|client)/);
    expect(code).not.toMatch(/["'`]\.\.\/dist["'`]/);
  });

  it("ships the server build through includeFiles instead (see vercel-include-files.test.ts)", () => {
    const vercel = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "vercel.json"), "utf8"));
    expect(vercel.functions["api/index.ts"].includeFiles).toContain("dist/server/_expo/routes.json");
  });
});
