import { buildEpcQrPayload } from "./epc";
import { QrPayloadError } from "./mnb";

const base = {
  beneficiaryName: "Example GmbH",
  iban: "DE89 3704 0044 0532 0130 00",
  amountEur: 12.3,
  reference: "INV-2026-0042",
};

function codeOf(overrides: object): string {
  try {
    buildEpcQrPayload({ ...base, ...overrides } as never);
  } catch (e) {
    expect(e).toBeInstanceOf(QrPayloadError);
    return (e as QrPayloadError).code;
  }
  return "none";
}

describe("buildEpcQrPayload", () => {
  it("builds BCD v002 with LF separators and no trailing separator", () => {
    const p = buildEpcQrPayload(base);
    expect(p).toBe(
      ["BCD", "002", "1", "SCT", "", "Example GmbH", "DE89370400440532013000", "EUR12.30", "", "", "INV-2026-0042"].join(
        "\n"
      )
    );
    expect(p.endsWith("\n")).toBe(false);
    expect(p).not.toContain("\r");
  });

  it("includes BIC when given and drops all trailing empty elements", () => {
    const p = buildEpcQrPayload({ ...base, bic: "cobadeff", reference: undefined, amountEur: undefined });
    expect(p).toBe(["BCD", "002", "1", "SCT", "COBADEFF", "Example GmbH", "DE89370400440532013000"].join("\n"));
  });

  it("stays within 331 bytes at maximal field sizes", () => {
    const p = buildEpcQrPayload({ ...base, beneficiaryName: "n".repeat(70), reference: "r".repeat(140) });
    expect(Buffer.byteLength(p, "utf8")).toBeLessThanOrEqual(331);
  });

  it("rejects bad inputs with typed errors", () => {
    expect(codeOf({ currency: "HUF" })).toBe("unsupported_currency");
    expect(codeOf({ amountEur: 0 })).toBe("invalid_amount");
    expect(codeOf({ amountEur: 1000000000 })).toBe("invalid_amount");
    expect(codeOf({ amountEur: 1.234 })).toBe("invalid_amount");
    expect(codeOf({ iban: "DE89370400440532013001" })).toBe("invalid_iban");
    expect(codeOf({ iban: "BR1800360305000010009795493C1" })).toBe("invalid_iban"); // valid mod-97, non-SEPA
    expect(codeOf({ beneficiaryName: "Иван Иванов" })).toBe("invalid_characters");
    expect(codeOf({ beneficiaryName: "山田" })).toBe("invalid_characters");
    expect(codeOf({ reference: "Invoice 🙂" })).toBe("invalid_characters");
    expect(codeOf({ bic: "bad" })).toBe("invalid_bic");
    expect(codeOf({ beneficiaryName: "n".repeat(71) })).toBe("field_too_long");
    expect(codeOf({ reference: "r".repeat(141) })).toBe("field_too_long");
    expect(codeOf({ reference: "a\r\nb" })).toBe("invalid_characters");
  });
});
