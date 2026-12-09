import { hasBlocking, refreshReasons } from "@/lib/webshop/review-reasons";
import type { ReviewReason } from "@/lib/webshop/types";

const linkUpdatedAt = "2026-12-05T10:00:00.000Z";
const addr = { clientName: "A", clientZipCode: "1111", clientCity: "Bp", clientAddress: "Fő u. 1" };
const inv = (over: Record<string, unknown> = {}) =>
  ({ ...addr, updatedAt: linkUpdatedAt, fulfillmentDate: "2026-12-01", ...over }) as never;
const r = (code: ReviewReason["code"], blocking: boolean): ReviewReason => ({ code, blocking });

describe("refreshReasons", () => {
  it("keeps everything when the draft was not edited and is still incomplete", () => {
    const reasons = [r("missingAddress", true), r("unknownVat", true), r("euConsumerOss", false)];
    expect(refreshReasons(reasons, inv({ clientZipCode: "" }), linkUpdatedAt)).toEqual(reasons);
  });

  it("clears missingAddress once the address is complete", () => {
    expect(refreshReasons([r("missingAddress", true)], inv(), linkUpdatedAt)).toEqual([]);
  });

  it("keeps missingAddress while the address is incomplete", () => {
    expect(refreshReasons([r("missingAddress", true)], inv({ clientCity: "" }), linkUpdatedAt)).toHaveLength(1);
  });

  it("clears VAT/total blockers after an edit (VAT is now the user's decision)", () => {
    const edited = inv({ updatedAt: "2026-12-05T11:00:00.000Z" });
    const out = refreshReasons(
      [r("unknownVat", true), r("vatMismatch", true), r("totalMismatch", true), r("thirdCountry", false)],
      edited,
      linkUpdatedAt,
    );
    expect(out).toEqual([r("thirdCountry", false)]);
  });

  it("never clears companyProfileIncomplete or unsupportedOrder by editing the draft", () => {
    const edited = inv({ updatedAt: "2026-12-05T11:00:00.000Z" });
    const reasons = [r("companyProfileIncomplete", true), r("unsupportedOrder", true)];
    expect(refreshReasons(reasons, edited, linkUpdatedAt)).toEqual(reasons);
  });

  it("clears missingFulfillmentDate when a date was set", () => {
    expect(refreshReasons([r("missingFulfillmentDate", true)], inv(), linkUpdatedAt)).toEqual([]);
    expect(
      refreshReasons([r("missingFulfillmentDate", true)], inv({ fulfillmentDate: undefined }), linkUpdatedAt),
    ).toHaveLength(1);
  });

  it("without an invoice nothing is cleared", () => {
    const reasons = [r("missingAddress", true)];
    expect(refreshReasons(reasons, null, linkUpdatedAt)).toEqual(reasons);
  });
});

describe("hasBlocking", () => {
  it("is true if any reason blocks", () => {
    expect(hasBlocking([r("euConsumerOss", false), r("unknownVat", true)])).toBe(true);
    expect(hasBlocking([r("euConsumerOss", false)])).toBe(false);
    expect(hasBlocking([])).toBe(false);
  });
});
