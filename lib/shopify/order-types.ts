// lib/shopify/order-types.ts
// The subset of Shopify's REST order resource (webhook payload of the
// orders/* topics) that InvoHub reads. Everything is optional-tolerant at
// runtime: the mapper checks types itself and lets validateWebshopOrder reject.
export type ShopifyMoney = string | number;

export type ShopifyAddress = {
  first_name?: string | null;
  last_name?: string | null;
  company?: string | null;
  address1?: string | null;
  address2?: string | null;
  city?: string | null;
  zip?: string | null;
  country_code?: string | null;
};

export type ShopifyTaxLine = { rate?: number | null; price?: ShopifyMoney | null; title?: string | null };
export type ShopifyDiscountAllocation = { amount?: ShopifyMoney | null };

export type ShopifyLineItem = {
  id?: number | string;
  title?: string | null;
  name?: string | null;
  sku?: string | null;
  quantity?: number | null;
  price?: ShopifyMoney | null;
  gift_card?: boolean | null;
  discount_allocations?: ShopifyDiscountAllocation[] | null;
  tax_lines?: ShopifyTaxLine[] | null;
};

export type ShopifyShippingLine = {
  title?: string | null;
  price?: ShopifyMoney | null;
  discount_allocations?: ShopifyDiscountAllocation[] | null;
  tax_lines?: ShopifyTaxLine[] | null;
};

export type ShopifyOrder = {
  id: number | string;
  name?: string | null;
  order_number?: number | null;
  email?: string | null;
  contact_email?: string | null;
  created_at?: string | null;
  processed_at?: string | null;
  currency?: string | null;
  taxes_included?: boolean | null;
  test?: boolean | null;
  financial_status?: string | null;
  total_price?: ShopifyMoney | null;
  total_tax?: ShopifyMoney | null;
  note?: string | null;
  note_attributes?: { name?: string | null; value?: string | null }[] | null;
  payment_gateway_names?: string[] | null;
  discount_codes?: { code?: string | null; amount?: ShopifyMoney | null; type?: string | null }[] | null;
  billing_address?: ShopifyAddress | null;
  shipping_address?: ShopifyAddress | null;
  line_items?: ShopifyLineItem[] | null;
  shipping_lines?: ShopifyShippingLine[] | null;
};
