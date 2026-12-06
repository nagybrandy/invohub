// lib/invoices/pdf-paper.golden.test.ts
// Pins the byte output of the PAPER renderer (clean / band / frame) with a
// sha256 per fixture, like pdf-legacy.golden.test.ts does for the legacy one:
// the composer's display list is derived from this renderer, so an unintended
// change to what issued paper PDFs look like must fail loudly.
//
// Regenerate ONLY for a deliberate paper redesign:
//   UPDATE_GOLDEN=1 npx jest lib/invoices/pdf-paper.golden.test.ts
/** @jest-environment node */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { generateInvoicePdf, type InvoicePdfContext } from "@/lib/invoices/generate-pdf";
import { makeInvoice, makeLineItem } from "@/__tests__/fixtures/invoices";
import { DEFAULT_PDF_TEMPLATE } from "@/lib/invoices/pdf-template/defaults";
import type { InvoicePdfTemplate, PdfLayout } from "@/lib/invoices/pdf-template/types";
import type { Invoice } from "@/lib/invoices/types";

const GOLDEN_FILE = path.join(__dirname, "__golden__", "pdf-paper.sha256.json");
const FIXED_NOW = new Date("2026-11-03T09:00:00.000Z");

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

const tpl = (layout: PdfLayout, over: Partial<InvoicePdfTemplate> = {}): InvoicePdfTemplate => ({
  ...DEFAULT_PDF_TEMPLATE,
  accentColor: "#E8590C",
  layout,
  ...over,
});

const sample = (over: Partial<Invoice> = {}): Invoice =>
  makeInvoice({
    invoiceNumber: "SZLA-2026-00042",
    clientName: "Tech Solutions Kft.",
    clientTaxNumber: "12345678-2-41",
    fulfillmentDate: "2026-06-01",
    paymentMethod: "transfer",
    notes: "Köszönjük a bizalmat.",
    lineItems: [
      makeLineItem({ id: "l1", description: "Webfejlesztés (óradíj)", quantity: 24, unit: "óra", unitPrice: 15000 }),
      makeLineItem({ id: "l2", description: "Havi karbantartás", quantity: 1, unit: "hó", unitPrice: 45000, comment: "2026. május" }),
    ],
    ...over,
  });

type Fixture = { name: string; ctx: () => InvoicePdfContext };
const FIXTURES: Fixture[] = [];
for (const layout of ["clean", "band", "frame"] as const) {
  const base = (invoice: Invoice, extra: Partial<InvoicePdfContext> = {}): InvoicePdfContext => ({
    invoice,
    company: COMPANY,
    buyer: BUYER,
    template: tpl(layout),
    ...extra,
  });
  FIXTURES.push(
    { name: `${layout}-sample`, ctx: () => base(sample()) },
    {
      name: `${layout}-modify`,
      ctx: () =>
        base(
          sample({
            invoiceNumber: "HELY-2026-001",
            documentType: "modify",
            lineItems: [
              makeLineItem({ id: "d1", description: "Webfejlesztés (óradíj)", quantity: -1, unitPrice: 15000 }),
              makeLineItem({ id: "d2", description: "Javított tétel", quantity: 1, unitPrice: 14000 }),
            ],
          }),
          { referencedInvoiceNumber: "SZLA-2026-00042" }
        ),
    },
    {
      name: `${layout}-tam`,
      ctx: () => base(sample({ lineItems: [makeLineItem({ id: "t1", vatCategory: "TAM", vatRate: 0, description: "Szolgáltatás" })] })),
    },
    {
      name: `${layout}-fad`,
      ctx: () => base(sample({ lineItems: [makeLineItem({ id: "f1", vatCategory: "FAD", vatRate: 0, description: "Szolgáltatás" })] })),
    },
    { name: `${layout}-cash`, ctx: () => base(sample({ paymentMethod: "cash" })) }
  );
}

const STREAM = "stream\n";
const END_STREAM = "\nendstream";

/** Inflated streams + object text, without length / xref bookkeeping (zlib output differs between Node versions). */
function normalizePdf(pdf: Buffer): Buffer {
  const parts: Buffer[] = [];
  let pos = 0;
  let searchFrom = 0;
  for (;;) {
    const start = pdf.indexOf(STREAM, searchFrom);
    if (start === -1) break;
    const dataStart = start + STREAM.length;
    const end = pdf.indexOf(END_STREAM, dataStart);
    if (end === -1) break;
    parts.push(Buffer.from(pdf.subarray(pos, dataStart).toString("latin1").replace(/\/Length \d+/g, "/Length"), "latin1"));
    const data = pdf.subarray(dataStart, end);
    let body: Buffer;
    try {
      body = zlib.inflateSync(data);
    } catch {
      body = data;
    }
    parts.push(body);
    pos = end;
    searchFrom = end + END_STREAM.length;
  }
  parts.push(Buffer.from(pdf.subarray(pos).toString("latin1").replace(/xref[\s\S]*$/, ""), "latin1"));
  return Buffer.concat(parts);
}

async function renderHash(ctx: InvoicePdfContext): Promise<string> {
  return crypto.createHash("sha256").update(normalizePdf(await generateInvoicePdf(ctx))).digest("hex");
}

describe("paper invoice renderer (golden hashes)", () => {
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

  const golden: Record<string, string> = fs.existsSync(GOLDEN_FILE)
    ? JSON.parse(fs.readFileSync(GOLDEN_FILE, "utf8"))
    : {};

  if (process.env.UPDATE_GOLDEN === "1") {
    it("records the golden hashes", async () => {
      const next: Record<string, string> = {};
      for (const fixture of FIXTURES) next[fixture.name] = await renderHash(fixture.ctx());
      fs.mkdirSync(path.dirname(GOLDEN_FILE), { recursive: true });
      fs.writeFileSync(GOLDEN_FILE, `${JSON.stringify(next, null, 2)}\n`);
    });
    return;
  }

  it("has a golden hash for every fixture", () => {
    expect(Object.keys(golden).sort()).toEqual(FIXTURES.map((f) => f.name).sort());
  });

  it.each(FIXTURES.map((f) => [f.name, f] as const))("%s renders byte-identical to the recorded output", async (_name, fixture) => {
    expect(await renderHash(fixture.ctx())).toBe(golden[fixture.name]);
  });
});
