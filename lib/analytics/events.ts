// lib/analytics/events.ts
// The closed catalogue of product-analytics events (plan
// docs/plans/2026-12-09-analytics-and-admin-activity.md §3). Props are
// enums, booleans or non-negative integer counts ONLY: no free text, so no
// invoice content, names, tax numbers, e-mails or amounts can be stored.
// Adding an event = adding a line here; the catalogue test enforces the rule.

type Enum = { oneOf: readonly string[] };
export type PropSpec = Enum | "boolean" | "count";

const PLATFORMS = ["web", "ios", "android"] as const;
const INVOICE_SOURCE = ["composer", "assistant", "recurring", "api", "webshop", "import"] as const;
const OUTCOME = ["ok", "error"] as const;
// lib/billing/plans.ts PLAN_IDS (minus free) / BILLING_INTERVALS
const PAID_PLANS = ["alap", "pro", "uzlet"] as const;
const INTERVALS = ["monthly", "yearly"] as const;

export const EVENT_CATALOG = {
  // Auth & account
  signup: { signupRole: { oneOf: ["entrepreneur", "accountant"] } },
  login: { method: { oneOf: ["password", "social", "magic_link"] } },
  logout: {},
  password_reset_requested: {},
  account_closed: {},
  // Onboarding & settings
  company_profile_completed: {},
  nav_credentials_saved: { navEnv: { oneOf: ["test", "production"] } },
  ai_consent_given: {},
  api_key_created: {},
  workspace_invite_sent: {},
  // Invoices
  invoice_draft_created: { source: { oneOf: INVOICE_SOURCE } },
  invoice_issued: {
    source: { oneOf: INVOICE_SOURCE },
    type: { oneOf: ["invoice", "proforma", "advance", "storno", "modify"] },
    vatCase: { oneOf: ["normal", "aam", "tam", "kbaet", "ahk", "fad", "atk", "mixed"] },
    currencyIsHuf: "boolean",
    lineCount: "count",
  },
  invoice_pdf_downloaded: {},
  invoice_emailed: {},
  // NAV
  nav_submission_ok: { env: { oneOf: ["demo", "test", "production"] } },
  nav_submission_error: { env: { oneOf: ["demo", "test", "production"] }, errorKind: { oneOf: ["validation", "auth", "network", "nav_error", "other"] } },
  // Receipts
  receipt_issued: {},
  receipt_reported: { count: "count" },
  // Partners & products
  partner_created: { viaTaxLookup: "boolean" },
  partner_search: {},
  product_created: {},
  // Bank
  bank_import: { format: { oneOf: ["csv", "camt053"] }, rowCount: "count", autoConfirmed: "count" },
  bank_match_confirmed: { auto: "boolean" },
  bank_match_rejected: {},
  // Recurring
  recurring_created: {},
  recurring_run: { outcome: { oneOf: OUTCOME } },
  // Assistant (never the prompt)
  assistant_message: { dictated: "boolean" },
  assistant_tool_call: { level: { oneOf: ["read", "draft", "write", "confirm"] }, outcome: { oneOf: ["ok", "error", "invalid_input"] } },
  // Billing (Stripe webhook)
  checkout_started: { plan: { oneOf: PAID_PLANS }, interval: { oneOf: INTERVALS } },
  subscription_started: { plan: { oneOf: PAID_PLANS }, interval: { oneOf: INTERVALS } },
  subscription_canceled: {},
  payment_failed: {},
  // Views (lib/analytics/views.ts): coarse categories, never the URL.
  screen_view: {
    screen: {
      oneOf: ["dashboard", "invoices", "invoice_new", "invoice_detail", "bank", "recurring", "receipts", "clients", "products", "settings", "admin", "onboarding", "import_export", "other"],
    },
  },
  page_view: {
    page: { oneOf: ["landing", "pricing", "blog", "legal", "docs", "auth", "other"] },
    utmSource: { oneOf: ["google", "facebook", "linkedin", "newsletter", "partner", "other"] },
  },
  // Admin oversight: who looked at whose activity.
  admin_viewed_user_activity: {},
} as const satisfies Record<string, Record<string, PropSpec>>;

export type EventName = keyof typeof EVENT_CATALOG;
export const EVENT_NAMES = Object.keys(EVENT_CATALOG) as EventName[];

type ValueOf<S> = S extends "boolean" ? boolean : S extends "count" ? number : S extends { oneOf: readonly (infer V)[] } ? V : never;
export type PropsOf<N extends EventName> = { [K in keyof (typeof EVENT_CATALOG)[N]]?: ValueOf<(typeof EVENT_CATALOG)[N][K]> };

export type EventProps = Record<string, string | number | boolean>;

export function validateEventProps<N extends EventName>(
  name: N,
  props: PropsOf<N> | undefined,
): { ok: true; props: EventProps } | { ok: false; error: string } {
  const catalog = (EVENT_CATALOG as Record<string, Record<string, PropSpec>>)[name];
  if (!catalog) return { ok: false, error: `unknown event ${String(name)}` };
  const out: EventProps = {};
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined) continue;
    const spec = catalog[key];
    if (!spec) return { ok: false, error: `${name}.${key} is not an allowed prop` };
    const valid =
      spec === "boolean"
        ? typeof value === "boolean"
        : spec === "count"
          ? typeof value === "number" && Number.isInteger(value) && value >= 0
          : typeof value === "string" && spec.oneOf.includes(value);
    // The value itself is never echoed: it may be exactly the text we keep out.
    if (!valid) return { ok: false, error: `${name}.${key} has an invalid value` };
    out[key] = value as string | number | boolean;
  }
  return { ok: true, props: out };
}
