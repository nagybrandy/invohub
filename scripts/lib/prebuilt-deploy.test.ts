import fs from "fs";
import os from "os";
import path from "path";

const {
  PROD_AUTH_BASE_URL,
  FUNCTION_SIZE_LIMIT_BYTES,
  prebuiltBuildEnv,
  withProjectSettings,
  linuxResvgSpec,
  inspectFunction,
  functionProblems,
} = require("./prebuilt-deploy.cjs");
const { currentBuildId } = require("./vercel-build-once.cjs");

describe("prebuiltBuildEnv", () => {
  const env = prebuiltBuildEnv(
    { PATH: "/bin", EXPO_PUBLIC_ALLOW_DEV_SEED: "1", EXPO_PUBLIC_AUTH_BASE_URL: "http://localhost:8081" },
    { buildId: "abc123-1", extraResvgScopeDir: "/cache/@resvg" },
  );

  it("never loads the developer's .env into a production bundle", () => {
    expect(env.EXPO_NO_DOTENV).toBe("1");
    expect(env.EXPO_PUBLIC_ALLOW_DEV_SEED).toBeUndefined();
  });

  it("pins the production public auth URL (what the Vercel build inlined)", () => {
    expect(PROD_AUTH_BASE_URL).toBe("https://invohub.vercel.app");
    expect(env.EXPO_PUBLIC_AUTH_BASE_URL).toBe(PROD_AUTH_BASE_URL);
  });

  it("gives both builder steps one build id so the export runs once", () => {
    expect(env.INVOHUB_BUILD_ID).toBe("abc123-1");
    expect(currentBuildId(env)).toBe("abc123-1");
    expect(env.INVOHUB_EXTRA_RESVG_SCOPE_DIR).toBe("/cache/@resvg");
    expect(env.PATH).toBe("/bin");
  });
});

describe("currentBuildId", () => {
  it("prefers an explicit INVOHUB_BUILD_ID over Vercel's ids", () => {
    expect(currentBuildId({ INVOHUB_BUILD_ID: "local", VERCEL_DEPLOYMENT_ID: "dpl_1" })).toBe("local");
  });
});

describe("withProjectSettings", () => {
  it("adds the settings block vercel build needs without vercel pull, keeping the ids", () => {
    const out = withProjectSettings({ projectId: "prj_1", orgId: "team_1" });
    expect(out.projectId).toBe("prj_1");
    expect(out.orgId).toBe("team_1");
    expect(out.settings).toEqual(expect.objectContaining({ framework: null, nodeVersion: "22.x" }));
  });

  it("leaves existing settings alone", () => {
    const settings = { framework: null, nodeVersion: "20.x" };
    expect(withProjectSettings({ projectId: "p", orgId: "o", settings }).settings).toBe(settings);
  });
});

describe("linuxResvgSpec", () => {
  it("pins the exact linux-x64-gnu binary version @resvg/resvg-js expects", () => {
    expect(
      linuxResvgSpec({ optionalDependencies: { "@resvg/resvg-js-linux-x64-gnu": "2.6.2" } }),
    ).toBe("@resvg/resvg-js-linux-x64-gnu@2.6.2");
  });

  it("throws if the package no longer lists it", () => {
    expect(() => linuxResvgSpec({ optionalDependencies: {} })).toThrow(/linux-x64-gnu/);
  });
});

describe("inspectFunction / functionProblems", () => {
  function makeFunc(files: Record<string, number>, mapped: Record<string, number>) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "func-root-"));
    const func = path.join(root, ".vercel/output/functions/api/index.func");
    fs.mkdirSync(func, { recursive: true });
    for (const [rel, size] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(func, rel)), { recursive: true });
      fs.writeFileSync(path.join(func, rel), Buffer.alloc(size));
    }
    const filePathMap: Record<string, string> = {};
    for (const [rel, size] of Object.entries(mapped)) {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), Buffer.alloc(size));
      filePathMap[rel] = rel;
    }
    fs.writeFileSync(path.join(func, ".vc-config.json"), JSON.stringify({ filePathMap }));
    return { root, func };
  }

  const good = {
    "dist/server/_expo/routes.json": 10,
    "dist/server/_expo/functions/api/health+api.js": 10,
    "dist/server/index.html": 10,
    "dist/server/vendor/node_modules/@resvg/resvg-js-linux-x64-gnu/resvgjs.linux-x64-gnu.node": 10,
  };

  it("passes a complete Linux-ready function", () => {
    const { root, func } = makeFunc({ "api/index.js": 5 }, good);
    const report = inspectFunction(func, root);
    expect(report.bytes).toBe(45);
    expect(functionProblems(report)).toEqual([]);
  });

  it("flags a missing Linux resvg binary, routes manifest or rendered pages", () => {
    const { root, func } = makeFunc({ "api/index.js": 5 }, { "dist/client/favicon.ico": 1 });
    const problems = functionProblems(inspectFunction(func, root)).join("\n");
    expect(problems).toMatch(/linux-x64-gnu/);
    expect(problems).toMatch(/routes\.json/);
    expect(problems).toMatch(/html/);
  });

  it("flags a function over Vercel's 250 MB unzipped limit", () => {
    expect(FUNCTION_SIZE_LIMIT_BYTES).toBe(250 * 1024 * 1024);
    const problems = functionProblems({
      bytes: FUNCTION_SIZE_LIMIT_BYTES + 1,
      files: Object.keys(good),
    });
    expect(problems.join("\n")).toMatch(/250 MB/);
  });
});

describe("functionProblems for the split function (api/index-b)", () => {
  const resvg = "dist/server/vendor/node_modules/@resvg/resvg-js-linux-x64-gnu/resvgjs.linux-x64-gnu.node";
  it("checks its own server folder and does not require HTML pages", () => {
    const files = ["dist/server-b/_expo/routes.json", "dist/server-b/_expo/functions/api/v1/x+api.js", resvg];
    expect(functionProblems({ bytes: 1, files }, { serverDir: "dist/server-b", pages: false })).toEqual([]);
  });
  it("reports a missing manifest and missing route bundles", () => {
    expect(functionProblems({ bytes: 1, files: [resvg] }, { serverDir: "dist/server-b", pages: false })).toEqual([
      "dist/server-b/_expo/routes.json is missing",
      "no API route bundles in dist/server-b",
    ]);
  });
});
