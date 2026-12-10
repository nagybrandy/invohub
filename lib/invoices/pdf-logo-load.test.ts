// lib/invoices/pdf-logo-load.test.ts
// The legacy PDF renderer only ever draws a stored PNG/JPEG data: URI. It never
// fetches a URL while rendering a legal document, and SVG (pdfkit cannot draw
// it) falls back to the initials badge instead of leaving a blank hole.
import { generateInvoicePdf } from "@/lib/invoices/generate-pdf";
import { loadLogoImage } from "@/lib/invoices/pdf-layout";
import { buildSamplePreviewInvoice } from "@/lib/invoices/pdf-template/sample-invoice";

const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("loadLogoImage", () => {
  const fetchSpy = jest.spyOn(globalThis, "fetch");
  afterEach(() => fetchSpy.mockClear());

  it("decodes a PNG data URI", async () => {
    const buf = await loadLogoImage(`data:image/png;base64,${PNG_1PX}`);
    expect(buf?.subarray(1, 4).toString()).toBe("PNG");
  });

  it("never fetches a remote URL", async () => {
    expect(await loadLogoImage("https://example.com/logo.png")).toBeNull();
    expect(await loadLogoImage("http://169.254.169.254/latest/meta-data")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="#c33"/></svg>`;
  const svgUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

  it("rasterizes an SVG data URI to a PNG that fits the 3x logo box", async () => {
    const buf = await loadLogoImage(svgUri(SVG));
    expect(buf?.subarray(1, 4).toString()).toBe("PNG");
    // IHDR width/height: 2:1 aspect, 360 px wide (3 x the 120 px max logo width).
    expect(buf!.readUInt32BE(16)).toBe(360);
    expect(buf!.readUInt32BE(20)).toBe(180);
  });

  it("falls back (null -> monogram) and logs safely when rasterizing fails", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await loadLogoImage(svgUri("<svg"))).toBeNull();
    expect(JSON.stringify(spy.mock.calls)).not.toContain("PHN2Zw");
    spy.mockRestore();
  });

  it("never fetches external resources referenced by an SVG", async () => {
    const evil = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="http://169.254.169.254/x.png" width="10" height="10"/></svg>`;
    await loadLogoImage(svgUri(evil));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns null for mislabelled bytes and empty input", async () => {
    const svg = Buffer.from(SVG).toString("base64");
    expect(await loadLogoImage(`data:image/png;base64,${svg}`)).toBeNull();
    expect(await loadLogoImage(undefined)).toBeNull();
  });
});

describe("PDF with and without a logo", () => {
  const invoice = buildSamplePreviewInvoice();
  const base = { name: "Minta Kft.", taxNumber: "12345678-1-23", city: "Budapest" };

  it("renders a legacy-layout PDF with a PNG logo, an SVG logo and no logo", async () => {
    const template = { layout: "legacy" } as never;
    const withPng = await generateInvoicePdf({ invoice, company: { ...base, logoUrl: `data:image/png;base64,${PNG_1PX}` }, template });
    const withSvg = await generateInvoicePdf({
      invoice,
      company: { ...base, logoUrl: `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 2"><rect width="4" height="2" fill="#339"/></svg>`).toString("base64")}` },
      template,
    });
    const none = await generateInvoicePdf({ invoice, company: base, template });
    for (const pdf of [withPng, withSvg, none]) expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect(withPng.length).not.toBe(none.length);
    // The SVG is drawn as an image, so it differs from the no-logo badge.
    expect(withSvg.length).not.toBe(none.length);
  });

  it("the paper layouts draw an SVG logo too (logoMode own)", async () => {
    const template = { layout: "clean", logoMode: "own" } as never;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 2"><rect width="4" height="2" fill="#339"/></svg>`;
    const withSvg = await generateInvoicePdf({
      invoice,
      company: { ...base, logoUrl: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` },
      template,
    });
    const noLogo = await generateInvoicePdf({ invoice, company: base, template });
    expect(withSvg.length).not.toBe(noLogo.length);
  });
});
