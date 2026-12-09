// Brand fonts (Stack Sans) are Latin-only: Arabic, Persian and Cyrillic must
// fall through to system fonts that carry those scripts.
import fs from "fs";
import path from "path";

const root = path.resolve(__dirname, "../..");
const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");

describe("font stacks", () => {
  it.each(["tailwind.config.js", "global.css"])("%s falls back to Arabic-capable system fonts", (file) => {
    const src = read(file);
    expect(src).toContain("Noto Sans Arabic");
    expect(src).toContain("Tahoma");
    expect(src).toContain("system-ui");
  });
});
