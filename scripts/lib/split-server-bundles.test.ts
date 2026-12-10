import fs from "fs";
import os from "os";
import path from "path";

const { splitServerBundles } = require("./split-server-bundles.cjs");

function write(file: string, body = "x") {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}

describe("splitServerBundles", () => {
  let dist: string;
  beforeEach(() => {
    dist = fs.mkdtempSync(path.join(os.tmpdir(), "split-"));
    write(path.join(dist, "server/_expo/routes.json"), '{"apiRoutes":[]}');
    write(path.join(dist, "server/+not-found.html"), "<html>404</html>");
    write(path.join(dist, "server/_expo/functions/api/health+api.js"));
    write(path.join(dist, "server/_expo/functions/api/invoices/[id]/pdf+api.js"));
    write(path.join(dist, "server/_expo/functions/api/admin/users+api.js"), "12345");
    write(path.join(dist, "server/_expo/functions/api/v1/invoices+api.js"), "123");
  });
  afterEach(() => fs.rmSync(dist, { recursive: true, force: true }));

  const exists = (rel: string) => fs.existsSync(path.join(dist, rel));

  it("moves the split folders to dist/server-b and leaves the rest", () => {
    const result = splitServerBundles(dist, ["admin", "v1", "bank"]);
    expect(result).toEqual({ moved: ["admin", "v1"], bytes: 8 });
    expect(exists("server-b/_expo/functions/api/admin/users+api.js")).toBe(true);
    expect(exists("server-b/_expo/functions/api/v1/invoices+api.js")).toBe(true);
    expect(exists("server/_expo/functions/api/admin")).toBe(false);
    expect(exists("server/_expo/functions/api/v1")).toBe(false);
    expect(exists("server/_expo/functions/api/health+api.js")).toBe(true);
    expect(exists("server/_expo/functions/api/invoices/[id]/pdf+api.js")).toBe(true);
  });

  it("copies the routes manifest and the 404 page so the second handler can start", () => {
    splitServerBundles(dist, ["admin"]);
    expect(fs.readFileSync(path.join(dist, "server-b/_expo/routes.json"), "utf8")).toBe('{"apiRoutes":[]}');
    expect(exists("server-b/+not-found.html")).toBe(true);
    expect(exists("server/_expo/routes.json")).toBe(true);
  });

  it("is safe to run twice", () => {
    splitServerBundles(dist, ["admin"]);
    expect(splitServerBundles(dist, ["admin"]).moved).toEqual([]);
    expect(exists("server-b/_expo/functions/api/admin/users+api.js")).toBe(true);
  });

  it("fails loudly without an expo export", () => {
    fs.rmSync(path.join(dist, "server/_expo/routes.json"));
    expect(() => splitServerBundles(dist, ["admin"])).toThrow(/routes\.json is missing/);
  });
});
