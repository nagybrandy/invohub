// Production deploy without a paid remote build: `vercel build --prod` on this
// machine, check the function, then `vercel deploy --prebuilt --prod`.
//
//   npm run deploy:prod              build + deploy origin/main
//   npm run deploy:prod -- --dry-run build + check only, no upload
//
// Run it from the main checkout (it has the linked .vercel/project.json).
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { prebuiltBuildEnv, withProjectSettings, linuxResvgSpec, inspectFunction, functionProblems, FUNCTIONS } = require(
  "./lib/prebuilt-deploy.cjs",
);

const root = process.cwd();
const dryRun = process.argv.includes("--dry-run");

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.status !== 0) {
    console.error(`\n${cmd} ${args.join(" ")} failed (exit ${r.status})`);
    process.exit(r.status ?? 1);
  }
}
const read = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8" }).trim();
const fail = (msg) => {
  console.error(`\n${msg}`);
  process.exit(1);
};

// 1. Ship exactly what is merged.
run("git", ["fetch", "-q", "origin", "main"]);
const head = read("git", ["rev-parse", "HEAD"]);
if (!dryRun && head !== read("git", ["rev-parse", "origin/main"])) {
  fail("HEAD is not origin/main. Check out and pull main before deploying.");
}

// 2. The function runs on linux-x64; npm on a Mac only installs the darwin
//    resvg binary, so fetch the matching Linux one into a cache.
const resvgPkg = JSON.parse(fs.readFileSync(path.join(root, "node_modules/@resvg/resvg-js/package.json"), "utf8"));
const spec = linuxResvgSpec(resvgPkg);
// realpath: `vercel build` may replace a worktree's node_modules symlink.
const cacheDir = path.join(
  fs.realpathSync(path.join(root, "node_modules")),
  ".cache/invohub-prebuilt",
  spec.replace(/[@/]/g, "_"),
);
const scopeDir = path.join(cacheDir, "@resvg");
const pkgDir = path.join(scopeDir, "resvg-js-linux-x64-gnu");
if (!fs.existsSync(path.join(pkgDir, "package.json"))) {
  fs.mkdirSync(pkgDir, { recursive: true });
  console.log(`Fetching ${spec} from the npm registry`);
  const [{ filename }] = JSON.parse(read("npm", ["pack", spec, "--json", "--pack-destination", cacheDir]));
  run("tar", ["-xzf", path.join(cacheDir, filename), "-C", pkgDir, "--strip-components=1"]);
}

// 3. vercel build needs project settings; write them instead of `vercel pull`
//    (which would put production secrets on disk).
const projectPath = path.join(root, ".vercel/project.json");
if (!fs.existsSync(projectPath)) fail("No .vercel/project.json here. Run this from the linked main checkout.");
const project = JSON.parse(fs.readFileSync(projectPath, "utf8"));
fs.writeFileSync(projectPath, JSON.stringify(withProjectSettings(project)));

// 4. Build.
const buildId = `${head.slice(0, 12)}-${Date.now()}`;
fs.rmSync(path.join(root, ".vercel/output"), { recursive: true, force: true });
const started = Date.now();
run("vercel", ["build", "--prod", "--yes"], {
  env: prebuiltBuildEnv(process.env, { buildId, extraResvgScopeDir: scopeDir }),
});
const buildSeconds = Math.round((Date.now() - started) / 1000);

// 5. Check every function before anything is uploaded.
const problems = [];
for (const fn of FUNCTIONS) {
  const report = inspectFunction(path.join(root, ".vercel/output/functions", fn.dir), root);
  console.log(`${fn.dir}: ${(report.bytes / 1048576).toFixed(1)} MB unzipped, ${report.files.length} files`);
  for (const p of functionProblems(report, fn)) problems.push(`${fn.dir}: ${p}`);
}
console.log(`\nBuilt in ${buildSeconds}s`);
if (problems.length) fail(`Not deploying:\n- ${problems.join("\n- ")}`);
if (dryRun) {
  console.log("Dry run: build checked, nothing uploaded.");
  process.exit(0);
}

// 6. Upload the prebuilt output; Vercel does not build again.
run("vercel", ["deploy", "--prebuilt", "--prod", "--yes"]);
