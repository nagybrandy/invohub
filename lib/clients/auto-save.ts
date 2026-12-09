// lib/clients/auto-save.ts
// Saves the buyer of an issued invoice to the account's partners (client
// table), deduplicated by client.dedupe_key. Called best-effort from
// upsertInvoice AFTER the numbering transaction committed — it must never
// fail issuance (the caller wraps it in try/catch). See
// docs/plans/2026-12-05-partner-autosave-and-search.md §3.
import { and, asc, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { client, invoice as invoiceTable } from "@/db/schema";
import { runInTransaction } from "@/db/transaction";
import { createId } from "@/lib/id";
import {
  normalizePartnerAddress,
  normalizePartnerText,
  partnerDedupeKey,
  partnerNameAddressKey,
  partnerTaxKey,
} from "@/lib/clients/dedupe";
import { parseHungarianTaxNumber } from "@/lib/nav/customer";
import type { Invoice } from "@/lib/invoices/types";

export type PartnerAutoSaveChange = "name" | "address" | "taxNumber";

export type PartnerAutoSaveResult =
  | { action: "created" | "updated"; clientId: string; changed: PartnerAutoSaveChange[] }
  | { action: "unchanged"; clientId: string }
  | { action: "skipped"; reason: "proforma" | "storno" | "modify" | "no_name" };

type ClientRow = typeof client.$inferSelect;

type Snapshot = {
  name: string;
  taxNumber: string;
  euVatNumber: string;
  zipCode: string;
  city: string;
  address: string;
  country: string;
};

function snapshotOf(invoice: Invoice): Snapshot {
  const t = (v: string | undefined) => (v ?? "").trim();
  return {
    name: t(invoice.clientName),
    taxNumber: t(invoice.clientTaxNumber),
    euVatNumber: t(invoice.clientEuVatNumber),
    zipCode: t(invoice.clientZipCode),
    city: t(invoice.clientCity),
    address: t(invoice.clientAddress),
    country: t(invoice.clientCountry),
  };
}

export function skipReasonFor(invoice: Invoice): Extract<PartnerAutoSaveResult, { action: "skipped" }>["reason"] | null {
  if (invoice.documentType === "proforma") return "proforma";
  if (invoice.documentType === "storno" || invoice.originalInvoiceId) return "storno";
  if (invoice.documentType === "modify" || invoice.modifiesInvoiceId) return "modify";
  if (!normalizePartnerText(invoice.clientName)) return "no_name";
  return null;
}

function rowKeyInput(row: ClientRow) {
  return {
    name: row.name,
    taxNumber: row.taxNumber,
    euVatNumber: row.euVatNumber,
    zipCode: row.zipCode,
    city: row.city,
    address: row.address,
    country: row.country,
  };
}

/** Step 1 of the resolution order: is the linked partner still the same one? */
export function linkedIsTarget(invoice: Invoice, linked: ClientRow | null): boolean {
  if (!linked) return false;
  const snap = snapshotOf(invoice);
  const invKey = partnerTaxKey(snap);
  const rowKey = partnerTaxKey({ taxNumber: linked.taxNumber });
  if (invKey && rowKey) return invKey === rowKey;
  const nameSame = normalizePartnerText(snap.name) === normalizePartnerText(linked.name);
  // Only one side has a tax id: a shared address alone must not turn a
  // company into a private person (or back) — require the same name.
  if (invKey || rowKey) return nameSame;
  const addrSame = normalizePartnerAddress(snap) === normalizePartnerAddress(rowKeyInput(linked));
  return nameSame || addrSame;
}

export type PartnerPlan =
  | { action: "create"; values: Omit<typeof client.$inferInsert, "id" | "userId"> }
  | { action: "update"; target: ClientRow; patch: Partial<typeof client.$inferInsert>; changed: PartnerAutoSaveChange[] }
  | { action: "unchanged"; target: ClientRow }
  | { action: "skip"; reason: "no_name" };

const differs = (next: string, saved: string | null | undefined, norm = normalizePartnerText) =>
  next !== "" && norm(next) !== norm(saved);

export function planPartnerAutoSave(input: {
  invoice: Invoice;
  linked: ClientRow | null;
  keyed: ClientRow | null;
  /** Row matched by the `na:` key that has no tax number (later invoiced with an adószám). */
  nameRow: ClientRow | null;
}): PartnerPlan {
  const snap = snapshotOf(input.invoice);
  const newKey = partnerDedupeKey(snap);
  if (!newKey) return { action: "skip", reason: "no_name" };

  const target = linkedIsTarget(input.invoice, input.linked) ? input.linked : (input.keyed ?? input.nameRow);

  if (!target) {
    return {
      action: "create",
      values: {
        name: snap.name,
        email: null,
        taxNumber: snap.taxNumber || null,
        euVatNumber: snap.euVatNumber || null,
        address: snap.address || null,
        city: snap.city || null,
        zipCode: snap.zipCode || null,
        country: snap.country || null,
        // TODO(owner): the invoice carries no private-person marker yet; infer
        // "company" from a tax id, otherwise leave unspecified.
        partyType: snap.taxNumber || snap.euVatNumber ? "company" : null,
        dedupeKey: newKey,
      },
    };
  }

  const patch: Partial<typeof client.$inferInsert> = {};
  const changed: PartnerAutoSaveChange[] = [];

  if (differs(snap.name, target.name)) {
    patch.name = snap.name;
    changed.push("name");
  }

  const addressChanged =
    differs(snap.zipCode, target.zipCode) ||
    differs(snap.city, target.city) ||
    differs(snap.address, target.address) ||
    differs(snap.country, target.country);
  if (addressChanged) {
    if (snap.zipCode) patch.zipCode = snap.zipCode;
    if (snap.city) patch.city = snap.city;
    if (snap.address) patch.address = snap.address;
    if (snap.country) patch.country = snap.country;
    changed.push("address");
  }

  // Tax number: fill when empty, upgrade 8 digits to the full form, never
  // replace a different törzsszám (that is a different partner).
  if (snap.taxNumber) {
    const next = parseHungarianTaxNumber(snap.taxNumber);
    const saved = parseHungarianTaxNumber(target.taxNumber);
    if (!target.taxNumber?.trim()) {
      patch.taxNumber = snap.taxNumber;
      changed.push("taxNumber");
    } else if (next && saved && next.taxpayerId === saved.taxpayerId && next.vatCode && !saved.vatCode) {
      patch.taxNumber = snap.taxNumber;
      changed.push("taxNumber");
    }
  }
  if (snap.euVatNumber && !target.euVatNumber?.trim()) patch.euVatNumber = snap.euVatNumber;
  if (!target.partyType && (snap.taxNumber || snap.euVatNumber)) patch.partyType = "company";

  // Keep the key in step with the merged row.
  const merged = { ...rowKeyInput(target), ...patch };
  const mergedKey = partnerDedupeKey(merged);
  if (mergedKey && mergedKey !== target.dedupeKey) patch.dedupeKey = mergedKey;

  if (Object.keys(patch).length === 0) return { action: "unchanged", target };
  return { action: "update", target, patch, changed };
}

/**
 * Runs the plan inside its own short transaction (advisory lock so two
 * simultaneous finalizations of the same new buyer create one partner).
 */
export async function autoSavePartnerForInvoice(userId: string, data: Invoice): Promise<PartnerAutoSaveResult> {
  const reason = skipReasonFor(data);
  if (reason) return { action: "skipped", reason };

  const snap = snapshotOf(data);
  const key = partnerDedupeKey(snap);
  if (!key) return { action: "skipped", reason: "no_name" };

  return runInTransaction(async (tx): Promise<PartnerAutoSaveResult> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId + "|" + key}))`);

    let linked: ClientRow | null = null;
    if (data.clientId) {
      const [row] = await tx
        .select()
        .from(client)
        .where(and(eq(client.id, data.clientId), eq(client.userId, userId)))
        .limit(1);
      linked = row ?? null;
    }

    let keyed: ClientRow | null = null;
    let nameRow: ClientRow | null = null;
    if (!linkedIsTarget(data, linked)) {
      const [k] = await tx
        .select()
        .from(client)
        .where(and(eq(client.userId, userId), eq(client.dedupeKey, key)))
        .orderBy(asc(client.createdAt))
        .limit(1);
      keyed = k ?? null;
      const naKey = partnerNameAddressKey(snap);
      if (!keyed && naKey && naKey !== key) {
        const [n] = await tx
          .select()
          .from(client)
          .where(and(eq(client.userId, userId), eq(client.dedupeKey, naKey)))
          .orderBy(asc(client.createdAt))
          .limit(1);
        // Only a name-keyed row that has no tax number is upgraded.
        nameRow = n && !n.taxNumber?.trim() ? n : null;
      }
    }

    const plan = planPartnerAutoSave({ invoice: data, linked, keyed, nameRow });
    if (plan.action === "skip") return { action: "skipped", reason: plan.reason };

    let clientId: string;
    let result: PartnerAutoSaveResult;
    const now = new Date();
    if (plan.action === "create") {
      clientId = createId();
      await tx.insert(client).values({ id: clientId, userId, ...plan.values, createdAt: now, updatedAt: now });
      result = { action: "created", clientId, changed: [] };
    } else if (plan.action === "update") {
      clientId = plan.target.id;
      await tx.update(client).set({ ...plan.patch, updatedAt: now }).where(and(eq(client.id, clientId), eq(client.userId, userId)));
      result = plan.changed.length
        ? { action: "updated", clientId, changed: plan.changed }
        : { action: "unchanged", clientId };
    } else {
      clientId = plan.target.id;
      result = { action: "unchanged", clientId };
    }

    if (data.clientId !== clientId) {
      // A link, not invoice content: narrow UPDATE, not writeInvoiceRows.
      await tx.update(invoiceTable).set({ clientId }).where(and(eq(invoiceTable.id, data.id), eq(invoiceTable.userId, userId)));
    }
    return result;
  });
}
