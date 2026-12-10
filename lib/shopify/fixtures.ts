// lib/shopify/fixtures.ts
// Trimmed Shopify `orders/paid` webhook payloads (REST order resource shape,
// Admin API 2026-10). Amounts are decimal strings, as Shopify sends them.
import type { ShopifyOrder } from "@/lib/shopify/order-types";

const address = (over: Partial<NonNullable<ShopifyOrder["billing_address"]>> = {}) => ({
  first_name: "Anna",
  last_name: "Kovács",
  company: null,
  address1: "Fő utca 1.",
  address2: null,
  city: "Budapest",
  zip: "1011",
  country_code: "HU",
  ...over,
});

/** HU private buyer, prices include 27% VAT, Shopify Payments, one product + shipping. */
export const huB2cGross: ShopifyOrder = {
  id: 5550001112223,
  name: "#1001",
  order_number: 1001,
  email: "anna@example.com",
  created_at: "2026-12-10T10:00:00+01:00",
  processed_at: "2026-12-10T10:00:05+01:00",
  currency: "HUF",
  taxes_included: true,
  test: false,
  financial_status: "paid",
  total_price: "13970.00",
  total_tax: "2970.00",
  note: null,
  note_attributes: [],
  payment_gateway_names: ["shopify_payments"],
  discount_codes: [],
  billing_address: address(),
  shipping_address: address(),
  line_items: [
    {
      id: 1,
      title: "Bögre",
      name: "Bögre - Kék",
      sku: "MUG-BLUE",
      quantity: 2,
      price: "5080.00",
      gift_card: false,
      discount_allocations: [],
      tax_lines: [{ rate: 0.27, price: "2160.00", title: "ÁFA" }],
    },
  ],
  shipping_lines: [
    {
      title: "GLS",
      price: "3810.00",
      discount_allocations: [],
      tax_lines: [{ rate: 0.27, price: "810.00", title: "ÁFA" }],
    },
  ],
};

/** HU company buyer, net prices, a coupon, the adószám typed into a cart attribute. */
export const huB2bNetCoupon: ShopifyOrder = {
  ...huB2cGross,
  id: 5550001112224,
  name: "#1002",
  order_number: 1002,
  taxes_included: false,
  total_price: "11430.00",
  total_tax: "2430.00",
  note_attributes: [{ name: "Adószám", value: "12345676-2-41" }],
  discount_codes: [{ code: "TELI10", amount: "1000.00", type: "fixed_amount" }],
  billing_address: address({ company: "Példa Kft." }),
  line_items: [
    {
      id: 2,
      title: "Tanácsadás",
      name: "Tanácsadás",
      sku: null,
      quantity: 1,
      price: "10000.00",
      gift_card: false,
      discount_allocations: [{ amount: "1000.00" }],
      tax_lines: [{ rate: 0.27, price: "2430.00", title: "ÁFA" }],
    },
  ],
  shipping_lines: [],
};

/** Test order, manual (bank transfer) payment, product with no tax line. */
export const testOrderNoTax: ShopifyOrder = {
  ...huB2cGross,
  id: 5550001112225,
  name: "#1003",
  order_number: 1003,
  test: true,
  payment_gateway_names: ["bogus"],
  total_price: "1000.00",
  total_tax: "0.00",
  line_items: [
    {
      id: 3,
      title: "Ajándékkártya",
      name: "Ajándékkártya",
      sku: null,
      quantity: 1,
      price: "1000.00",
      gift_card: true,
      discount_allocations: [],
      tax_lines: [],
    },
  ],
  shipping_lines: [],
};
