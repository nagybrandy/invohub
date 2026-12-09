import { lookupTaxpayerForShop } from "@/lib/webshop/taxpayer-lookup";

const good = "12345676-2-41";
const org = { name: "Minta Kft.", taxNumber: good, zipCode: "1117", city: "Budapest", address: "Fehérvári út 12.", country: "HU", incorporation: "ORGANIZATION" };
const run = (lookup: jest.Mock, tn = good, timeoutMs = 50) => lookupTaxpayerForShop(tn, { lookup, timeoutMs });

describe("lookupTaxpayerForShop", () => {
  it("rejects a malformed or bad-checksum number locally without calling NAV", async () => {
    const lookup = jest.fn();
    expect(await run(lookup, "12345678-2-41")).toEqual({ status: "invalid" });
    expect(await run(lookup, "abc")).toEqual({ status: "invalid" });
    expect(lookup).not.toHaveBeenCalled();
  });

  it("returns name and address ONLY for an ORGANIZATION", async () => {
    const r = await run(jest.fn().mockResolvedValue(org));
    expect(r).toEqual({ status: "valid", name: "Minta Kft.", zip: "1117", city: "Budapest", address: "Fehérvári út 12." });
  });

  it("returns just { status: valid } for an egyéni vállalkozó (SELF_EMPLOYED)", async () => {
    const r = await run(jest.fn().mockResolvedValue({ ...org, incorporation: "SELF_EMPLOYED" }));
    expect(r).toEqual({ status: "valid" });
    expect(JSON.stringify(r)).not.toContain("Minta");
  });

  it("returns just { status: valid } when NAV gave no incorporation or an unknown one", async () => {
    expect(await run(jest.fn().mockResolvedValue({ ...org, incorporation: undefined }))).toEqual({ status: "valid" });
    expect(await run(jest.fn().mockResolvedValue({ ...org, incorporation: "TAXABLE_PERSON" }))).toEqual({ status: "valid" });
  });

  it("maps not found, NAV errors/timeouts and the demo placeholder", async () => {
    expect(await run(jest.fn().mockResolvedValue(null))).toEqual({ status: "notFound" });
    expect(await run(jest.fn().mockRejectedValue(new Error("boom")))).toEqual({ status: "unavailable" });
    expect(await run(jest.fn().mockReturnValue(new Promise(() => {})), good, 10)).toEqual({ status: "unavailable" });
    expect(await run(jest.fn().mockResolvedValue({ ...org, name: "" }))).toEqual({ status: "notConfigured" });
  });
});
