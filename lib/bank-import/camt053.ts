// lib/bank-import/camt053.ts
// ISO 20022 camt.053 (bank-to-customer statement) parser, versions 001.02 and
// 001.08 (and tolerant of the versions in between). Pure: string in,
// normalized transactions out.
import { normalizeAccount } from "@/lib/bank-import/account";
import { normalizeDecimal } from "@/lib/bank-import/decimal";
import type { BankTransaction } from "@/lib/bank-import/types";
import {
  child,
  children,
  descendant,
  parseXml,
  path,
  textOf,
  type XmlNode,
} from "@/lib/bank-import/xml";

export type Camt053Result = {
  version: string;
  transactions: BankTransaction[];
  /** Non-fatal issues (skipped rows, currency mismatches) for the review UI. */
  warnings: string[];
};

function isoDate(node: XmlNode | undefined): string | null {
  const v = textOf(child(node, "Dt")) ?? textOf(child(node, "DtTm"));
  const m = v ? /^(\d{4}-\d{2}-\d{2})/.exec(v) : null;
  return m ? m[1] : null;
}

/** Direction comes from CdtDbtInd only (RvslInd does not flip it). */
function signed(amountNode: XmlNode | undefined, indicator: string | null) {
  const raw = textOf(amountNode);
  const dec = raw ? normalizeDecimal(raw, { decimalSeparator: "." }) : null;
  if (dec === null) return null;
  const abs = dec.replace(/^-/, "");
  return indicator === "DBIT" && !/^0(\.0*)?$/.test(abs) ? `-${abs}` : abs;
}

function partyName(party: XmlNode | undefined): string | null {
  return textOf(descendant(party, "Nm"));
}

function partyAccount(acct: XmlNode | undefined): string | null {
  if (!acct) return null;
  const iban = textOf(descendant(acct, "IBAN"));
  if (iban) return normalizeAccount(iban);
  const other = textOf(path(acct, "Id", "Othr", "Id"));
  return normalizeAccount(other);
}

function remittance(rmt: XmlNode | undefined) {
  const ustrd = children(rmt, "Ustrd")
    .map((n) => textOf(n))
    .filter((t): t is string => !!t);
  const strd = children(rmt, "Strd")
    .map((n) => textOf(descendant(n, "Ref")))
    .filter((t): t is string => !!t);
  return {
    unstructured: ustrd.length ? ustrd.join(" ") : null,
    structured: strd.length ? strd.join(" ") : null,
  };
}

function clean(v: string | null): string | null {
  return v && v.toUpperCase() !== "NOTPROVIDED" ? v : null;
}

/** Any xmlns / xmlns:* attribute naming camt.053 counts (prefixed roots too). */
function camtVersion(doc: XmlNode): string | null {
  for (const [k, v] of Object.entries(doc.attrs)) {
    if (k !== "xmlns" && !k.startsWith("xmlns:")) continue;
    const m = /camt\.053\.(\d{3}\.\d{2})/.exec(v);
    if (m) return m[1];
  }
  return null;
}

export function parseCamt053(xml: string): Camt053Result {
  const doc = parseXml(xml);
  const version = camtVersion(doc);
  if (doc.name !== "Document" || !version || !child(doc, "BkToCstmrStmt")) {
    throw new Error("Not a camt.053 document");
  }
  const transactions: BankTransaction[] = [];
  const warnings: string[] = [];

  for (const stmt of children(child(doc, "BkToCstmrStmt"), "Stmt")) {
    const acct = child(stmt, "Acct");
    const ownAccount = partyAccount(child(acct, "Id") ? acct : undefined);
    const acctCcy = textOf(child(acct, "Ccy"))?.toUpperCase() ?? null;

    for (const ntry of children(stmt, "Ntry")) {
      const sts = textOf(child(ntry, "Sts")) ?? textOf(path(ntry, "Sts", "Cd"));
      if (sts && sts !== "BOOK") continue;

      const entryAmt = child(ntry, "Amt");
      const entryInd = textOf(child(ntry, "CdtDbtInd"));
      const reversal = textOf(child(ntry, "RvslInd"))?.toLowerCase() === "true";
      const bookingDate = isoDate(child(ntry, "BookgDt"));
      if (!bookingDate || !entryAmt?.attrs.Ccy) {
        warnings.push("Skipped an entry without booking date or currency");
        continue;
      }
      const valueDate = isoDate(child(ntry, "ValDt"));
      // Only the bank's true transaction id counts; NtryRef is not global.
      const entryRef = textOf(child(ntry, "AcctSvcrRef"));

      const details = children(ntry, "NtryDtls").flatMap((d) => children(d, "TxDtls"));
      const items: (XmlNode | null)[] = details.length ? details : [null];
      const multi = items.length > 1;

      items.forEach((tx, idx) => {
        const txInd = textOf(child(tx ?? undefined, "CdtDbtInd")) ?? entryInd;
        // Per-transaction amount first; the entry total only stands in for a
        // single TxDtls (or none) — never for one row of a batch.
        const amtNode =
          child(tx ?? undefined, "Amt") ??
          path(tx ?? undefined, "AmtDtls", "TxAmt", "Amt") ??
          (multi ? undefined : entryAmt);
        const amount = signed(amtNode, txInd);
        if (amount === null || !amtNode) {
          warnings.push(`Skipped row ${idx + 1} of an entry booked ${bookingDate}: no amount`);
          return;
        }
        const currency = (amtNode.attrs.Ccy ?? entryAmt.attrs.Ccy).toUpperCase();
        if (acctCcy && currency !== acctCcy) {
          warnings.push(
            `Entry booked ${bookingDate} has currency ${currency}, account currency is ${acctCcy}`
          );
        }
        const credit = !amount.startsWith("-");
        const pties = child(tx ?? undefined, "RltdPties");
        // Counterparty is the debtor on incoming money, creditor on outgoing.
        const party = child(pties, credit ? "Dbtr" : "Cdtr");
        const pAcct = child(pties, credit ? "DbtrAcct" : "CdtrAcct");
        const rmt = remittance(child(tx ?? undefined, "RmtInf"));
        const txRef = textOf(path(tx ?? undefined, "Refs", "AcctSvcrRef"));
        const bankRef = txRef ?? (entryRef ? (multi ? `${entryRef}#${idx}` : entryRef) : null);

        transactions.push({
          bookingDate,
          valueDate,
          amount,
          currency,
          counterpartyName: partyName(party),
          counterpartyAccount: partyAccount(pAcct),
          remittanceUnstructured: rmt.unstructured,
          remittanceStructured: rmt.structured,
          bankRef,
          endToEndId: clean(textOf(path(tx ?? undefined, "Refs", "EndToEndId"))),
          ownAccount,
          reversal,
        });
      });
    }
  }

  return { version, transactions, warnings };
}
