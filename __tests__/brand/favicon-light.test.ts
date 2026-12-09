import fs from "fs";
import path from "path";
import { PNG } from "pngjs";

const root = path.join(__dirname, "..", "..");

function read(rel: string) {
  return PNG.sync.read(fs.readFileSync(path.join(root, rel)));
}

function pixel(png: PNG, x: number, y: number) {
  const i = (png.width * y + x) << 2;
  return { r: png.data[i], g: png.data[i + 1], b: png.data[i + 2], a: png.data[i + 3] };
}

const luminance = ({ r, g, b }: { r: number; g: number; b: number }) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

// Owner, 2026-12-07: the favicon tile must be light so the blue H mark reads
// in browser tabs (the navy tile disappeared, especially on dark tab strips).
describe.each(["assets/images/favicon.png", "marketing/assets/favicon.png"])("%s", (rel) => {
  const png = read(rel);

  it("is a 48px square", () => {
    expect([png.width, png.height]).toEqual([48, 48]);
  });

  it("has a light, opaque tile background", () => {
    // Just inside the rounded edge on each side, away from the mark.
    for (const [x, y] of [
      [24, 2],
      [24, 45],
      [2, 24],
      [45, 24],
    ]) {
      const p = pixel(png, x, y);
      expect(p.a).toBe(255);
      expect(luminance(p)).toBeGreaterThan(0.85);
    }
  });

  it("keeps the blue mark in the middle", () => {
    const c = pixel(png, 24, 24);
    expect(c.b).toBeGreaterThan(c.r + 40);
  });
});

it("the marketing page links the PNG favicon", () => {
  const html = fs.readFileSync(path.join(root, "marketing/index.html"), "utf8");
  expect(html).toContain('<link rel="icon" href="/marketing/assets/favicon.png" type="image/png" />');
});
