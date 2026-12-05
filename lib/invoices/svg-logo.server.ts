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
import { Resvg } from "@resvg/resvg-js";

/** Roughly 3x the logo box of the PDF layouts (120 x 60 css px / pt). */
export const SVG_RASTER_MAX_W = 360;
export const SVG_RASTER_MAX_H = 180;

/** PNG bytes fitted inside the 3x box (aspect kept), or null if it cannot be rendered. */
export function rasterizeSvgLogo(svg: string): Buffer | null {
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
