// Every admin API route must require the e-mailed second factor, except the
// step-up route itself (which is how the factor is obtained).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function routes(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? routes(p) : name.endsWith("+api.ts") ? [p] : [];
  });
}

describe("admin API routes", () => {
  const files = routes(join(__dirname, "../../../app/api/admin"));

  it("are found", () => {
    expect(files.length).toBeGreaterThan(4);
  });

  it.each(files.filter((f) => !f.endsWith("step-up+api.ts")))("%s requires admin step-up", (file) => {
    const src = readFileSync(file, "utf8");
    expect(src).toContain("await requireAdminWithStepUp(session)");
    expect(src).not.toMatch(/requireAdminAccess\(/);
  });
});
