import { parseCamt053 } from "@/lib/bank-import/camt053";
import { parseXml } from "@/lib/bank-import/xml";
import { assignDedupeKeys, dedupeKey } from "@/lib/bank-import/dedupe";
import { normalizeDecimal } from "@/lib/bank-import/decimal";
import { BANK_MAPPINGS } from "@/lib/bank-import/csv";

const NS = "urn:iso:std:iso:20022:tech:xsd:camt.053.001.08";
const wrap = (entries: string, acct = "", prefix = "") => {
  const p = prefix ? `${prefix}:` : "";
  const xmlns = prefix ? `xmlns:${prefix}` : "xmlns";
  return `<${p}Document ${xmlns}="${NS}"><${p}BkToCstmrStmt><${p}Stmt>${acct}${entries}</${p}Stmt></${p}BkToCstmrStmt></${p}Document>`;
};

describe("CdtDbtInd (real ISO element name)", () => {
  it("imports a DBIT entry as negative", () => {
    const r = parseCamt053(
      wrap(
        `<Ntry><Amt Ccy="EUR">1000.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2026-11-01</Dt></BookgDt></Ntry>`
      )
    );
    expect(r.transactions[0].amount).toBe("-1000.00");
  });
});

describe("RvslInd", () => {
  it("does not flip the sign: CRDT + RvslInd true stays positive", () => {
    const r = parseCamt053(
      wrap(
        `<Ntry><Amt Ccy="EUR">5.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><RvslInd>true</RvslInd><Sts>BOOK</Sts><BookgDt><Dt>2026-11-01</Dt></BookgDt></Ntry>`
      )
    );
    expect(r.transactions[0].amount).toBe("5.00");
    expect(r.transactions[0].reversal).toBe(true);
  });
});

describe("batch entries", () => {
  const entry = (tx: string) =>
    `<Ntry><Amt Ccy="EUR">300.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2026-11-01</Dt></BookgDt><NtryDtls>${tx}</NtryDtls></Ntry>`;

  it("uses TxDtls/Amt per row, not the entry total", () => {
    const tx = `<TxDtls><Amt Ccy="EUR">100.00</Amt></TxDtls>`.repeat(3);
    const r = parseCamt053(wrap(entry(tx)));
    expect(r.transactions.map((t) => t.amount)).toEqual(["100.00", "100.00", "100.00"]);
  });

  it("skips (and warns about) a multi-TxDtls row with no amount of its own", () => {
    const tx = `<TxDtls><Amt Ccy="EUR">100.00</Amt></TxDtls><TxDtls></TxDtls>`;
    const r = parseCamt053(wrap(entry(tx)));
    expect(r.transactions).toHaveLength(1);
    expect(r.warnings.join(" ")).toMatch(/amount/i);
  });

  it("takes the currency from the amount node used", () => {
    const tx = `<TxDtls><Amt Ccy="USD">100.00</Amt></TxDtls>`;
    expect(parseCamt053(wrap(entry(tx))).transactions[0].currency).toBe("USD");
  });

  it("iterates all NtryDtls and all Strd blocks", () => {
    const tx = `<TxDtls><Amt Ccy="EUR">1.00</Amt><RmtInf><Strd><CdtrRefInf><Ref>R1</Ref></CdtrRefInf></Strd><Strd><CdtrRefInf><Ref>R2</Ref></CdtrRefInf></Strd></RmtInf></TxDtls>`;
    const r = parseCamt053(wrap(entry(tx) .replace("</NtryDtls>", `</NtryDtls><NtryDtls>${tx}</NtryDtls>`)));
    expect(r.transactions).toHaveLength(2);
    expect(r.transactions[0].remittanceStructured).toBe("R1 R2");
  });
});

describe("namespaces", () => {
  it("accepts a prefixed root namespace", () => {
    const r = parseCamt053(
      wrap(
        `<ns2:Ntry><ns2:Amt Ccy="EUR">1.00</ns2:Amt><ns2:CdtDbtInd>CRDT</ns2:CdtDbtInd><ns2:BookgDt><ns2:Dt>2026-11-01</ns2:Dt></ns2:BookgDt></ns2:Ntry>`,
        "",
        "ns2"
      )
    );
    expect(r.version).toBe("001.08");
    expect(r.transactions).toHaveLength(1);
  });
});

describe("own account scoping and refs", () => {
  const acct = (iban: string, ccy = "EUR") =>
    `<Acct><Id><IBAN>${iban}</IBAN></Id><Ccy>${ccy}</Ccy></Acct>`;
  const ntry = `<Ntry><NtryRef>1</NtryRef><Amt Ccy="EUR">1.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-11-01</Dt></BookgDt></Ntry>`;

  it("does not use NtryRef as the bank ref", () => {
    expect(parseCamt053(wrap(ntry)).transactions[0].bankRef).toBeNull();
  });

  it("captures the statement account", () => {
    const r = parseCamt053(wrap(ntry, acct("DE89370400440532013000")));
    expect(r.transactions[0].ownAccount).toBe("DE89370400440532013000");
  });

  it("flags entries whose currency differs from the account currency", () => {
    const r = parseCamt053(wrap(ntry, acct("DE89370400440532013000", "HUF")));
    expect(r.warnings.join(" ")).toMatch(/currency/i);
  });

  it("keeps the same bank ref on two own accounts distinct", () => {
    const a = parseCamt053(wrap(ntry.replace("<NtryRef>1</NtryRef>", "<AcctSvcrRef>X</AcctSvcrRef>"), acct("DE89370400440532013000"))).transactions[0];
    const b = { ...a, ownAccount: "GB29NWBK60161331926819" };
    expect(dedupeKey(a)).not.toBe(dedupeKey(b));
    expect(assignDedupeKeys([a])[0].dedupeKey).toBe(dedupeKey(a));
  });
});

describe("xml hardening", () => {
  it("handles a 1 MB hostile tag quickly", () => {
    const t = Date.now();
    try {
      parseXml(`<a ${"x".repeat(1_000_000)}>y</a>`);
    } catch {
      /* rejecting is fine */
    }
    try {
      parseXml(`<a ${'b="1" '.repeat(120_000)}>y</a>`);
    } catch {
      /* rejecting is fine */
    }
    // Linear-time parsing finishes in well under a second even on slow CI
    // runners (282 ms seen on GitHub Actions); catastrophic backtracking on
    // these inputs would take many seconds, so 2 s still catches it.
    expect(Date.now() - t).toBeLessThan(2000);
  });

  it("rejects input over the size cap", () => {
    expect(() => parseXml(`<a>${"x".repeat(10 * 1024 * 1024 + 1)}</a>`)).toThrow(/too large/i);
  });
});

describe("decimals and mappings", () => {
  it("parses trailing-minus amounts", () => {
    expect(normalizeDecimal("1 234,50-")).toBe("-1234.50");
  });
  it("does not treat Referencia as a bank ref", () => {
    expect(BANK_MAPPINGS.otp.columns.bankRef).not.toContain("Referencia");
  });
});
