// components/marketing/ribbon-geometry.test.ts
import { RIBBON_VIEWBOX, ribbonGeometry } from "@/components/marketing/ribbon-geometry";

describe("ribbonGeometry", () => {
  const geometry = ribbonGeometry();

  it("draws closed bands and open hairlines", () => {
    expect(geometry.mainBand.endsWith("Z")).toBe(true);
    expect(geometry.softBand.endsWith("Z")).toBe(true);
    expect(geometry.edge).not.toContain("Z");
    expect(geometry.mainLines).toHaveLength(17);
    expect(geometry.softLines).toHaveLength(5);
  });

  it("runs every curve past both edges of the canvas so the ribbons never end on screen", () => {
    for (const { d } of [...geometry.mainLines, ...geometry.softLines]) {
      const xs = Array.from(d.matchAll(/[MC ]?(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)).map((m) => Number(m[1]));
      expect(Math.min(...xs)).toBeLessThan(0);
      expect(Math.max(...xs)).toBeGreaterThan(RIBBON_VIEWBOX.width);
    }
  });

  it("keeps hairline opacity decorative and brightest in the middle of the band", () => {
    const opacities = geometry.mainLines.map((line) => line.opacity);
    expect(Math.max(...opacities)).toBe(opacities[8]);
    expect(Math.min(...opacities)).toBeGreaterThan(0.3);
    expect(Math.max(...opacities)).toBeLessThanOrEqual(1);
  });

  it("is deterministic", () => {
    expect(ribbonGeometry()).toEqual(geometry);
  });
});
