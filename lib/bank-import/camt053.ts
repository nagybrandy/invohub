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
};

function isoDate(node: XmlNode | undefined): string | null {
  const v = textOf(child(node, "Dt")) ?? textOf(child(node, "DtTm"));
  const m = v ? /^(\d{4}-\d{2}-\d{2})/.exec(v) : null;
  return m ? m[1] : null;
}

function signed(amountNode: XmlNode | undefined, indicator: string | null, reversal: boolean) {
  const raw = textOf(amountNode);
  const dec = raw ? normalizeDecimal(raw, { decimalSeparator: "." }) : null;
  if (dec === null) return null;
  const abs = dec.replace(/^-/, "");
  let debit = indicator === "DBIT";
  if (reversal) debit = !debit;
  return debit && !/^0(\.0*)?$/.test(abs) ? `-${abs}` : abs;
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
  const strd = textOf(descendant(child(rmt, "Strd"), "Ref"));
  return {
    unstructured: ustrd.length ? ustrd.join(" ") : null,
    structured: strd,
  };
}

function clean(v: string | null): string | null {
  return v && v.toUpperCase() !== "NOTPROVIDED" ? v : null;
}

export function parseCamt053(xml: string): Camt053Result {
  const doc = parseXml(xml);
  const ns = doc.attrs.xmlns ?? "";
  const vm = /camt\.053\.(\d{3}\.\d{2})/.exec(ns);
  if (doc.name !== "Document" || !vm || !child(doc, "BkToCstmrStmt")) {
    throw new Error("Not a camt.053 document");
  }
  const version = vm[1];
  const transactions: BankTransaction[] = [];

  for (const stmt of children(child(doc, "BkToCstmrStmt"), "Stmt")) {
    for (const ntry of children(stmt, "Ntry")) {
      const sts = textOf(child(ntry, "Sts")) ?? textOf(path(ntry, "Sts", "Cd"));
      if (sts && sts !== "BOOK") continue;

      const entryAmt = child(ntry, "Amt");
      const currency = (entryAmt?.attrs.Ccy ?? "").toUpperCase();
      const entryInd = textOf(child(ntry, "CdtDrtInd"));
      const reversal = textOf(child(ntry, "RvslInd"))?.toLowerCase() === "true";
      const bookingDate = isoDate(child(ntry, "BookgDt"));
      if (!bookingDate || !currency) continue;
      const valueDate = isoDate(child(ntry, "ValDt"));
      const entryRef = textOf(child(ntry, "AcctSvcrRef")) ?? textOf(child(ntry, "NtryRef"));

      const details = children(child(ntry, "NtryDtls"), "TxDtls");
      const items: (XmlNode | null)[] = details.length ? details : [null];
      const multi = items.length > 1;

      items.forEach((tx, idx) => {
        const txInd = textOf(child(tx ?? undefined, "CdtDrtInd")) ?? entryInd;
        const txAmtNode = path(tx ?? undefined, "AmtDtls", "TxAmt", "Amt");
        const amount = signed(txAmtNode ?? entryAmt, txInd, reversal);
        if (amount === null) return;
        const credit = !amount.startsWith("-");
        const pties = child(tx ?? undefined, "RltdPties");
        // Counterparty is the debtor on incoming money, creditor on outgoing.
        const party = child(pties, credit ? "Dbtr" : "Cdtr");
        const acct = child(pties, credit ? "DbtrAcct" : "CdtrAcct");
        const rmt = remittance(child(tx ?? undefined, "RmtInf"));
        const txRef = textOf(path(tx ?? undefined, "Refs", "AcctSvcrRef"));
        const bankRef = txRef ?? (entryRef ? (multi ? `${entryRef}#${idx}` : entryRef) : null);

        transactions.push({
          bookingDate,
          valueDate,
          amount,
          currency,
          counterpartyName: partyName(party),
          counterpartyAccount: partyAccount(acct),
          remittanceUnstructured: rmt.unstructured,
          remittanceStructured: rmt.structured,
          bankRef,
          endToEndId: clean(textOf(path(tx ?? undefined, "Refs", "EndToEndId"))),
        });
      });
    }
  }

  return { version, transactions };
}
