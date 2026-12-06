// components/invoices/composer/useInvoiceComposer.test.tsx
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { router } from "expo-router";
import {
  useInvoiceComposer,
  type UseInvoiceComposerOptions,
} from "@/components/invoices/composer/useInvoiceComposer";
import { takePartnerAutoSaveNotice } from "@/lib/invoices/partner-autosave-notice";
import { apiFetch, ApiError } from "@/lib/api/client";
import { makeInvoice, makeLineItem } from "@/__tests__/fixtures/invoices";
import type { Client } from "@/lib/clients/service";

jest.mock("expo-router", () => ({
  router: { replace: jest.fn(), push: jest.fn() },
}));

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock("@/lib/api/client", () => ({
  apiFetch: jest.fn(),
  // The real ApiError has no dependencies of its own — keep it real so
  // `e instanceof ApiError` in useInvoiceComposer.ts's save() still works
  // against an error built with THIS (mocked) module's export.
  ApiError: jest.requireActual("@/lib/api/client").ApiError,
}));

const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;
const mockRouterReplace = router.replace as jest.Mock;

const CLIENT: Client = {
  id: "client-1",
  userId: "u1",
  name: "Tech Solutions Kft.",
  email: "info@techsolutions.hu",
  taxNumber: "12345678-1-23",
  country: "Magyarország",
  zipCode: "1011",
  city: "Budapest",
  address: "Fő utca 1.",
  createdAt: "",
  updatedAt: "",
};

function jsonResponse<T>(data: T): Promise<T> {
  return Promise.resolve(data);
}

function setupApiFetch(overrides: Partial<Record<string, unknown>> = {}) {
  mockApiFetch.mockImplementation((path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";

    if (path === "/api/clients" && method === "GET") return jsonResponse({ clients: overrides.clients ?? [CLIENT] });
    if (path === "/api/products") return jsonResponse({ products: [] });
    if (path === "/api/companies") {
      return jsonResponse({
        company: overrides.company ?? {
          id: "c1",
          userId: "u1",
          name: "Demo Kft.",
          vatExempt: false,
          createdAt: "",
          updatedAt: "",
        },
      });
    }
    if (path.startsWith("/api/exchange-rates?")) {
      // Deliberately unmocked by default (rejects) so tests that aren't
      // about the MNB auto-fetch never depend on it succeeding — see the
      // dedicated "MNB exchange rate auto-fetch" describe block below for
      // success/failure coverage.
      return Promise.reject(new Error("exchange rate not mocked in this test"));
    }
    if (path.startsWith("/api/invoices?")) {
      return jsonResponse({
        invoices: [],
        total: 0,
        limit: 20,
        offset: 0,
        stats: { count: 0, thisMonthCount: 0, monthlyTotal: 0 },
      });
    }
    if (path === "/api/invoices" && method === "POST") {
      const body = JSON.parse(init!.body as string);
      return jsonResponse({
        invoice: { ...body, invoiceNumber: "INV-2026-100", partnerAutoSave: overrides.partnerAutoSave },
      });
    }
    if (path.match(/^\/api\/invoices\/[^/]+$/) && method === "PATCH") {
      const body = JSON.parse(init!.body as string);
      return jsonResponse({ invoice: body });
    }
    if (path.match(/^\/api\/invoices\/[^/]+\/send$/)) {
      return jsonResponse({});
    }
    return jsonResponse({});
  });
}

async function renderComposer(options: UseInvoiceComposerOptions) {
  const ref: { current: ReturnType<typeof useInvoiceComposer> | null } = { current: null };

  function HookHost() {
    ref.current = useInvoiceComposer(options);
    return null;
  }

  await act(async () => {
    TestRenderer.create(<HookHost />);
    await Promise.resolve();
    await Promise.resolve();
  });

  return ref;
}

