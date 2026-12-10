// lib/navigation.ts
// Typed route helpers until Expo Router regenerates route definitions.
import type { Href } from "expo-router";
import type { BillingInterval } from "@/lib/billing/plans";

export const routes = {
  home: "/" as Href,
  login: "/login" as Href,
  /** /login opened in sign-up mode (public pricing CTA). */
  register: { pathname: "/login", params: { mode: "signup" } } as Href,
  forgotPassword: "/forgot-password" as Href,
  resetPassword: "/reset-password" as Href,
  blog: "/blog" as Href,
  blogPost: (slug: string) => `/blog/${slug}` as Href,
  pricing: "/arak" as Href,
  developers: "/developers" as Href,
  terms: "/aszf" as Href,
  privacy: "/adatkezeles" as Href,
  cookies: "/cookie-tajekoztato" as Href,
  imprint: "/impresszum" as Href,
  dashboard: "/dashboard" as Href,
  /** "AI-beszélgetések": the assistant as a full page, with the chat list. */
  assistant: "/assistant" as Href,
  invoices: "/invoices" as Href,
  /** /invoices pre-filtered by status — dashboard KPI cards + next-actions link here (A4). */
  invoicesFiltered: (status: string) =>
    ({ pathname: "/invoices", params: { status } }) as Href,
  /** /invoices pre-searched for a partner's name — the partner list/edit "Számlái" link. */
  invoicesForClient: (clientName: string) =>
    ({ pathname: "/invoices", params: { search: clientName } }) as Href,
  newInvoice: "/invoices/new" as Href,
  /** /invoices/new with a partner preselected — the row-menu's "Számla ennek
   * a partnernek" (C4). Reads back via `?clientId=` when the composer
   * supports it. */
  newInvoiceForClient: (clientId: string) =>
    ({ pathname: "/invoices/new", params: { clientId } }) as Href,
  invoiceDetail: (id: string) => `/invoices/${id}` as Href,
  /** With `focus`, deep-links into a specific composer field — e.g. the
   * exchange-rate-missing warning card's "Add exchange rate" button
   * (StepPartner already reacts to focusField === options.focus). */
  invoiceEdit: (id: string, options?: { focus?: string }) =>
    (options?.focus
      ? `/invoices/${id}/edit?focus=${encodeURIComponent(options.focus)}`
      : `/invoices/${id}/edit`) as Href,
  /** Bejövő számlák: supplier invoices synced from NAV (under Számlák). */
  invoicesIncoming: "/invoices/incoming" as Href,
  /** Banki kivonat: statement import + transactions list (under Számlák). */
  bankStatement: "/invoices/bank" as Href,
  /** Befizetések párosítása: the review queue. */
  bankReview: "/invoices/bank/review" as Href,
  bankTransaction: (id: string) => `/invoices/bank/${id}` as Href,
  /** Ismétlődő számlák: the template list under Számlák (no sidebar item). */
  recurringInvoices: "/invoices/recurring" as Href,
  /** The list with the missed-periods chooser of one template open (from the notification). */
  recurringMissed: (templateId: string) =>
    ({ pathname: "/invoices/recurring", params: { missed: templateId } }) as Href,
  clients: "/clients" as Href,
  newClient: "/clients/new" as Href,
  clientEdit: (id: string) => `/clients/${id}/edit` as Href,
  products: "/products" as Href,
  productEdit: (id: string) => `/products/${id}/edit` as Href,
  settings: "/settings" as Href,
  dataExport: "/export" as Href,
  bulkUpload: "/bulk" as Href,
  settingsCompany: "/settings/company" as Href,
  settingsBilling: "/settings/billing" as Href,
  settingsAccess: "/settings/access" as Href,
  /** Settings > Előfizetés (plan, monthly usage, Stripe payment). Not "billing": that is the invoice defaults page. */
  settingsSubscription: "/settings/subscription" as Href,
  /** Előfizetés with the billing interval preselected (from the public pricing page). */
  settingsSubscriptionPlans: (interval: BillingInterval) =>
    ({ pathname: "/settings/subscription", params: { interval } }) as Href,
  invite: "/invite" as Href,
  settingsTemplates: "/settings/templates" as Href,
  settingsPdf: "/settings/pdf" as Href,
  settingsReminders: "/settings/reminders" as Href,
  /** Settings > Adataim (self-serve personal data export). */
  settingsData: "/settings/data" as Href,
  settingsApiKeys: "/settings/api-keys" as Href,
  /** Settings > Webshop kapcsolatok (W1d). */
  settingsWebshop: "/settings/webshop" as Href,
  /** Settings > Online fizetés (Stripe Connect: customers pay invoices by card). */
  settingsPayments: "/settings/payments" as Href,
  /** Invoices > "Webshopból érkezett, ellenőrizendő" — webshop drafts awaiting review (W1d). */
  invoicesWebshopReview: "/invoices/webshop" as Href,
  settingsAccount: "/settings/account" as Href,
  /** Settings > Nyelv és megjelenés (language dropdown + theme cards). The page itself is built by the settings track. */
  settingsAppearance: "/settings/appearance" as Href,
  /** Settings > NAV (the NAV section moved out of the company page). The page itself is built by the settings track. */
  settingsNav: "/settings/nav" as Href,
  import: "/import" as Href,
  /** The visual e-mail template editor — its own menu item. */
  emailEditor: "/email-editor" as Href,
  receipts: "/receipts" as Href,
  newReceipt: "/receipts/new" as Href,
  receiptDetail: (id: string) => `/receipts/${id}` as Href,
  admin: "/admin" as Href,
  adminApiDocs: "/admin/api-docs" as Href,
  adminAnalytics: "/admin/analytics" as Href,
  adminUserActivity: (id: string) => ({ pathname: "/admin/users/[id]", params: { id } }) as Href,
  onboarding: "/onboarding" as Href,
  /** Súgó / Videótár — the searchable help centre inside the app shell. */
  help: "/help" as Href,
  /** One help video; `t` = seconds into the video/transcript, `q` = the search term to keep highlighted. */
  helpVideo: (slug: string, options?: { t?: number; q?: string }) => {
    if (options?.t === undefined && !options?.q) return `/help/${slug}` as Href;
    const params: Record<string, string> = { slug };
    if (options.t !== undefined) params.t = String(Math.max(0, Math.floor(options.t)));
    if (options.q) params.q = options.q;
    return { pathname: "/help/[slug]", params } as Href;
  },
  /** /help with the search query in the URL (shareable, Back works). */
  helpSearch: (q: string) => ({ pathname: "/help", params: { q } }) as Href,
} as const;

export type AppRoute = Href;
