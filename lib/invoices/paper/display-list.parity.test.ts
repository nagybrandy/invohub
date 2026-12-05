// lib/invoices/paper/display-list.parity.test.ts
// THE guarantee behind "the composer shows the real invoice": the display list
// is derived by observing the real renderers (render-paper.ts, pdf-legacy.ts),
// and this matrix proves, for every layout / font / logo / currency / VAT /
// storno / pagination fixture, that
//   (a) the tap changes nothing: PDF bytes with it == without it,
//   (b) it agrees with an independent oracle (the pdf-recorder spy): same
//       strings per page, same shapes (bounds, colour, paint),
//   (c) it never met a drawing primitive it cannot express (unsupported = []),
//       so a renderer change that adds one fails here until the tap and
//       PaperCanvas support it,
//   (d) the region marks are complete, on the page, and do not overlap.
/** @jest-environment node */
import { makeInvoice, makeLineItem } from "@/__tests__/fixtures/invoices";
import { renderRecorded } from "@/__tests__/helpers/pdf-recorder";
import { generateInvoiceDisplayList } from "@/lib/invoices/generate-pdf";
import { generateInvoicePdf, type InvoicePdfContext } from "@/lib/invoices/generate-pdf";
import type { LeafOp, Op, Region } from "@/lib/invoices/paper/display-list";
import { DEFAULT_PDF_TEMPLATE, LEGACY_PDF_TEMPLATE } from "@/lib/invoices/pdf-template/defaults";
import type { InvoicePdfTemplate, PdfFontStyle, PdfLayout } from "@/lib/invoices/pdf-template/types";
import type { Invoice } from "@/lib/invoices/types";

const FIXED_NOW = new Date("2026-11-03T09:00:00.000Z");
const PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const COMPANY = {
  name: "Kovács Anna e.v.",
  taxNumber: "66123456-1-33",
  address: "Bartók Béla út 21. 2/4.",
  city: "Budapest",
  zipCode: "1114",
  country: "Magyarország",
  bankAccount: "10700024-12345678-51100005",
};
const BUYER = { address: "Minta utca 12.", city: "Budapest", zipCode: "1117", country: "Magyarország" };

const longText = (chars: number) =>
  "Ez egy hosszú, ismétlődő megjegyzés a PDF tördelés teszteléséhez. ".repeat(Math.ceil(chars / 66)).slice(0, chars);

const sample = (over: Partial<Invoice> = {}): Invoice =>
  makeInvoice({
    invoiceNumber: "SZLA-2026-00042",
    clientName: "Tech Solutions Kft.",
    clientTaxNumber: "12345678-2-41",
    fulfillmentDate: "2026-06-01",
    paymentMethod: "transfer",
    notes: "Köszönjük a bizalmat. Fizetés átutalással.",
    lineItems: [
      makeLineItem({ id: "l1", description: "Webfejlesztés (óradíj)", quantity: 24, unit: "óra", unitPrice: 15000 }),
      makeLineItem({ id: "l2", description: "Havi karbantartás", quantity: 1, unit: "hó", unitPrice: 45000, comment: "2026. május" }),
    ],
    ...over,
  });

const manyLines = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    makeLineItem({ id: `m${i}`, description: `Tétel ${i + 1} leírása`, quantity: 1 + (i % 3), unitPrice: 5000 + i * 100 })
  );

const tpl = (over: Partial<InvoicePdfTemplate> = {}): InvoicePdfTemplate => ({
  ...DEFAULT_PDF_TEMPLATE,
  accentColor: "#E8590C",
  ...over,
});
const legacyTpl = (): InvoicePdfTemplate => ({ ...LEGACY_PDF_TEMPLATE, layout: "legacy" });
const templateFor = (layout: PdfLayout, over: Partial<InvoicePdfTemplate> = {}) =>
  layout === "legacy" ? legacyTpl() : tpl({ layout, ...over });

type Fixture = { name: string; ctx: () => InvoicePdfContext; spillsNotes?: boolean };

const LAYOUTS: PdfLayout[] = ["legacy", "clean", "band", "frame"];
const PAPER_LAYOUTS: PdfLayout[] = ["clean", "band", "frame"];
const FONT_STYLES: PdfFontStyle[] = ["invohub", "classic", "round"];

const FIXTURES: Fixture[] = [];
const add = (f: Fixture) => FIXTURES.push(f);

// layout x font style (legacy has no font style)
add({ name: "legacy / sample", ctx: () => ({ invoice: sample(), company: COMPANY, buyer: BUYER, template: legacyTpl() }) });
for (const layout of PAPER_LAYOUTS) {
  for (const fontStyle of FONT_STYLES) {
    add({
      name: `${layout} / ${fontStyle} / sample`,
      ctx: () => ({ invoice: sample(), company: COMPANY, buyer: BUYER, template: tpl({ layout, fontStyle }) }),
    });
  }
}

