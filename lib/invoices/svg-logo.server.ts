// lib/invoices/svg-logo.server.ts
// SERVER-ONLY. Rasterizes an (already validated) SVG logo to a PNG for pdfkit.
// Imports the native @resvg/resvg-js addon, so only the PDF renderers may
// import this - never a screen, hook or component (the Expo web bundle must
// not pull it in). PDFs are only ever generated in API routes.
//
// No external resources are loaded: resvg gets no resources dir and no
// fonts, so <image href=...>, @import and text referencing system files are
// ignored rather than fetched. The upload validator stays the first line of
// defence (lib/companies/logo-validation.ts).
//
// The native addon is loaded lazily with Node's own require (not the bundler's):
// a top-level import made every API route that reaches the PDF code crash at
// load time on Vercel ("Cannot find module"), because the Expo server bundle
// cannot carry the platform binary. If it cannot be loaded, SVG logos fall
// back to the monogram and everything else keeps working.
import path from "node:path";

type ResvgModule = typeof import("@resvg/resvg-js");
type ResvgCtor = ResvgModule["Resvg"];

let cachedResvg: ResvgCtor | null | undefined;

type ModuleBuiltin = { createRequire: (path: string) => (id: string) => unknown };
type FsBuiltin = { existsSync: (path: string) => boolean };

const VENDORED_PACKAGE_JSON = "dist/server/vendor/node_modules/@resvg/resvg-js/package.json";

/**
 * Where a vendored copy may live: the process cwd and the ancestors of this
 * file (same strategy as pdf-document.ts's collectSearchRoots). On Vercel
 * scripts/prepare-server-pdf-deps.mjs puts @resvg/resvg-js and its platform
 * binary under <root>/dist/server/vendor/node_modules.
 */
function defaultSearchRoots(): string[] {
  const roots = new Set<string>([process.cwd()]);
  if (typeof __filename !== "undefined") {
    let dir = path.dirname(__filename);
    for (let depth = 0; depth < 10; depth += 1) {
      roots.add(dir);
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return [...roots];
}

/**
 * The Resvg class via Node's runtime require, or null when the addon is unavailable.
 * Tries the vendored copy under each search root first, then the cwd package.json.
 */
export function loadResvg(searchRoots: string[] = defaultSearchRoots()): ResvgCtor | null {
  if (cachedResvg !== undefined) return cachedResvg;
  try {
    const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
    const nodeModule = getBuiltin?.("node:module") as ModuleBuiltin | undefined;
    const nodeFs = getBuiltin?.("node:fs") as FsBuiltin | undefined;
    let mod: ResvgModule | undefined;
    for (const root of searchRoots) {
      const pkgJson = path.join(root, VENDORED_PACKAGE_JSON);
      if (!nodeFs?.existsSync(pkgJson)) continue;
      try {
        mod = nodeModule?.createRequire(pkgJson)(".") as ResvgModule | undefined;
        if (mod?.Resvg) break;
      } catch {
        mod = undefined; // try the next root, then the cwd fallback
      }
    }
    if (!mod?.Resvg) {
      mod = nodeModule?.createRequire(`${process.cwd()}/package.json`)("@resvg/resvg-js") as ResvgModule | undefined;
    }
    cachedResvg = mod?.Resvg ?? null;
  } catch {
    cachedResvg = null;
  }
  if (!cachedResvg) console.error("[logo] SVG rasterizer unavailable; SVG logos use the monogram");
  return cachedResvg;
}

/** Test hook: forget the cached loader result. */
export function resetResvgForTests(): void {
  cachedResvg = undefined;
}

/** Roughly 3x the logo box of the PDF layouts (120 x 60 css px / pt). */
export const SVG_RASTER_MAX_W = 360;
export const SVG_RASTER_MAX_H = 180;

/** PNG bytes fitted inside the 3x box (aspect kept), or null if it cannot be rendered. */
export function rasterizeSvgLogo(svg: string): Buffer | null {
  const Resvg = loadResvg();
  if (!Resvg) return null;
  try {
    const probe = new Resvg(svg, { font: { loadSystemFonts: false } });
    if (!(probe.width > 0) || !(probe.height > 0)) return null;
    const scale = Math.min(SVG_RASTER_MAX_W / probe.width, SVG_RASTER_MAX_H / probe.height);
    const width = Math.max(1, Math.round(probe.width * scale));
    const resvg = new Resvg(svg, {
      fitTo: { mode: "width", value: width },
      font: { loadSystemFonts: false },
    });
    return Buffer.from(resvg.render().asPng());
  } catch {
    // Never log the error object or the SVG text (customer content).
    console.error("[logo] SVG rasterization failed; falling back to the monogram");
    return null;
  }
}
