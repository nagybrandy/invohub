import { buildMnbQrPayload, QrPayloadError } from "./mnb";

const NOW = new Date("2026-06-01T00:00:00Z");
const base = {
  now: NOW,
  beneficiaryBic: "OTPVHUHB",
  beneficiaryName: "Kovács János EV",
  account: "11773016-11111018",
  amountHuf: 53250,
  reference: "INV-2026-0042",
};

function codeOf(overrides: object): string {
  try {
    buildMnbQrPayload({ ...base, ...overrides } as never);
  } catch (e) {
    expect(e).toBeInstanceOf(QrPayloadError);
    return (e as QrPayloadError).code;
  }
  return "none";
}

describe("buildMnbQrPayload", () => {
  it("emits the 17 v001 fields in order, each followed by LF", () => {
    const p = buildMnbQrPayload({ ...base, validUntil: new Date("2026-12-31T22:59:59Z") });
    expect(p).toBe(
      [
        "HCT",
        "001",
        "1",
        "OTPVHUHB",
        "Kovács János EV",
        "HU42117730161111101800000000",
        "HUF53250",
        "20261231235959+1",
        "",
        "INV-2026-0042",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ].join("\n") + "\n"
    );
    expect(p.split("\n")).toHaveLength(18); // 17 fields, 17 LF
    expect(p).not.toContain("\r");
  });

  it("uses +2 in Budapest summer time", () => {
    const p = buildMnbQrPayload({ ...base, validUntil: new Date("2026-07-01T10:00:00Z") });
    expect(p.split("\n")[7]).toBe("20260701120000+2");
  });

  it("leaves validity empty when not given and accepts an IBAN", () => {
    const p = buildMnbQrPayload({ ...base, account: "HU42 1177 3016 1111 1018 0000 0000" });
    const f = p.split("\n");
    expect(f[5]).toBe("HU42117730161111101800000000");
    expect(f[7]).toBe("");
  });

  it("stays within 345 bytes for maximal fields, counting UTF-8 bytes", () => {
    const p = buildMnbQrPayload({ ...base, beneficiaryName: "é".repeat(70), reference: "x".repeat(70) });
    expect(Buffer.byteLength(p, "utf8")).toBeLessThanOrEqual(345);
  });

  it("rejects bad inputs with typed errors", () => {
    expect(codeOf({ currency: "EUR" })).toBe("unsupported_currency");
    expect(codeOf({ amountHuf: 10.5 })).toBe("invalid_amount");
    expect(codeOf({ amountHuf: 0 })).toBe("invalid_amount");
    expect(codeOf({ amountHuf: -5 })).toBe("invalid_amount");
    expect(codeOf({ amountHuf: 1e12 })).toBe("invalid_amount");
    expect(codeOf({ account: "HU43117730161111101800000000" })).toBe("invalid_iban");
    expect(codeOf({ account: "DE89370400440532013000" })).toBe("invalid_iban");
    expect(codeOf({ beneficiaryBic: "XX" })).toBe("invalid_bic");
    expect(codeOf({ beneficiaryName: "" })).toBe("missing_field");
    expect(codeOf({ beneficiaryName: "a".repeat(71) })).toBe("field_too_long");
    expect(codeOf({ reference: "a".repeat(71) })).toBe("field_too_long");
    expect(codeOf({ reference: "a\nb" })).toBe("invalid_characters");
    expect(codeOf({ beneficiaryName: "a\u0000b" })).toBe("invalid_characters");
    expect(codeOf({ validUntil: new Date("nope") })).toBe("invalid_validity");
    expect(codeOf({ validUntil: new Date("2026-05-31T00:00:00Z") })).toBe("invalid_validity");
    expect(codeOf({ validUntil: NOW })).toBe("invalid_validity");
  });
});
