// components/invoices/composer/useInvoiceComposer.advance.test.tsx
// "Előleg levonása (N db nyitott előlegszámla)" — the composer's offer.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useInvoiceComposer, type UseInvoiceComposerOptions } from "@/components/invoices/composer/useInvoiceComposer";
import { apiFetch } from "@/lib/api/client";
import { makeInvoice, makeLineItem } from "@/__tests__/fixtures/invoices";
import type { Client } from "@/lib/clients/service";

jest.mock("expo-router", () => ({ router: { replace: jest.fn(), push: jest.fn() } }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("@/lib/api/client", () => ({
  apiFetch: jest.fn(),
  ApiError: jest.requireActual("@/lib/api/client").ApiError,
}));

const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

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

const offer = (id: string, number: string) => ({
  id,
  invoiceNumber: number,
  issueDate: "2026-03-01",
  currency: "HUF",
  gross: 127000,
  deductionLines: [
    makeLineItem({
      id: `ded-${id}`,
      description: `Előleg levonása – ${number}`,
      quantity: 1,
      unitPrice: -100000,
      advanceDeduction: {
        advanceInvoiceId: id,
        advanceInvoiceNumber: number,
        advancePaymentDate: "2026-03-05",
        advanceExchangeRate: 1,
      },
    }),
  ],
});

function setup(advances: unknown[] | Error) {
  mockApiFetch.mockReset();
  mockApiFetch.mockImplementation((path: string) => {
    if (path === "/api/clients") return Promise.resolve({ clients: [CLIENT] });
    if (path === "/api/products") return Promise.resolve({ products: [] });
    if (path === "/api/companies") {
      return Promise.resolve({
        company: { id: "c1", userId: "u1", name: "Demo Kft.", vatExempt: false, createdAt: "", updatedAt: "" },
      });
    }
    if (path.startsWith("/api/invoices/open-advances?")) {
      return advances instanceof Error ? Promise.reject(advances) : Promise.resolve({ advances });
    }
    if (path.startsWith("/api/invoices?")) {
      return Promise.resolve({ invoices: [], total: 0, limit: 20, offset: 0, stats: { count: 0, thisMonthCount: 0, monthlyTotal: 0 } });
    }
    return Promise.resolve({});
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

async function pickClient(ref: Awaited<ReturnType<typeof renderComposer>>) {
  await act(async () => {
    ref.current!.handleSelectClient(CLIENT);
    await Promise.resolve();
    await Promise.resolve();
  });
}

const openAdvanceCalls = () =>
  mockApiFetch.mock.calls.filter(([path]) => (path as string).startsWith("/api/invoices/open-advances?"));

describe("useInvoiceComposer — open advance offer", () => {
  it("asks for the partner's open advances once a partner is chosen, in the invoice's currency", async () => {
    setup([offer("adv-1", "ELO-1"), offer("adv-2", "ELO-2")]);
    const ref = await renderComposer({ mode: "create" });
    expect(ref.current!.openAdvances).toEqual([]);

    await pickClient(ref);

    const query = new URLSearchParams((openAdvanceCalls()[0][0] as string).split("?")[1]);
    expect(query.get("clientId")).toBe("client-1");
    expect(query.get("currency")).toBe("HUF");
    expect(ref.current!.openAdvances.map((a) => a.id)).toEqual(["adv-1", "adv-2"]);
  });

  it("appends the deduction lines of an accepted advance and stops offering it", async () => {
    setup([offer("adv-1", "ELO-1"), offer("adv-2", "ELO-2")]);
    const ref = await renderComposer({ mode: "create" });
    await pickClient(ref);

    act(() => {
      ref.current!.addAdvanceDeductions(["adv-1"]);
    });

    expect(ref.current!.lineItems.filter((l) => l.advanceDeduction).map((l) => l.advanceDeduction!.advanceInvoiceId)).toEqual(["adv-1"]);
    expect(ref.current!.isDirty).toBe(true);
    expect(ref.current!.openAdvances.map((a) => a.id)).toEqual(["adv-2"]);
    expect(ref.current!.totals.subtotal).toBeLessThan(0);
  });

  it("never offers advances on a proforma", async () => {
    setup([offer("adv-1", "ELO-1")]);
    const ref = await renderComposer({ mode: "create" });
    act(() => {
      ref.current!.setDocumentType("proforma");
    });
    await pickClient(ref);
    expect(ref.current!.openAdvances).toEqual([]);
  });

  it("keeps a failed lookup silent (no offer, no error)", async () => {
    setup(new Error("boom"));
    const ref = await renderComposer({ mode: "create" });
    await pickClient(ref);
    expect(ref.current!.openAdvances).toEqual([]);
  });

  it("when editing a végszámla draft, excludes advances already deducted on it and passes its id", async () => {
    setup([offer("adv-1", "ELO-1"), offer("adv-2", "ELO-2")]);
    const draft = makeInvoice({
      id: "fin-1",
      status: "draft",
      invoiceNumber: "",
      clientId: "client-1",
      lineItems: [makeLineItem({ id: "full" }), ...offer("adv-1", "ELO-1").deductionLines],
    });
    const ref = await renderComposer({ mode: "edit", invoice: draft });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const query = new URLSearchParams((openAdvanceCalls()[0][0] as string).split("?")[1]);
    expect(query.get("invoiceId")).toBe("fin-1");
    expect(ref.current!.openAdvances.map((a) => a.id)).toEqual(["adv-2"]);
  });
});