describe("useInvoiceComposer", () => {
  beforeEach(() => {
    mockApiFetch.mockReset();
    mockRouterReplace.mockReset();
    setupApiFetch();
  });

  it("seeds focusField from initialFocusField (AC6.3)", async () => {
    const ref = await renderComposer({ mode: "create", initialFocusField: "exchangeRate" });
    expect(ref.current!.focusField).toBe("exchangeRate");
  });

  it("starts with focusField null when no initialFocusField is given (AC6.3)", async () => {
    const ref = await renderComposer({ mode: "create" });
    expect(ref.current!.focusField).toBeNull();
  });

  it("selecting a saved partner never turns e-mail sending on (INV-2)", async () => {
    const ref = await renderComposer({ mode: "create" });

    await act(async () => {
      ref.current!.handleSelectClient(CLIENT);
    });

    expect(ref.current!.emailOnSend).toBe(false);
    expect(ref.current!.clientName).toBe("Tech Solutions Kft.");
    expect(ref.current!.clientId).toBe("client-1");
  });

  it("choosing a partner fills exactly what applyClientToFormFields fills, and nothing else", async () => {
    const { applyClientToFormFields } = require("@/lib/invoices/client-form-fields");
    const ref = await renderComposer({ mode: "create" });
    const before = {
      currency: ref.current!.currency,
      paymentMethod: ref.current!.paymentMethod,
      deadlineDays: ref.current!.deadlineDays,
      language: ref.current!.language,
    };

    await act(async () => {
      ref.current!.handleSelectClient(CLIENT);
    });

    const expected = applyClientToFormFields(CLIENT);
    expect({
      clientId: ref.current!.clientId,
      clientName: ref.current!.clientName,
      clientTaxNumber: ref.current!.clientTaxNumber,
      clientEmail: ref.current!.clientEmail,
      clientCountry: ref.current!.clientCountry,
      clientZip: ref.current!.clientZip,
      clientCity: ref.current!.clientCity,
      clientAddress: ref.current!.clientAddress,
      clientEuVatNumber: ref.current!.clientEuVatNumber,
    }).toEqual(expected);
    // No last-invoice defaults: terms stay as they were.
    expect({
      currency: ref.current!.currency,
      paymentMethod: ref.current!.paymentMethod,
      deadlineDays: ref.current!.deadlineDays,
      language: ref.current!.language,
    }).toEqual(before);
  });

  describe("partner suggestion prefill (handleSelectSuggestion)", () => {
    const SUGGESTION = {
      partner: { clientId: "client-1", name: "Tech Solutions Kft.", taxNumber: "12345678-1-23", city: "Budapest" },
      invoiceCount: 3,
      lastIssueDate: "2020-01-05",
      latestInvoiceId: "old",
      usual: {
        currency: "EUR",
        language: "en" as const,
        paymentMethod: "cash" as const,
        paymentTermDays: 15,
        vat: { rate: 0 as const, category: "AAM" as const },
        lineItems: [
          { description: "Fejlesztés", quantity: 3, unit: "óra", unitPrice: 9000, vatRate: 0 as const, vatCategory: "AAM" as const },
        ],
      },
    };

    it("fills the partner and the usual settings, term from TODAY, MNB rate for today", async () => {
      const { todayIso, addDaysIso } = require("@/components/invoices/composer/useInvoiceComposer");
      const base = mockApiFetch.getMockImplementation()!;
      mockApiFetch.mockImplementation(((path: string, init?: RequestInit) => {
        if (path.startsWith("/api/exchange-rates?")) {
          return Promise.resolve({ rate: 395.5, rateDate: todayIso() });
        }
        return base(path, init);
      }) as never);
      const ref = await renderComposer({ mode: "create" });

      await act(async () => {
        ref.current!.handleSelectSuggestion(SUGGESTION);
        await Promise.resolve();
        await Promise.resolve();
      });

      const c = ref.current!;
      expect(c.clientId).toBe("client-1");
      expect(c.clientName).toBe("Tech Solutions Kft.");
      expect(c.currency).toBe("EUR");
      expect(c.language).toBe("en");
      expect(c.paymentMethod).toBe("cash");
      expect(c.deadlineDays).toBe(15);
      // dates are today-based, never the old invoice's
      expect(c.issueDate).toBe(todayIso());
      expect(c.dueDate).toBe(addDaysIso(todayIso(), 15));
      expect(JSON.stringify([c.issueDate, c.dueDate, c.fulfillmentDate])).not.toContain("2020");
      const rateCall = mockApiFetch.mock.calls.map((x) => x[0] as string).find((u) => u.startsWith("/api/exchange-rates?"));
      expect(rateCall).toContain("currency=EUR");
      expect(rateCall).toContain(`date=${todayIso()}`);
      expect(c.exchangeRate).toBe("395.5");
      // the untouched starter line takes the usual VAT treatment, but no items were added
      expect(c.lineItems).toHaveLength(1);
      expect(c.lineItems[0]).toMatchObject({ description: "", vatRate: 0, vatCategory: "AAM" });
      expect(c.emailOnSend).toBe(false);
    });

    it("offers the previous items and only adds them on loadPreviousItems (replacing the empty starter line)", async () => {
      const ref = await renderComposer({ mode: "create" });
      await act(async () => {
        ref.current!.handleSelectSuggestion(SUGGESTION);
      });
      expect(ref.current!.previousItems).toHaveLength(1);
      expect(ref.current!.lineItems.map((l) => l.description)).toEqual([""]);

      await act(async () => {
        ref.current!.loadPreviousItems();
      });
      expect(ref.current!.lineItems).toHaveLength(1);
      expect(ref.current!.lineItems[0]).toMatchObject({ description: "Fejlesztés", quantity: 3, unitPrice: 9000, unit: "óra" });
      expect(ref.current!.previousItems).toEqual([]);
    });

    it("appends after lines the person already typed, and prefilled values stay editable", async () => {
      const ref = await renderComposer({ mode: "create" });
      await act(async () => {
        ref.current!.handleSelectSuggestion(SUGGESTION);
      });
      await act(async () => {
        ref.current!.updateLineItem(ref.current!.lineItems[0].id, { description: "Saját", unitPrice: 5 });
        ref.current!.setCurrency("HUF");
        ref.current!.setPaymentMethod("transfer");
      });
      await act(async () => {
        ref.current!.loadPreviousItems();
      });
      expect(ref.current!.lineItems.map((l) => l.description)).toEqual(["Saját", "Fejlesztés"]);
      expect(ref.current!.currency).toBe("HUF");
      expect(ref.current!.paymentMethod).toBe("transfer");
    });

    it("picking a plain saved partner afterwards withdraws the previous-items offer", async () => {
      const ref = await renderComposer({ mode: "create" });
      await act(async () => {
        ref.current!.handleSelectSuggestion(SUGGESTION);
      });
      await act(async () => {
        ref.current!.handleSelectClient(CLIENT);
      });
      expect(ref.current!.previousItems).toEqual([]);
    });
  });

  it("has no saved-at time until a save actually succeeds (INV-1)", async () => {
    const ref = await renderComposer({ mode: "create" });

    act(() => {
      ref.current!.setClientName("Acme Kft.");
    });
    expect(ref.current!.savedAt).toBeNull();
    expect(ref.current!.isDirty).toBe(true);
  });

  it("draft save sets savedAt and does not navigate away", async () => {
    const ref = await renderComposer({ mode: "create" });

    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás", unitPrice: 1000 })]);
    });

    await act(async () => {
      await ref.current!.save("draft");
    });

    expect(ref.current!.savedAt).not.toBeNull();
    expect(ref.current!.isDirty).toBe(false);
    expect(mockRouterReplace).not.toHaveBeenCalled();
    const invoiceCall = mockApiFetch.mock.calls.find(([path]) => path === "/api/invoices");
    const body = JSON.parse((invoiceCall![1] as RequestInit).body as string);
    expect(body.status).toBe("draft");
  });

  it("'finalize' saves status unpaid and never calls the send endpoint (INV-15)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setClientZip("1011");
      ref.current!.setClientCity("Budapest");
      ref.current!.setClientAddress("Fő utca 1.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás", unitPrice: 1000 })]);
    });

    await act(async () => {
      await ref.current!.save("finalize");
    });

    const invoiceCall = mockApiFetch.mock.calls.find(([path]) => path === "/api/invoices");
    const body = JSON.parse((invoiceCall![1] as RequestInit).body as string);
    expect(body.status).toBe("unpaid");
    expect(mockApiFetch.mock.calls.some(([path]) => String(path).endsWith("/send"))).toBe(false);
    expect(mockRouterReplace).toHaveBeenCalledWith(
      expect.stringContaining(String(body.id))
    );
  });

  it("remembers a new product after issuing — and only then; the buyer is saved server-side", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Teljesen Új Kft.");
      ref.current!.setClientTaxNumber("77777777-2-41");
      ref.current!.setClientZip("1011");
      ref.current!.setClientCity("Budapest");
      ref.current!.setClientAddress("Fő utca 1.");
      ref.current!.setLineItems([makeLineItem({ description: "Egyedi szolgáltatás", unitPrice: 5000 })]);
    });

    await act(async () => {
      await ref.current!.save("draft");
    });
    const writesAfterDraft = mockApiFetch.mock.calls.filter(
      ([path, init]) => (path === "/api/clients" || path === "/api/products") && (init as RequestInit | undefined)?.method === "POST"
    );
    expect(writesAfterDraft).toHaveLength(0);

    await act(async () => {
      await ref.current!.save("finalize");
    });
    const posted = (path: string) =>
      mockApiFetch.mock.calls
        .filter(([p, init]) => p === path && (init as RequestInit | undefined)?.method === "POST")
        .map(([, init]) => JSON.parse((init as RequestInit).body as string));
    // The buyer is saved as a partner by the server when the invoice is issued
    // (lib/clients/auto-save.ts) — a client-side POST would create a duplicate.
    expect(posted("/api/clients")).toEqual([]);
    expect(posted("/api/products")).toEqual([expect.objectContaining({ name: "Egyedi szolgáltatás", unitPrice: 5000 })]);
  });

  it("hands the server's partner auto-save result to the post-issue screen", async () => {
    setupApiFetch({ partnerAutoSave: { action: "created", clientId: "c-new", changed: [] } });
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setClientZip("1011");
      ref.current!.setClientCity("Budapest");
      ref.current!.setClientAddress("Fő utca 1.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás", unitPrice: 1000 })]);
    });
    await act(async () => {
      await ref.current!.save("finalize");
    });
    const invoiceCall = mockApiFetch.mock.calls.find(([path]) => path === "/api/invoices");
    const id = JSON.parse((invoiceCall![1] as RequestInit).body as string).id;
    expect(takePartnerAutoSaveNotice(id)).toMatchObject({ kind: "created", clientId: "c-new", name: "Acme Kft." });
  });

  async function issueWithEmail(clients: Client[]) {
    setupApiFetch({ clients, partnerAutoSave: { action: "unchanged", clientId: "client-1" } });
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Tech Solutions Kft.");
      ref.current!.setClientEmail("new@example.com");
      ref.current!.setClientZip("1011");
      ref.current!.setClientCity("Budapest");
      ref.current!.setClientAddress("Fő utca 1.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás", unitPrice: 1000 })]);
    });
    await act(async () => {
      await ref.current!.save("finalize");
    });
    await act(async () => {
      await Promise.resolve();
    });
    return mockApiFetch.mock.calls.filter(([p, init]) => p === "/api/clients/client-1" && (init as RequestInit | undefined)?.method === "PATCH");
  }

  it("fills the typed e-mail on an existing partner that has none", async () => {
    const patches = await issueWithEmail([{ ...CLIENT, email: undefined }]);
    expect(patches).toHaveLength(1);
    expect(JSON.parse((patches[0][1] as RequestInit).body as string)).toEqual({ email: "new@example.com" });
  });

  it("never overwrites an existing partner's e-mail", async () => {
    expect(await issueWithEmail([CLIENT])).toHaveLength(0);
  });

  it("'finalizeAndSend' saves status sent and calls the send endpoint (INV-15)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setClientEmail("acme@example.com");
      ref.current!.setEmailOnSend(true);
      ref.current!.setClientZip("1011");
      ref.current!.setClientCity("Budapest");
      ref.current!.setClientAddress("Fő utca 1.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás", unitPrice: 1000 })]);
    });

    await act(async () => {
      await ref.current!.save("finalizeAndSend");
    });

    const invoiceCall = mockApiFetch.mock.calls.find(([path]) => path === "/api/invoices");
    const body = JSON.parse((invoiceCall![1] as RequestInit).body as string);
    expect(body.status).toBe("sent");
    expect(mockApiFetch.mock.calls.some(([path]) => String(path).endsWith("/send"))).toBe(true);
    expect(mockRouterReplace).toHaveBeenCalled();
  });

  it("never submits to NAV from the client — finalization submits server-side (no opt-in toggle)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setClientEmail("acme@example.com");
      ref.current!.setEmailOnSend(true);
      ref.current!.setClientZip("1011");
      ref.current!.setClientCity("Budapest");
      ref.current!.setClientAddress("Fő utca 1.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás", unitPrice: 1000 })]);
    });

    await act(async () => {
      await ref.current!.save("finalizeAndSend");
    });
    await act(async () => {
      await ref.current!.save("finalize");
    });

    expect(mockApiFetch.mock.calls.some(([path]) => path === "/api/nav/submit")).toBe(false);
    expect("navEnabled" in ref.current!).toBe(false);
  });

  it("blocks 'finalize' and points at the partner step with the address panel open when the buyer address is incomplete (Áfa tv. 169. § e)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás", unitPrice: 1000 })]);
    });

    let result: unknown;
    await act(async () => {
      result = await ref.current!.save("finalize");
    });

    expect(result).toBeUndefined();
    expect(ref.current!.step).toBe("partner");
    expect(ref.current!.errors.buyerAddress).toBeTruthy();
    expect(ref.current!.showClientDetails).toBe(true);
    expect(ref.current!.focusField).toBe("clientZip");
    expect(mockApiFetch).not.toHaveBeenCalledWith(
      "/api/invoices",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("allows 'draft' saves with no buyer address at all", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás", unitPrice: 1000 })]);
    });

    let result: unknown;
    await act(async () => {
      result = await ref.current!.save("draft");
    });

    expect(result).toBeTruthy();
    expect(ref.current!.errors.buyerAddress).toBeFalsy();
  });

  it("never requires a buyer address for a proforma (díjbekérő)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setDocumentType("proforma");
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás", unitPrice: 1000 })]);
    });

    let result: unknown;
    await act(async () => {
      result = await ref.current!.save("finalize");
    });

    expect(result).toBeTruthy();
    expect(ref.current!.errors.buyerAddress).toBeFalsy();
  });

  it("blocks save and points at the partner step when the partner name is empty (INV-4)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás" })]);
    });

    let result: unknown;
    await act(async () => {
      result = await ref.current!.save("draft");
    });

    expect(result).toBeUndefined();
    expect(ref.current!.step).toBe("partner");
    expect(ref.current!.errors.partner).toBeTruthy();
    expect(ref.current!.focusField).toBe("clientName");
  });

  it("blocks save and points at the items step when no line item has a description (INV-4)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
    });

    let result: unknown;
    await act(async () => {
      result = await ref.current!.save("draft");
    });

    expect(result).toBeUndefined();
    expect(ref.current!.step).toBe("items");
    expect(ref.current!.errors.lineItems).toBeTruthy();
  });

  it("blocks save when the due date is before the issue date (INV-8)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás" })]);
      ref.current!.setIssueDate("2026-09-20");
      ref.current!.setDueDate("2026-09-10");
    });

    let result: unknown;
    await act(async () => {
      result = await ref.current!.save("draft");
    });

    expect(result).toBeUndefined();
    expect(ref.current!.errors.dueDate).toBeTruthy();
  });

  it("applies company defaults (currency, payment method, bank account, VAT-exempt line) once loaded", async () => {
    setupApiFetch({
      company: {
        id: "c1",
        userId: "u1",
        name: "Demo Kft.",
        vatExempt: true,
        bankAccount: "12345678-12345678-12345678",
        defaultCurrency: "EUR",
        defaultPaymentMethod: "cash",
        defaultPaymentTermDays: 15,
        createdAt: "",
        updatedAt: "",
      },
    });

    const ref = await renderComposer({ mode: "create" });

    expect(ref.current!.currency).toBe("EUR");
    expect(ref.current!.paymentMethod).toBe("cash");
    expect(ref.current!.bankAccount).toBe("12345678-12345678-12345678");
    expect(ref.current!.deadlineDays).toBe(15);
    expect(ref.current!.lineItems[0].vatCategory).toBe("AAM");
  });

  it("companyProfileIncomplete is true when the loaded company is missing required fields (default fixture: no taxNumber/address)", async () => {
    const ref = await renderComposer({ mode: "create" });
    expect(ref.current!.companyProfileIncomplete).toBe(true);
  });

  it("companyProfileIncomplete is false once every required field is present", async () => {
    setupApiFetch({
      company: {
        id: "c1",
        userId: "u1",
        name: "Demo Kft.",
        taxNumber: "12345678-1-23",
        zipCode: "1011",
        city: "Budapest",
        address: "Fő utca 1.",
        vatExempt: false,
        createdAt: "",
        updatedAt: "",
      },
    });
    const ref = await renderComposer({ mode: "create" });
    expect(ref.current!.companyProfileIncomplete).toBe(false);
  });

  it("starts a new invoice from the company's billing defaults (VAT rate, note, payment, term)", async () => {
    setupApiFetch({
      company: {
        id: "c1", userId: "u1", name: "Demo Kft.", vatExempt: false, createdAt: "", updatedAt: "",
        defaultVatRate: 18, defaultNote: "Köszönjük!", defaultPaymentMethod: "card", defaultPaymentTermDays: 15,
      },
    });
    const ref = await renderComposer({ mode: "create" });
    expect(ref.current!.lineItems[0].vatRate).toBe(18);
    expect(ref.current!.notes).toBe("Köszönjük!");
    expect(ref.current!.paymentMethod).toBe("card");
    expect(ref.current!.deadlineDays).toBe(15);
    act(() => ref.current!.addLineItem());
    expect(ref.current!.lineItems[1].vatRate).toBe(18);
  });

  it("shows the buyer details and the dates/payment block from the start (no collapsed toggle)", async () => {
    const ref = await renderComposer({ mode: "create" });
    expect(ref.current!.showClientDetails).toBe(true);
    expect(ref.current!.showDatesPayment).toBe(true);
  });

  it("edit mode seeds state from the loaded invoice and does not apply company defaults", async () => {
    const invoice = makeInvoice({
      id: "inv-42",
      status: "draft",
      clientName: "Existing Kft.",
      currency: "EUR",
      paymentMethod: "card",
    });

    const ref = await renderComposer({ mode: "edit", invoice });

    expect(ref.current!.clientName).toBe("Existing Kft.");
    expect(ref.current!.currency).toBe("EUR");
    expect(ref.current!.paymentMethod).toBe("card");
    expect(ref.current!.documentTabsDisabled).toBe(false);
  });

  it("locks the document type once the invoice is no longer a draft", async () => {
    const ref = await renderComposer({
      mode: "edit",
      invoice: makeInvoice({ id: "inv-43", status: "unpaid", invoiceNumber: "INV-1" }),
    });
    expect(ref.current!.documentTabsDisabled).toBe(true);
  });

  // AC9: edit mode initializes fulfillmentDate from the invoice, falling
  // back to issueDate only when the invoice has none.
  it("edit mode initializes fulfillmentDate from invoice.fulfillmentDate when set (AC9)", async () => {
    const invoice = makeInvoice({
      id: "inv-43",
      issueDate: "2026-09-01",
      fulfillmentDate: "2026-09-12",
    });

    const ref = await renderComposer({ mode: "edit", invoice });

    expect(ref.current!.fulfillmentDate).toBe("2026-09-12");
  });

  it("edit mode falls back to issueDate when the invoice has no fulfillmentDate (AC9)", async () => {
    const invoice = makeInvoice({
      id: "inv-44",
      issueDate: "2026-09-01",
      fulfillmentDate: undefined,
    });

    const ref = await renderComposer({ mode: "edit", invoice });

    expect(ref.current!.fulfillmentDate).toBe("2026-09-01");
  });

  it("changing fulfillmentDate marks the composer dirty (AC9)", async () => {
    const ref = await renderComposer({ mode: "create" });
    expect(ref.current!.isDirty).toBe(false);

    act(() => {
      ref.current!.setFulfillmentDate("2026-09-12");
    });

    expect(ref.current!.fulfillmentDate).toBe("2026-09-12");
    expect(ref.current!.isDirty).toBe(true);
  });

  // AC8: the save payload and the live-preview draftInvoice both carry
  // fulfillmentDate (trimmed; undefined when blank).
  it("save payload and draftInvoice carry the trimmed fulfillmentDate (AC8)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás", unitPrice: 1000 })]);
      ref.current!.setFulfillmentDate("  2026-09-12  ");
    });

    expect(ref.current!.draftInvoice.fulfillmentDate).toBe("2026-09-12");

    await act(async () => {
      await ref.current!.save("draft");
    });

    const invoiceCall = mockApiFetch.mock.calls.find(([path]) => path === "/api/invoices");
    const body = JSON.parse((invoiceCall![1] as RequestInit).body as string);
    expect(body.fulfillmentDate).toBe("2026-09-12");
  });

  it("save payload and draftInvoice omit fulfillmentDate when blank (AC8)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás", unitPrice: 1000 })]);
      ref.current!.setFulfillmentDate("   ");
    });

    expect(ref.current!.draftInvoice.fulfillmentDate).toBeUndefined();

    await act(async () => {
      await ref.current!.save("draft");
    });

    const invoiceCall = mockApiFetch.mock.calls.find(([path]) => path === "/api/invoices");
    const body = JSON.parse((invoiceCall![1] as RequestInit).body as string);
    expect(body.fulfillmentDate).toBeUndefined();
  });

  describe("recurring-origin draft", () => {
    const origin = { periodDate: "2026-11-30", templateId: "t1" };

    it("starts with an empty fulfilment date (no issue-date fallback) and requires it", async () => {
      const ref = await renderComposer({
        mode: "edit",
        invoice: makeInvoice({ id: "d1", status: "draft", issueDate: "2026-11-30", fulfillmentDate: undefined, recurringOrigin: origin }),
      });
      expect(ref.current!.fulfillmentDate).toBe("");
      expect(ref.current!.fulfillmentRequired).toBe(true);
      expect(ref.current!.recurringOrigin).toEqual(origin);
    });

    it("does not require it for an ordinary draft", async () => {
      const ref = await renderComposer({
        mode: "edit",
        invoice: makeInvoice({ id: "d2", status: "draft", issueDate: "2026-11-30", fulfillmentDate: undefined }),
      });
      expect(ref.current!.fulfillmentDate).toBe("2026-11-30");
      expect(ref.current!.fulfillmentRequired).toBe(false);
    });

    it("blocks issuing without the date, but still saves a draft", async () => {
      const ref = await renderComposer({
        mode: "edit",
        invoice: makeInvoice({
          id: "d1",
          status: "draft",
          fulfillmentDate: undefined,
          clientName: "Acme Kft.",
          recurringOrigin: origin,
        }),
      });
      await act(async () => {
        await ref.current!.save("finalize");
      });
      expect(ref.current!.errors.fulfillmentDate).toBe("recurring.fulfillmentRequired");
      const saves = () => mockApiFetch.mock.calls.filter(([path]) => String(path) === "/api/invoices" || /^\/api\/invoices\/d1/.test(String(path)));
      expect(saves()).toHaveLength(0);

      await act(async () => {
        await ref.current!.save("draft");
      });
      expect(saves().length).toBeGreaterThan(0);
    });

    it("shows the dates the server will use when the issue date is stale", async () => {
      const ref = await renderComposer({
        mode: "edit",
        invoice: makeInvoice({
          id: "d1",
          status: "draft",
          issueDate: "2020-01-10",
          dueDate: "2020-01-18",
          fulfillmentDate: "2020-01-10",
          recurringOrigin: origin,
        }),
      });
      const dates = ref.current!.recurringIssueDates!;
      expect(dates.shifted).toBe(true);
      expect(dates.issueDate >= "2026-12-06").toBe(true);
      expect(daysBetweenForTest(dates.issueDate, dates.dueDate)).toBe(8);
    });
  });

  it("clears the partner error banner as soon as a name is typed (spec §2.6)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás" })]);
    });
    await act(async () => {
      await ref.current!.save("draft");
    });
    expect(ref.current!.errors.partner).toBeTruthy();

    act(() => {
      ref.current!.setClientName("Acme Kft.");
    });
    expect(ref.current!.errors.partner).toBeFalsy();
  });

  it("clears the line-items error banner as soon as a description is added (spec §2.6)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
    });
    await act(async () => {
      await ref.current!.save("draft");
    });
    expect(ref.current!.errors.lineItems).toBeTruthy();

    act(() => {
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás" })]);
    });
    expect(ref.current!.errors.lineItems).toBeFalsy();
  });

  it("clears the due-date error banner once the date is fixed (INV-8)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás" })]);
      ref.current!.setIssueDate("2026-09-20");
      ref.current!.setDueDate("2026-09-10");
    });
    await act(async () => {
      await ref.current!.save("draft");
    });
    expect(ref.current!.errors.dueDate).toBeTruthy();

    act(() => {
      ref.current!.setDueDate("2026-09-25");
    });
    expect(ref.current!.errors.dueDate).toBeFalsy();
  });

  it("blocks save for a non-HUF invoice with an empty exchange rate (AC13)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás" })]);
      ref.current!.setCurrency("EUR");
    });

    let result;
    await act(async () => {
      result = await ref.current!.save("draft");
    });

    expect(result).toBeUndefined();
    expect(ref.current!.errors.partner).toBeTruthy();
    expect(ref.current!.step).toBe("partner");
    expect(mockApiFetch).not.toHaveBeenCalledWith(
      "/api/invoices",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("shows a translated companyProfileIncomplete message (not the raw English API error) when finalize is refused server-side", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      // A complete buyer address, so the client-side buyer-address gate
      // (Áfa tv. 169. § e) passes and the save actually reaches the server.
      ref.current!.setClientZip("1011");
      ref.current!.setClientCity("Budapest");
      ref.current!.setClientAddress("Fő utca 1.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás" })]);
    });

    mockApiFetch.mockImplementation((path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (path === "/api/invoices" && method === "POST") {
        return Promise.reject(
          new ApiError("Company profile is incomplete.", 422, "companyProfileIncomplete")
        );
      }
      return jsonResponse({});
    });

    let result;
    await act(async () => {
      result = await ref.current!.save("finalize");
    });

    expect(result).toBeUndefined();
    expect(ref.current!.saveError).toBe("invoices.composer.companyProfileIncomplete");
  });

  describe("plan limit (402 planLimitReached)", () => {
    async function fillAndFinalizeWith402() {
      const ref = await renderComposer({ mode: "create" });
      act(() => {
        ref.current!.setClientName("Acme Kft.");
        ref.current!.setClientZip("1011");
        ref.current!.setClientCity("Budapest");
        ref.current!.setClientAddress("Fő utca 1.");
        ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás" })]);
      });
      const posts: { status: string }[] = [];
      mockApiFetch.mockImplementation((path: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        if (path === "/api/invoices" && method === "POST") {
          const body = JSON.parse(init!.body as string);
          posts.push({ status: body.status });
          if (body.status !== "draft") {
            return Promise.reject(new ApiError("limit", 402, "planLimitReached", { code: "planLimitReached", limit: 15 }));
          }
          return jsonResponse({ invoice: { ...body, invoiceNumber: "" } });
        }
        return jsonResponse({});
      });
      let result;
      await act(async () => {
        result = await ref.current!.save("finalize");
      });
      return { ref, result, posts };
    }

    it("exposes the limit instead of a generic save error, and keeps the work as a draft", async () => {
      const { ref, result, posts } = await fillAndFinalizeWith402();
      expect(result).toBeUndefined();
      expect(ref.current!.planLimitHit).toEqual({ limit: 15 });
      expect(ref.current!.saveError).toBeNull();
      expect(posts).toHaveLength(2);
      expect(posts[0].status).not.toBe("draft");
      expect(posts[1].status).toBe("draft");
      expect(mockRouterReplace).not.toHaveBeenCalled();
    });

    it("dismissPlanLimit clears it", async () => {
      const { ref } = await fillAndFinalizeWith402();
      act(() => ref.current!.dismissPlanLimit());
      expect(ref.current!.planLimitHit).toBeNull();
    });
  });

  it("shows a translated message (not the raw English API error) when the send call itself fails with a known code", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setClientEmail("acme@example.com");
      ref.current!.setEmailOnSend(true);
      ref.current!.setClientZip("1011");
      ref.current!.setClientCity("Budapest");
      ref.current!.setClientAddress("Fő utca 1.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás", unitPrice: 1000 })]);
    });

    mockApiFetch.mockImplementation((path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (path === "/api/invoices" && method === "POST") {
        return jsonResponse({ invoice: makeInvoice({ id: "new-inv", status: "draft" }) });
      }
      if (path.match(/^\/api\/invoices\/[^/]+\/send$/)) {
        return Promise.reject(new ApiError("535 Authentication failed", 502, "emailSendFailed"));
      }
      return jsonResponse({});
    });

    let result;
    await act(async () => {
      result = await ref.current!.save("finalizeAndSend");
    });

    expect(result).toBeUndefined();
    expect(ref.current!.saveError).toBe("invoices.errors.emailSendFailed");
    expect(ref.current!.saveError).not.toContain("535");
  });

  it("falls back to the generic saveFailed translation (never the raw error) for an unrecognized/network failure", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setClientZip("1011");
      ref.current!.setClientCity("Budapest");
      ref.current!.setClientAddress("Fő utca 1.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás" })]);
    });

    mockApiFetch.mockImplementation((path: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (path === "/api/invoices" && method === "POST") {
        return Promise.reject(new Error("Failed to fetch"));
      }
      return jsonResponse({});
    });

    let result;
    await act(async () => {
      result = await ref.current!.save("draft");
    });

    expect(result).toBeUndefined();
    expect(ref.current!.saveError).toBe("invoices.errors.saveFailed");
  });

  it("saves a non-HUF invoice once a valid exchange rate is entered (AC13)", async () => {
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setClientName("Acme Kft.");
      ref.current!.setLineItems([makeLineItem({ description: "Tanácsadás" })]);
      ref.current!.setCurrency("EUR");
      ref.current!.setExchangeRate("390,5");
    });

    let result;
    await act(async () => {
      result = await ref.current!.save("draft");
    });

    expect(result).toBeTruthy();
    expect(ref.current!.errors.partner).toBeFalsy();
    // Regression: a comma-decimal rate must reach the saved payload as the
    // parsed number (390.5), never NaN/undefined — Number("390,5") is NaN,
    // which JSON.stringify silently drops to null.
    const invoiceCall = mockApiFetch.mock.calls.find(([path]) => path === "/api/invoices");
    const body = JSON.parse((invoiceCall![1] as RequestInit).body as string);
    expect(body.exchangeRate).toBe(390.5);
  });

  it("selects the client from ?clientId= on mount in create mode", async () => {
    const ref = await renderComposer({ mode: "create", initialClientId: "client-1" });
    expect(ref.current!.clientName).toBe("Tech Solutions Kft.");
    expect(ref.current!.clientId).toBe("client-1");
  });
});

