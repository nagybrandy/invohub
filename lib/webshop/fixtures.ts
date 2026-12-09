// lib/webshop/fixtures.ts
// Shared valid-order builders for the webshop tests (test-only helpers).
import type { WebshopOrderV1 } from "@/lib/webshop/types";

export function baseOrder(over: Partial<WebshopOrderV1> = {}): WebshopOrderV1 {
  return {
    schemaVersion: 1,
    mode: "live",
    shop: { platform: "woocommerce", url: "https://minta-bolt.hu", pluginVersion: "1.0.0" },
    order: {
      id: "1241",
      number: "1241",
      status: "completed",
      createdAt: "2026-12-05T09:02:11Z",
      paidAt: "2026-12-05T09:03:40Z",
      fulfilledAt: "2026-12-05T10:14:00Z",
      currency: "HUF",
      total: 12700,
      totalTax: 2700,
    },
    buyer: {
      isCompany: false,
      firstName: "Márta",
      lastName: "Kovács",
      email: "marta@example.hu",
      billing: { country: "HU", zip: "1117", city: "Budapest", line1: "Fehérvári út 12.", line2: "" },
      shipping: null,
    },
    lines: [
      { type: "product", name: "Szappan", quantity: 2, netTotal: 10000, taxTotal: 2700, taxRatePercent: 27 },
    ],
    discounts: [],
    payment: { method: "card", methodTitle: "Bankkártya" },
    ...over,
  } as WebshopOrderV1;
}

export const CTX_TODAY = "2026-12-05";
