// lib/assistant/tools/create-invoice-draft.ts  (level: draft)
// Creates a DRAFT invoice / díjbekérő / előlegszámla through the same service
// the API and composer use (createInvoiceFromPayload). Status is forced to
// "draft"; there is no way through this tool to number, send or submit.
// Missing facts come back as {status:"needs_info", missing:[...]} so the model
// asks the user instead of guessing; ambiguous partners come back as a choice.
import type { ChoiceCardData } from "@/lib/assistant/cards";
import { getClientById, listClients, type Client } from "@/lib/clients/service";
import { getCompanyByUserId } from "@/lib/companies/service";
import { createInvoiceFromPayload } from "@/lib/invoices/create-from-payload";
import {
  addDays,
  COMMON_JSON_PROPERTIES,
  COMMON_SPEC,
  DRAFT_DOCUMENT_TYPES,
  draftCard,
  missingLineFacts,
  parseStrictObject,
  toServiceLineItems,
  today,
  type DraftDocumentType,
  type ParsedLineItem,
} from "@/lib/assistant/tools/draft-shared";
import { matchByName, partnerOption } from "@/lib/assistant/tools/match";
import type { AssistantTool } from "@/lib/assistant/tools/types";

export type CreateInvoiceDraftInput = {
  documentType?: DraftDocumentType;
  clientName?: string;
  clientTaxNumber?: string;
  /** Only for a partner that is not saved yet. A private person needs an address, no tax number. */
  clientType?: "private_person" | "company";
  clientZipCode?: string;
  clientCity?: string;
  clientAddress?: string;
  clientCountry?: string;
  clientId?: string;
  lineItems?: ParsedLineItem[];
  issueDate?: string;
  dueDate?: string;
  dueInDays?: number;
  currency?: string;
  paymentMethod?: "transfer" | "cash" | "card" | "other";
  notes?: string;
};

