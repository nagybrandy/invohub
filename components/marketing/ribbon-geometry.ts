// components/marketing/ribbon-geometry.ts
// Geometry of the 2026-12 brand ribbons: a broad satin band with fine flow
// lines and a second, softer band, drawn across a 1440 x 900 canvas that the
// caller scales with "slice" so it always covers its surface. Pure data, so
// web, native and tests share one definition.

export const RIBBON_VIEWBOX = { width: 1440, height: 900 } as const;

type Point = readonly [number, number];
type Curve = readonly [Point, Point, Point, Point, Point, Point, Point];
type Anchors = readonly [number, number, number, number, number, number];
type Steps = readonly [number, number, number, number, number, number];

const MAIN: Anchors = [600, 470, 700, 470, 120, 80];
const MAIN_STEPS: Steps = [12, 10, 8, 9, 11, 12];
const SOFT: Anchors = [880, 790, 900, 760, 560, 520];
const SOFT_STEPS: Steps = [8, 7, 6, 7, 9, 10];

/** One flowing curve of the family, offset `k` steps from its anchors. */
function curve(k: number, [a0, b0, c0, d0, e0, f0]: Anchors, [sa, sb, sc, sd, se, sf]: Steps): Curve {
  const a = a0 + sa * k;
  const b = b0 + sb * k;
  const c = c0 + sc * k;
  const d = d0 + sd * k;
  const e = e0 + se * k;
  const f = f0 + sf * k;
  return [[-80, a], [320, b], [620, c], [940, d], [1260, 2 * d - c], [1360, e], [1540, f]];
}

function forward([p0, c1, c2, p1, c3, c4, p2]: Curve): string {
  return `M${p0[0]} ${p0[1]} C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${p1[0]} ${p1[1]} C${c3[0]} ${c3[1]} ${c4[0]} ${c4[1]} ${p2[0]} ${p2[1]}`;
}

/** A closed band between two curves of the same family. */
function band(top: Curve, bottom: Curve): string {
  const [p0, c1, c2, p1, c3, c4, p2] = bottom;
  return `${forward(top)} L${p2[0]} ${p2[1]} C${c4[0]} ${c4[1]} ${c3[0]} ${c3[1]} ${p1[0]} ${p1[1]} C${c2[0]} ${c2[1]} ${c1[0]} ${c1[1]} ${p0[0]} ${p0[1]} Z`;
}

export type RibbonLine = { d: string; opacity: number };

export type RibbonGeometry = {
  mainBand: string;
  softBand: string;
  /** The lit upper edge of the main band. */
  edge: string;
  /** 17 hairlines inside the main band, brightest in the middle. */
  mainLines: RibbonLine[];
  /** 5 hairlines inside the soft band. */
  softLines: RibbonLine[];
};

export function ribbonGeometry(): RibbonGeometry {
  return {
    mainBand: band(curve(-6, MAIN, MAIN_STEPS), curve(18, MAIN, MAIN_STEPS)),
    softBand: band(curve(-3, SOFT, SOFT_STEPS), curve(12, SOFT, SOFT_STEPS)),
    edge: forward(curve(-6, MAIN, MAIN_STEPS)),
    mainLines: Array.from({ length: 17 }, (_, k) => ({
      d: forward(curve(k, MAIN, MAIN_STEPS)),
      opacity: Math.round((0.35 + 0.65 * (1 - Math.abs(k - 8) / 9)) * 100) / 100,
    })),
    softLines: [0, 2, 4, 6, 8].map((k) => ({ d: forward(curve(k, SOFT, SOFT_STEPS)), opacity: 0.5 })),
  };
}