// logo mode x position
for (const logoMode of ["none", "monogram", "own"] as const) {
  for (const logoPosition of ["left", "right"] as const) {
    add({
      name: `clean / logo ${logoMode} ${logoPosition}`,
      ctx: () => ({
        invoice: sample(),
        company: { ...COMPANY, logoUrl: logoMode === "own" ? PNG_DATA_URI : undefined },
        buyer: BUYER,
        template: tpl({ layout: "clean", logoMode, logoPosition, logoSize: logoPosition === "left" ? "S" : "L" }),
      }),
    });
  }
}
add({
  name: "legacy / own logo",
  ctx: () => ({ invoice: sample(), company: { ...COMPANY, logoUrl: PNG_DATA_URI }, buyer: BUYER, template: legacyTpl() }),
});

// currency, VAT regime, storno
for (const layout of LAYOUTS) {
  add({
    name: `${layout} / EUR en`,
    ctx: () => ({
      invoice: sample({ currency: "EUR", exchangeRate: 395.5, language: "en", lineItems: manyLines(2) }),
      company: COMPANY,
      buyer: BUYER,
      template: templateFor(layout),
    }),
  });
  add({
    name: `${layout} / AAM`,
    ctx: () => ({
      invoice: sample({ lineItems: [makeLineItem({ id: "a1", vatCategory: "AAM", vatRate: 0, description: "Szolgáltatás" })] }),
      company: COMPANY,
      buyer: BUYER,
      template: templateFor(layout),
    }),
  });
  add({
    name: `${layout} / storno with reference`,
    ctx: () => ({
      invoice: sample({
        documentType: "storno",
        invoiceNumber: "SZLA-2026-00043",
        lineItems: [makeLineItem({ id: "s1", description: "Sztornózott tétel", quantity: -2, unitPrice: 10000 })],
      }),
      company: COMPANY,
      buyer: BUYER,
      template: templateFor(layout),
      referencedInvoiceNumber: "SZLA-2026-00042",
    }),
  });
  // unnumbered draft: the watermark group
  add({
    name: `${layout} / draft watermark`,
    ctx: () => ({
      invoice: sample({ invoiceNumber: "", status: "draft" }),
      company: COMPANY,
      buyer: BUYER,
      template: templateFor(layout),
    }),
  });
  // pagination
  add({
    name: `${layout} / 3 pages of items`,
    ctx: () => ({
      invoice: sample({ lineItems: manyLines(75) }),
      company: COMPANY,
      buyer: BUYER,
      template: templateFor(layout),
    }),
  });
  add({
    name: `${layout} / long notes`,
    spillsNotes: true,
    ctx: () => ({
      invoice: sample({ notes: longText(9000), lineItems: manyLines(8) }),
      company: COMPANY,
      buyer: BUYER,
      template: templateFor(layout),
    }),
  });
}

// ---------------------------------------------------------------------------

const flatten = (ops: Op[]): LeafOp[] => ops.flatMap((op) => (op.kind === "group" ? op.ops : [op]));
const squash = (s: string) => s.replace(/\s+/g, "");
const sortedChars = (s: string) => [...squash(s)].sort().join("");

type Box = { x: number; y: number; w: number; h: number };
const overlaps = (a: Box, b: Box) => {
  const eps = 0.05;
  return a.x < b.x + b.w - eps && b.x < a.x + a.w - eps && a.y < b.y + b.h - eps && b.y < a.y + a.h - eps;
};