export const createInvoiceDraftTool: AssistantTool<CreateInvoiceDraftInput> = {
  name: "create_invoice_draft",
  description:
    "Create a DRAFT invoice (documentType invoice), proforma (díjbekérő) or advance invoice (előlegszámla). It only saves a draft: the user opens it in the editor and issues it themselves. " +
    "Identify the partner with clientId (from find_partner) or clientName. For a buyer that is not saved yet: a private person (magánszemély) needs clientType private_person plus clientZipCode, clientCity and clientAddress and NO tax number; a company needs clientTaxNumber. " +
    "Call it as soon as the user asks for an invoice, with whatever is known: if anything is missing the tool answers needs_info listing ALL missing facts; ask for them together in one short message. Never guess amounts, items or VAT rates.",
  level: "draft",
  parameters: {
    type: "object",
    properties: {
      documentType: { type: "string", enum: DRAFT_DOCUMENT_TYPES, description: "Default invoice." },
      clientName: { type: "string", description: "Partner name when no clientId is known." },
      clientTaxNumber: { type: "string", description: "Adószám, only for a COMPANY that is not saved yet." },
      clientType: { type: "string", enum: ["private_person", "company"], description: "Only for a partner that is not saved yet." },
      clientZipCode: { type: "string", description: "Postal code of a partner that is not saved yet." },
      clientCity: { type: "string", description: "City of a partner that is not saved yet." },
      clientAddress: { type: "string", description: "Street and number of a partner that is not saved yet." },
      clientCountry: { type: "string", description: "ISO country code of a partner that is not saved yet. Default HU." },
      ...COMMON_JSON_PROPERTIES,
    },
    additionalProperties: false,
  },
  parse: (raw) =>
    parseStrictObject<CreateInvoiceDraftInput>(raw, {
      documentType: { type: "enum", values: DRAFT_DOCUMENT_TYPES },
      clientName: { type: "string", max: 100 },
      clientTaxNumber: { type: "string", max: 30 },
      clientType: { type: "enum", values: ["private_person", "company"] },
      clientZipCode: { type: "string", max: 20 },
      clientCity: { type: "string", max: 100 },
      clientAddress: { type: "string", max: 200 },
      clientCountry: { type: "string", max: 2 },
      ...COMMON_SPEC,
    }),

  async execute(input, ctx) {
    const company = await getCompanyByUserId(ctx.userId);
    const vatExempt = company?.vatExempt ?? false;
    const missing: string[] = [];

    // 1) Partner: a saved one (by id or name), or a new one given inline:
    //    a private person by name + address (NAV: PRIVATE_PERSON, no tax data),
    //    a company by name + adószám.
    let partner: Client | null = null;
    let freeName: string | undefined;
    if (input.clientId) {
      partner = await getClientById(ctx.userId, input.clientId);
      if (!partner) return { status: "error", message: "No such partner in this account. Use find_partner." };
    } else if (input.clientName) {
      const matches = matchByName(await listClients(ctx.userId), input.clientName);
      if (matches.length > 1) {
        const card: ChoiceCardData = { type: "choice", kind: "partner", options: matches.slice(0, 6).map(partnerOption) };
        return {
          status: "needs_choice",
          kind: "partner",
          options: card.options,
          hint: "Several saved partners match. Ask the user which one; the buttons are shown to them.",
          card,
        };
      }
      if (matches.length === 1) partner = matches[0];
      else if (input.clientType === "private_person") {
        if (input.clientTaxNumber) {
          return {
            status: "error",
            message: "A private person has no tax number on the invoice. Drop clientTaxNumber, or use clientType company if the buyer is a business.",
          };
        }
        freeName = input.clientName;
        if (!input.clientZipCode?.trim()) missing.push("clientZipCode");
        if (!input.clientCity?.trim()) missing.push("clientCity");
        if (!input.clientAddress?.trim()) missing.push("clientAddress");
      } else if (input.clientTaxNumber) freeName = input.clientName;
      else missing.push("clientTaxNumber");
    } else {
      missing.push("client");
    }

    // 2) Items (never invented; a VAT rate is not defaulted for a VAT-registered company).
    missing.push(...missingLineFacts(input.lineItems, vatExempt));
    // 3) The payment deadline: explicit > relative > the company's own default term. Otherwise ask.
    const termDays = input.dueInDays ?? company?.defaultPaymentTermDays ?? undefined;
    if (input.dueDate === undefined && (termDays === undefined || termDays === null)) missing.push("dueDate");
    if (missing.length > 0) {
      return {
        status: "needs_info",
        missing,
        hint:
          "Ask for ALL the missing facts together in one message (a short list), not one by one. " +
          (missing.includes("clientTaxNumber")
            ? "The partner is not saved: if it is a private person (magánszemély), call again with clientType private_person and the address instead of a tax number; for a company ask the adószám (or use lookup_company). "
            : "") +
          (missing.includes("dueDate") ? "For the payment deadline ask how many days; do not assume one. " : ""),
      };
    }

    const issueDate = input.issueDate ?? today();
    const dueDate = input.dueDate ?? addDays(issueDate, termDays as number);

    try {
      const invoice = await createInvoiceFromPayload(ctx.userId, {
        documentType: input.documentType ?? "invoice",
        status: "draft",
        clientName: partner?.name ?? freeName!,
        clientTaxNumber: partner ? partner.taxNumber : input.clientTaxNumber,
        clientZipCode: partner ? partner.zipCode : input.clientZipCode?.trim(),
        clientCity: partner ? partner.city : input.clientCity?.trim(),
        clientAddress: partner ? partner.address : input.clientAddress?.trim(),
        clientCountry: partner ? partner.country : (input.clientCountry ?? "HU").toUpperCase(),
        clientEuVatNumber: partner?.euVatNumber,
        issueDate,
        dueDate,
        currency: input.currency,
        paymentMethod: input.paymentMethod,
        notes: input.notes,
        lineItems: toServiceLineItems(input.lineItems!),
      });
      const card = draftCard(invoice);
      return {
        status: "created",
        invoice: { id: invoice.id, documentType: card.documentType, clientName: card.clientName, dueDate: card.dueDate, gross: card.gross, currency: card.currency },
        hint: "A draft was saved and a card with an Open button is shown to the user. It is NOT issued; the user does that in the editor.",
        card,
      };
    } catch (error) {
      // The service's own validation messages are safe to show the model; anything else is a tool failure.
      const message = error instanceof Error ? error.message : "";
      if (/must be|is required|required\./.test(message)) return { status: "invalid", message };
      throw error;
    }
  },
};