// Owner request: "az árfolyamot mindig valami külső helyről kérje le, mint
// a számlázz.hu" — the composer auto-fetches the MNB rate instead of
// requiring the user to type it. These tests own that surface end to end;
// the main describe block above deliberately rejects /api/exchange-rates by
// default so it stays independent of this behaviour.
describe("useInvoiceComposer — MNB exchange rate auto-fetch", () => {
  beforeEach(() => {
    mockApiFetch.mockReset();
    mockRouterReplace.mockReset();
    setupApiFetch();
  });

  function mockExchangeRateSuccess(rate: number, rateDate: string) {
    mockApiFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path.startsWith("/api/exchange-rates?")) {
        return jsonResponse({ currency: "EUR", rate, rateDate, source: "MNB" });
      }
      // Fall back to the shared setup for everything else.
      const method = init?.method ?? "GET";
      if (path === "/api/clients") return jsonResponse({ clients: [CLIENT] });
      if (path === "/api/products") return jsonResponse({ products: [] });
      if (path === "/api/companies") {
        return jsonResponse({
          company: { id: "c1", userId: "u1", name: "Demo Kft.", vatExempt: false, createdAt: "", updatedAt: "" },
        });
      }
      if (path.startsWith("/api/invoices?")) {
        return jsonResponse({
          invoices: [],
          total: 0,
          limit: 20,
          offset: 0,
          stats: { count: 0, thisMonthCount: 0, monthlyTotal: 0 },
        });
      }
      if (path === "/api/invoices" && method === "POST") {
        const body = JSON.parse(init!.body as string);
        return jsonResponse({ invoice: { ...body, invoiceNumber: "INV-2026-100" } });
      }
      return jsonResponse({});
    });
  }

  it("fetches and fills the rate as soon as the currency changes away from HUF", async () => {
    mockExchangeRateSuccess(397.5, "2026-09-22");
    const ref = await renderComposer({ mode: "create" });

    await act(async () => {
      ref.current!.setCurrency("EUR");
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(ref.current!.exchangeRate).toBe("397.5");
    expect(ref.current!.exchangeRateSource).toBe("mnb");
    expect(ref.current!.exchangeRateAsOf).toBe("2026-09-22");
    expect(mockApiFetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/exchange-rates?currency=EUR&date=")
    );
  });

  it("re-fetches when the fulfillment date changes for an already-non-HUF invoice", async () => {
    mockExchangeRateSuccess(397.5, "2026-09-22");
    const ref = await renderComposer({ mode: "create" });

    await act(async () => {
      ref.current!.setCurrency("EUR");
      await Promise.resolve();
      await Promise.resolve();
    });
    mockApiFetch.mockClear();
    mockExchangeRateSuccess(396.8, "2026-09-18");

    await act(async () => {
      ref.current!.setFulfillmentDate("2026-09-18");
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(ref.current!.exchangeRate).toBe("396.8");
    expect(ref.current!.exchangeRateAsOf).toBe("2026-09-18");
    expect(mockApiFetch).toHaveBeenCalledWith(
      expect.stringContaining("date=2026-09-18")
    );
  });

  it("fetches for the issue date when the fulfillment date is cleared (Áfa tv. 80. § fallback)", async () => {
    mockExchangeRateSuccess(397.5, "2026-09-22");
    const ref = await renderComposer({ mode: "create" });

    await act(async () => {
      ref.current!.setIssueDate("2026-09-20");
      ref.current!.setFulfillmentDate("");
      ref.current!.setCurrency("EUR");
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockApiFetch).toHaveBeenCalledWith(
      expect.stringContaining("date=2026-09-20")
    );
  });

  it("never overwrites a manually-typed rate with a fetch response, and marks it as manual", async () => {
    mockExchangeRateSuccess(397.5, "2026-09-22");
    const ref = await renderComposer({ mode: "create" });

    await act(async () => {
      ref.current!.setCurrency("EUR");
      await Promise.resolve();
      await Promise.resolve();
    });
    act(() => {
      ref.current!.setExchangeRate("400");
    });

    expect(ref.current!.exchangeRate).toBe("400");
    expect(ref.current!.exchangeRateSource).toBe("manual");
  });

  it("shows a Hungarian error and stops loading when the fetch fails", async () => {
    // Default setupApiFetch() rejects /api/exchange-rates.
    const ref = await renderComposer({ mode: "create" });

    await act(async () => {
      ref.current!.setCurrency("EUR");
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(ref.current!.exchangeRateFetchError).toBeTruthy();
    expect(ref.current!.exchangeRateLoading).toBe(false);
    expect(ref.current!.exchangeRateSource).not.toBe("mnb");
  });

  it("keeps a manually-typed rate even when a later fetch (triggered by a date change) fails", async () => {
    // Default setupApiFetch() rejects /api/exchange-rates.
    const ref = await renderComposer({ mode: "create" });

    await act(async () => {
      ref.current!.setCurrency("EUR");
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(ref.current!.exchangeRateFetchError).toBeTruthy();

    act(() => {
      ref.current!.setExchangeRate("400");
    });
    expect(ref.current!.exchangeRateFetchError).toBeNull();

    await act(async () => {
      ref.current!.setFulfillmentDate("2026-09-18");
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(ref.current!.exchangeRate).toBe("400");
    expect(ref.current!.exchangeRateFetchError).toBeTruthy();
    expect(ref.current!.exchangeRateLoading).toBe(false);
  });

  it("clears the source/caption when currency switches back to HUF", async () => {
    mockExchangeRateSuccess(397.5, "2026-09-22");
    const ref = await renderComposer({ mode: "create" });

    await act(async () => {
      ref.current!.setCurrency("EUR");
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(ref.current!.exchangeRateSource).toBe("mnb");

    act(() => {
      ref.current!.setCurrency("HUF");
    });

    expect(ref.current!.exchangeRateSource).toBeNull();
  });

  it("does not overwrite an already-valid manual rate when opening the edit screen (no surprise fetch on mount)", async () => {
    mockExchangeRateSuccess(999, "2026-09-22"); // would be an obvious tell if this got applied
    const invoice = makeInvoice({
      id: "inv-1",
      currency: "EUR",
      exchangeRate: 390.5,
      status: "draft",
    });

    const ref = await renderComposer({ mode: "edit", invoice });

    expect(ref.current!.exchangeRate).toBe("390.5");
    expect(ref.current!.exchangeRateSource).toBe("manual");
    expect(mockApiFetch).not.toHaveBeenCalledWith(
      expect.stringContaining("/api/exchange-rates?")
    );
  });
});

describe("goToNextStep — the wizard refuses to walk past a required field", () => {
  beforeEach(() => {
    setupApiFetch();
  });

  it("stays on the partner step and surfaces the error when no partner is set", async () => {
    const ref = await renderComposer({ mode: "create" });

    await act(async () => {
      ref.current!.goToNextStep();
    });

    expect(ref.current!.step).toBe("partner");
    expect(ref.current!.errors.partner).toBe("invoices.errors.clientRequired");
    expect(ref.current!.focusField).toBe("clientName");
  });

  it("advances once the partner is filled in, clearing the error", async () => {
    const ref = await renderComposer({ mode: "create" });

    await act(async () => {
      ref.current!.goToNextStep();
    });
    await act(async () => {
      ref.current!.setClientName("Tech Solutions Kft.");
    });
    await act(async () => {
      ref.current!.goToNextStep();
    });

    expect(ref.current!.step).toBe("items");
    expect(ref.current!.errors.partner).toBeUndefined();
  });

  it("blocks leaving the items step until a line item is described", async () => {
    const ref = await renderComposer({ mode: "create" });

    await act(async () => {
      ref.current!.setClientName("Tech Solutions Kft.");
    });
    await act(async () => {
      ref.current!.goToNextStep();
    });
    expect(ref.current!.step).toBe("items");

    await act(async () => {
      ref.current!.goToNextStep();
    });
    expect(ref.current!.step).toBe("items");
    expect(ref.current!.errors.lineItems).toBe("invoices.errors.lineItemRequired");
  });
});

describe("useInvoiceComposer totals", () => {
  beforeEach(() => {
    mockApiFetch.mockReset();
    setupApiFetch();
  });

  it("the bottom bar adds up the lines that will be issued, exactly like the paper", async () => {
    const ref = await renderComposer({ mode: "create" });
    const first = ref.current!.lineItems[0]!;
    await act(async () => {
      ref.current!.updateLineItem(first.id, { description: "Munka", quantity: 1, unitPrice: 1000, vatRate: 0, vatCategory: "AAM" });
      ref.current!.addLineItem();
    });
    const second = ref.current!.lineItems[1]!;
    await act(async () => {
      ref.current!.updateLineItem(second.id, { description: "", quantity: 2, unitPrice: 5000, vatRate: 0, vatCategory: "AAM" });
    });
    expect(ref.current!.totals.totalAmount).toBe(1000);
    expect(ref.current!.draftInvoice.lineItems).toHaveLength(1);
  });
});

function daysBetweenForTest(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}
