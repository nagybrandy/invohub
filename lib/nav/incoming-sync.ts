// lib/nav/incoming-sync.ts
// Incoming (supplier) invoices.
// - syncIncomingFromNav: the real sync, NAV queryInvoiceDigest INBOUND for the
//   company's own NAV technical user (test env; production only where the
//   server already allows NAV production). Used by GET /api/nav/incoming?sync=true.
// - syncIncomingInvoices: the legacy fixed demo stub, dev/seed only.
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { incomingInvoice } from "@/db/schema";
import type { Company } from "@/lib/companies/service";
import { getCompanyByUserId } from "@/lib/companies/service";
import { createId } from "@/lib/id";
import { fetchIncomingInvoices, getNavClient, type NavCredentials } from "@/lib/nav/client";
import { budapestDateKey } from "@/lib/dates/budapest";
import { digestToIncomingRow, digestWindows } from "@/lib/nav/invoice-digest";
import { NavCredentialsMissingError, hasOwnNavCredentials, openCompanyNavSecrets, resolveNavCredentials } from "@/lib/nav/resolve-credentials";

// This demo-shaped stub predates (and is out of scope for) the OSA 3.0
// manageInvoice/queryTaxpayer work in lib/nav/{real-client,simulator}.ts —
// see the note on fetchIncomingInvoices in lib/nav/client.ts.
function buildLegacyNavCredentials(company: Company | null): NavCredentials {
  return {
    technicalUser: company?.navTechnicalUser ?? "sandbox",
    // Sealed at rest — opened here, only for this request.
    xmlSignKey: (company ? openCompanyNavSecrets(company).signKey : undefined) ?? "sandbox",
    taxNumber: company?.taxNumber ?? "00000000-0-00",
    environment: company?.navEnvironment === "production" ? "production" : "test",
  };
}

export async function syncIncomingInvoices(userId: string) {
  const company = await getCompanyByUserId(userId);
  const credentials = buildLegacyNavCredentials(company);

  const navInvoices = await fetchIncomingInvoices(credentials);
  const now = new Date();
  let synced = 0;

  for (const nav of navInvoices) {
    // Scoped by userId, not just navInvoiceId: lib/nav/client.ts's
    // fetchIncomingInvoices returns fixed, environment-keyed navInvoiceId
    // values that are identical across every caller/company, so an
    // existence check on navInvoiceId alone made the first user to sync
    // permanently "claim" those rows — every other user's sync then found
    // them already existing and inserted nothing for themselves.
    const existing = await db
      .select()
      .from(incomingInvoice)
      .where(
        and(
          eq(incomingInvoice.navInvoiceId, nav.navInvoiceId),
          eq(incomingInvoice.userId, userId)
        )
      )
      .limit(1);

    if (existing.length > 0) continue;

    await db.insert(incomingInvoice).values({
      id: createId(),
      userId,
      navInvoiceId: nav.navInvoiceId,
      supplierName: nav.supplierName,
      supplierTaxNumber: nav.supplierTaxNumber,
      invoiceNumber: nav.invoiceNumber,
      issueDate: nav.issueDate,
      dueDate: nav.dueDate,
      totalAmount: String(nav.totalAmount),
      currency: nav.currency,
      status: "received",
      rawPayload: JSON.stringify(nav),
      createdAt: now,
      updatedAt: now,
    });
    synced += 1;
  }

  const all = await db
    .select()
    .from(incomingInvoice)
    .where(eq(incomingInvoice.userId, userId));

  return { synced, invoices: all };
}

// ---------------------------------------------------------------------------
// Real sync: NAV queryInvoiceDigest (INBOUND)
// ---------------------------------------------------------------------------

export type IncomingSyncErrorCode = "navDemoMode" | "navOwnCredentialsRequired" | "navCredentials";

/** A sync that cannot run for this account; `code` is the API error code. */
export class IncomingSyncError extends Error {
  readonly code: IncomingSyncErrorCode;
  constructor(code: IncomingSyncErrorCode, message: string) {
    super(message);
    this.name = "IncomingSyncError";
    this.code = code;
  }
}

export const DEFAULT_INCOMING_DAYS = 35;
export const MAX_INCOMING_DAYS = 365;
/** Safety stop per issue-date window (NAV pages hold 100 digests). */
const MAX_PAGES_PER_WINDOW = 20;
const DAY_MS = 86_400_000;

export async function syncIncomingFromNav(
  userId: string,
  options: { now?: Date; days?: number } = {}
): Promise<{ synced: number; scanned: number }> {
  const now = options.now ?? new Date();
  const days = Math.min(MAX_INCOMING_DAYS, Math.max(1, Math.floor(options.days ?? DEFAULT_INCOMING_DAYS)));
  const company = await getCompanyByUserId(userId);
  const mode = company?.navEnvironment ?? "demo";
  if (mode === "demo") {
    throw new IncomingSyncError("navDemoMode", "Incoming invoices need a NAV test or production connection, not demo mode.");
  }
  // The shared InvoHub NAV test user belongs to another taxpayer: its inbound
  // invoices must never land in this account.
  if (!hasOwnNavCredentials(company)) {
    throw new IncomingSyncError("navOwnCredentialsRequired", "Incoming invoices need the company's own NAV technical user.");
  }
  let credentials;
  try {
    credentials = resolveNavCredentials(company);
  } catch (error) {
    if (error instanceof NavCredentialsMissingError) throw new IncomingSyncError("navCredentials", error.message);
    throw error;
  }

  const client = getNavClient(mode);
  const to = budapestDateKey(now);
  const from = budapestDateKey(new Date(Date.parse(`${to}T12:00:00Z`) - (days - 1) * DAY_MS));

  const known = new Set(
    (await db.select({ navInvoiceId: incomingInvoice.navInvoiceId }).from(incomingInvoice).where(eq(incomingInvoice.userId, userId)))
      .map((r: { navInvoiceId: string | null }) => r.navInvoiceId)
      .filter(Boolean)
  );

  let synced = 0;
  let scanned = 0;
  for (const window of digestWindows(from, to)) {
    for (let page = 1; page <= MAX_PAGES_PER_WINDOW; page++) {
      const result = await client.queryInvoiceDigest(credentials, { page, ...window });
      for (const digest of result.digests) {
        scanned += 1;
        const row = digestToIncomingRow(digest);
        if (known.has(row.navInvoiceId)) continue;
        known.add(row.navInvoiceId);
        const stamp = new Date();
        await db.insert(incomingInvoice).values({
          id: createId(),
          userId,
          ...row,
          status: "received",
          rawPayload: JSON.stringify({ source: "nav", environment: mode, ...digest }),
          createdAt: stamp,
          updatedAt: stamp,
        });
        synced += 1;
      }
      if (page >= result.availablePage) break;
    }
  }
  return { synced, scanned };
}