describe("display list parity matrix", () => {
  beforeAll(() => {
    // Only Date is faked (pdfkit stamps CreationDate); timers stay real.
    jest.useFakeTimers({
      now: FIXED_NOW,
      doNotFake: [
        "hrtime",
        "nextTick",
        "performance",
        "queueMicrotask",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "requestIdleCallback",
        "cancelIdleCallback",
        "setImmediate",
        "clearImmediate",
        "setInterval",
        "clearInterval",
        "setTimeout",
        "clearTimeout",
      ],
    });
  });
  afterAll(() => jest.useRealTimers());

  it("covers the whole matrix", () => {
    expect(FIXTURES.length).toBeGreaterThanOrEqual(40);
  });

  describe.each(FIXTURES.map((f) => [f.name, f] as const))("%s", (_name, fixture) => {
    let plain: Buffer;
    let tapped: Awaited<ReturnType<typeof generateInvoiceDisplayList>>;
    let oracle: Awaited<ReturnType<typeof renderRecorded>>;

    beforeAll(async () => {
      plain = await generateInvoicePdf(fixture.ctx());
      tapped = await generateInvoiceDisplayList(fixture.ctx());
      // An independent run recorded by the pdf-recorder spy (it knows nothing about the tap).
      oracle = await renderRecorded(fixture.ctx());
    });

    it("(a) the tap leaves the PDF bytes untouched", () => {
      expect(tapped.pdf.equals(plain)).toBe(true);
    });

    it("(b) agrees with the independent recorder oracle", () => {
      const { list } = tapped;
      expect(list.pages.length).toBe(oracle.pageCount);

      // text: the recorder logs one string per doc.text call, the tap one op per wrapped line
      const opText = list.pages.map((ops) =>
        flatten(ops)
          .filter((op) => op.kind === "text")
          .map((op) => (op.kind === "text" ? op.text : ""))
          .join("")
      );
      if (fixture.spillsNotes) {
        // a single doc.text call flows over pages; compare the whole document
        expect(sortedChars(opText.join(""))).toBe(sortedChars(oracle.strings.join("")));
      } else {
        const oracleText = list.pages.map((_, page) =>
          oracle.texts
            .filter((t) => t.page === page)
            .map((t) => t.text)
            .join("")
        );
        opText.forEach((text, page) => expect(squash(text)).toBe(squash(oracleText[page]!)));
      }

      // shapes: every recorded rect / roundedRect has exactly one op (bounds, colour, paint)
      const key = (page: number, x: number, y: number, w: number, h: number, paint: string, color: string) =>
        [page, x.toFixed(1), y.toFixed(1), w.toFixed(1), h.toFixed(1), paint, color.toLowerCase()].join("|");
      const wanted = oracle.shapes.map((s) => key(s.page, s.x, s.y, s.w, s.h, s.paint ?? "", s.color ?? "")).sort();
      const got = list.pages
        .flatMap((ops, page) =>
          flatten(ops)
            .filter((op) => op.kind === "rect")
            .map((op) =>
              op.kind === "rect"
                ? key(page, op.x, op.y, op.w, op.h, op.fill ? "fill" : "stroke", (op.fill ?? op.stroke) as string)
                : ""
            )
        )
        .sort();
      expect(got).toEqual(wanted);

      // images
      expect(flatten(list.pages.flat()).filter((op) => op.kind === "image")).toHaveLength(oracle.images.length);
      // a rotation (the draft watermark) shows up as a group
      if (oracle.rotations.length > 0) expect(list.pages.flat().some((op) => op.kind === "group")).toBe(true);
    });

    it("(c) saw no primitive it cannot express", () => {
      expect(tapped.unsupported).toEqual([]);
    });

    it("(d) region marks are complete, on the page, and never overlap", () => {
      const { list } = tapped;
      const { regions } = list;
      const ids = new Set(regions.map((r) => r.id));
      const invoice = fixture.ctx().invoice;

      const expected = ["buyer", "docType", "number", "totals", "footer", "itemsTable", "issueDate", "dueDate", "currency"];
      for (const id of expected) expect(ids.has(id)).toBe(true);
      if (fixture.ctx().company) expect(ids.has("seller")).toBe(true);
      if (invoice.fulfillmentDate) expect(ids.has("fulfillmentDate")).toBe(true);
      if (invoice.paymentMethod) expect(ids.has("paymentMethod")).toBe(true);
      if (invoice.currency !== "HUF") expect(ids.has("exchangeRate")).toBe(true);
      else expect(ids.has("exchangeRate")).toBe(false);
      if (invoice.notes) expect(ids.has("notes")).toBe(true);
      for (const item of invoice.lineItems) {
        expect(regions.filter((r) => r.id === `line:${item.id}`)).toHaveLength(1);
      }
      expect(ids.has("bankAccount")).toBe(invoice.documentType !== "storno");

      // exactly one rect per (id, page), except the ids that legitimately print twice on a page
      const MULTI = new Set(["seller", "dueDate"]);
      const seen = new Map<string, number>();
      for (const r of regions) {
        const k = `${r.id}@${r.page}`;
        seen.set(k, (seen.get(k) ?? 0) + 1);
        if (!MULTI.has(r.id)) expect(seen.get(k)).toBe(1);
        else expect(seen.get(k)).toBeLessThanOrEqual(2);
      }
      // footer once per page
      for (let page = 0; page < list.pages.length; page += 1) {
        expect(regions.filter((r) => r.id === "footer" && r.page === page)).toHaveLength(1);
      }

      // inside the page
      const { w: pw, h: ph } = list.pageSize;
      for (const r of regions) {
        expect(r.page).toBeGreaterThanOrEqual(0);
        expect(r.page).toBeLessThan(list.pages.length);
        expect(r.w).toBeGreaterThan(0);
        expect(r.h).toBeGreaterThan(0);
        expect(r.x).toBeGreaterThanOrEqual(-0.01);
        expect(r.y).toBeGreaterThanOrEqual(-0.01);
        expect(r.x + r.w).toBeLessThanOrEqual(pw + 0.01);
        expect(r.y + r.h).toBeLessThanOrEqual(ph + 0.01);
      }

      // no overlap between regions of different ids on the same page
      const byPage = (page: number): Region[] => regions.filter((r) => r.page === page);
      for (let page = 0; page < list.pages.length; page += 1) {
        const rs = byPage(page);
        for (let i = 0; i < rs.length; i += 1) {
          for (let j = i + 1; j < rs.length; j += 1) {
            if (rs[i]!.id === rs[j]!.id) continue;
            if (overlaps(rs[i]!, rs[j]!)) {
              throw new Error(`regions ${rs[i]!.id} and ${rs[j]!.id} overlap on page ${page}`);
            }
          }
        }
      }
    });
  });
});
