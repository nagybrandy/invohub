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

  it("returns null for SVG, mislabelled bytes and empty input", async () => {
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"/>`).toString("base64");
    expect(await loadLogoImage(`data:image/svg+xml;base64,${svg}`)).toBeNull();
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
      company: { ...base, logoUrl: `data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}` },
      template,
    });
    const none = await generateInvoicePdf({ invoice, company: base, template });
    for (const pdf of [withPng, withSvg, none]) expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    // SVG falls back to the badge, so it renders exactly like "no logo".
    expect(withPng.length).not.toBe(none.length);
  });
});
