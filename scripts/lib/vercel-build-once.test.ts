import fs from "fs";
import os from "os";
import path from "path";

const {
  currentBuildId,
  distReady,
  readStamp,
  writeStamp,
  shouldSkipBuild,
  STAMP_FILE,
} = require("./vercel-build-once.cjs");

function makeDist(withRoutes = true, withClient = true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vbo-"));
  if (withRoutes) {
    fs.mkdirSync(path.join(dir, "server/_expo"), { recursive: true });
    fs.writeFileSync(path.join(dir, "server/_expo/routes.json"), "{}");
  }
  if (withClient) {
    fs.mkdirSync(path.join(dir, "client/_expo"), { recursive: true });
  }
  return dir;
}

describe("currentBuildId", () => {
  it("prefers VERCEL_DEPLOYMENT_ID, then VERCEL_URL", () => {
    expect(currentBuildId({ VERCEL_DEPLOYMENT_ID: "dpl_1", VERCEL_URL: "x.vercel.app" })).toBe("dpl_1");
    expect(currentBuildId({ VERCEL_URL: "x.vercel.app" })).toBe("x.vercel.app");
  });

  it("is null outside a Vercel deployment", () => {
    expect(currentBuildId({})).toBeNull();
    expect(currentBuildId({ VERCEL_URL: "" })).toBeNull();
  });
});

describe("distReady", () => {
  it("needs both the server routes manifest and the client output", () => {
    expect(distReady(makeDist())).toBe(true);
    expect(distReady(makeDist(false, true))).toBe(false);
    expect(distReady(makeDist(true, false))).toBe(false);
  });
});

describe("stamp round trip", () => {
  it("writes and reads the build id at the dist root (not served, not shipped)", () => {
    const dir = makeDist();
    writeStamp(dir, "dpl_1");
    expect(STAMP_FILE).toBe(".vercel-build-stamp.json");
    expect(fs.existsSync(path.join(dir, STAMP_FILE))).toBe(true);
    expect(readStamp(dir)).toEqual(expect.objectContaining({ buildId: "dpl_1" }));
  });

  it("reads a missing or corrupt stamp as null", () => {
    const dir = makeDist();
    expect(readStamp(dir)).toBeNull();
    fs.writeFileSync(path.join(dir, STAMP_FILE), "{not json");
    expect(readStamp(dir)).toBeNull();
  });
});

describe("shouldSkipBuild", () => {
  it("skips only when this deployment already built a complete dist", () => {
    expect(shouldSkipBuild({ stamp: { buildId: "dpl_1" }, buildId: "dpl_1", ready: true })).toBe(true);
  });

  it.each([
    ["no build id (local run)", { stamp: { buildId: null }, buildId: null, ready: true }],
    ["stamp from another deployment", { stamp: { buildId: "dpl_0" }, buildId: "dpl_1", ready: true }],
    ["no stamp", { stamp: null, buildId: "dpl_1", ready: true }],
    ["incomplete dist", { stamp: { buildId: "dpl_1" }, buildId: "dpl_1", ready: false }],
  ])("builds again: %s", (_label, input) => {
    expect(shouldSkipBuild(input)).toBe(false);
  });
});
