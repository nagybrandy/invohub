import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { stripServerSourceMaps } = require("./strip-server-sourcemaps.cjs");

describe("stripServerSourceMaps", () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "strip-maps-"));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  function write(rel: string, content = "x") {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }

  it("deletes every .map file under the server output, in nested folders too, and keeps the bundles", () => {
    write("_expo/functions/api/invoices+api.js", "code");
    write("_expo/functions/api/invoices+api.js.map", "1234567890");
    write("_expo/functions/api/assistant/chat+api.js.map", "12345");
    write("_expo/server/render.js.map", "1");
    write("assets/pdf-fonts/NotoSans-Regular.ttf", "font");

    const result = stripServerSourceMaps(root);

    expect(result).toEqual({ files: 3, bytes: 16 });
    expect(fs.existsSync(path.join(root, "_expo/functions/api/invoices+api.js"))).toBe(true);
    expect(fs.existsSync(path.join(root, "assets/pdf-fonts/NotoSans-Regular.ttf"))).toBe(true);
    expect(fs.existsSync(path.join(root, "_expo/functions/api/invoices+api.js.map"))).toBe(false);
    expect(fs.existsSync(path.join(root, "_expo/functions/api/assistant/chat+api.js.map"))).toBe(false);
  });

  it("leaves vendored node_modules alone", () => {
    write("vendor/node_modules/pdfkit/js/pdfkit.js.map", "keep");
    expect(stripServerSourceMaps(root)).toEqual({ files: 0, bytes: 0 });
    expect(fs.existsSync(path.join(root, "vendor/node_modules/pdfkit/js/pdfkit.js.map"))).toBe(true);
  });

  it("does nothing when the folder is missing", () => {
    expect(stripServerSourceMaps(path.join(root, "nope"))).toEqual({ files: 0, bytes: 0 });
  });
});

describe("vercel-build:export", () => {
  it("strips the server source maps right after the Expo export", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "package.json"), "utf8"));
    const steps = String(pkg.scripts["vercel-build:export"]).split("&&").map((s: string) => s.trim());
    expect(steps[0]).toBe("expo export -p web");
    expect(steps[1]).toBe("node scripts/strip-server-sourcemaps.mjs");
  });
});
