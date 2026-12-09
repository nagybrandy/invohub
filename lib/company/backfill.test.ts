/** @jest-environment node */
import {
  backfillConfigFromEnv,
  runDirectoryBackfill,
  type BackfillDeps,
} from "@/lib/company/backfill";
import type { NavTaxpayerQueryResult } from "@/lib/nav/types";

const ORG: NavTaxpayerQueryResult = {
  valid: true,
  name: "Példa Kft.",
  zipCode: "1052",
  city: "Budapest",
  address: "Váci utca 1.",
  country: "HU",
  vatCode: "2",
  countyCode: "41",
  incorporation: "ORGANIZATION",
};

function deps(over: Partial<BackfillDeps> = {}): BackfillDeps & { saved: [string, unknown][] } {
  const saved: [string, unknown][] = [];
  return {
    saved,
    environment: "production",
    cap: 10,
    candidates: jest.fn().mockResolvedValue(["11111111"]),
    query: jest.fn().mockResolvedValue(ORG),
    save: jest.fn(async (base: string, row: unknown) => {
      saved.push([base, row]);
    }),
    markChecked: jest.fn().mockResolvedValue(undefined),
    ...over,
  };
}

describe("runDirectoryBackfill", () => {
  it("asks for at most `cap` candidates and writes an organisation with its full adószám", async () => {
    const d = deps();
    const result = await runDirectoryBackfill(d);
    expect(d.candidates).toHaveBeenCalledWith(10);
    expect(d.query).toHaveBeenCalledWith("11111111");
    expect(d.saved).toEqual([
      [
        "11111111",
        expect.objectContaining({
          name: "Példa Kft.",
          taxNumber: "11111111-2-41",
          city: "Budapest",
          incorporation: "ORGANIZATION",
        }),
      ],
    ]);
    expect(result).toEqual({ checked: 1, saved: 1, skipped: 0, failed: 0, dryRun: false });
  });

  it("never writes sole proprietors, private taxable persons, unknown types, invalid or nameless answers", async () => {
    const answers: NavTaxpayerQueryResult[] = [
      { ...ORG, incorporation: "SELF_EMPLOYED" },
      { ...ORG, incorporation: "TAXABLE_PERSON" },
      { ...ORG, incorporation: undefined },
      { valid: false },
      { ...ORG, name: "  " },
    ];
    const query = jest.fn();
    for (const a of answers) query.mockResolvedValueOnce(a);
    const d = deps({ candidates: jest.fn().mockResolvedValue(["1", "2", "3", "4", "5"].map((n) => n.repeat(8))), query });
    const result = await runDirectoryBackfill(d);
    expect(d.save).not.toHaveBeenCalled();
    expect(result).toMatchObject({ checked: 5, saved: 0, skipped: 5 });
  });

  it("remembers a skipped törzsszám (outcome only, no name) so tomorrow's run does not ask again", async () => {
    const query = jest.fn().mockResolvedValueOnce({ ...ORG, incorporation: "SELF_EMPLOYED" }).mockResolvedValueOnce({ valid: false });
    const d = deps({ candidates: jest.fn().mockResolvedValue(["11111111", "22222222"]), query });
    await runDirectoryBackfill(d);
    expect(d.markChecked).toHaveBeenCalledWith("11111111", "not_organisation");
    expect(d.markChecked).toHaveBeenCalledWith("22222222", "invalid");
    expect(d.markChecked).toHaveBeenCalledTimes(2);
  });

  it("is a dry run against the NAV test environment: fictional taxpayers are never cached", async () => {
    const d = deps({ environment: "test" });
    const result = await runDirectoryBackfill(d);
    expect(d.query).toHaveBeenCalled();
    expect(d.save).not.toHaveBeenCalled();
    expect(d.markChecked).not.toHaveBeenCalled();
    expect(result).toEqual({ checked: 1, saved: 0, skipped: 0, failed: 0, dryRun: true, wouldSave: 1 });
  });

  it("counts a failing query and carries on, but stops after 3 failures in a row (NAV is down)", async () => {
    const query = jest.fn().mockRejectedValue(new Error("timeout"));
    query.mockResolvedValueOnce(ORG);
    const d = deps({ candidates: jest.fn().mockResolvedValue(["1", "2", "3", "4", "5", "6"].map((n) => n.repeat(8))), query });
    const result = await runDirectoryBackfill(d);
    expect(query).toHaveBeenCalledTimes(4);
    expect(result).toMatchObject({ checked: 4, saved: 1, failed: 3, stoppedEarly: true });
  });

  it("stops when the time budget is spent", async () => {
    let t = 0;
    const d = deps({
      candidates: jest.fn().mockResolvedValue(["11111111", "22222222", "33333333"]),
      now: () => t,
      budgetMs: 1000,
      query: jest.fn(async () => {
        t += 600;
        return ORG;
      }),
    });
    const result = await runDirectoryBackfill(d);
    expect(d.query).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ checked: 2, saved: 2, stoppedEarly: true });
  });

  it("does nothing with a cap of 0", async () => {
    const d = deps({ cap: 0 });
    expect(await runDirectoryBackfill(d)).toEqual({ checked: 0, saved: 0, skipped: 0, failed: 0, dryRun: false });
    expect(d.candidates).not.toHaveBeenCalled();
  });
});

describe("backfillConfigFromEnv", () => {
  it("is off unless COMPANY_DIRECTORY_BACKFILL=on", () => {
    expect(backfillConfigFromEnv({})).toEqual({ enabled: false, cap: 100 });
    expect(backfillConfigFromEnv({ COMPANY_DIRECTORY_BACKFILL: "yes" }).enabled).toBe(false);
    expect(backfillConfigFromEnv({ COMPANY_DIRECTORY_BACKFILL: "on" }).enabled).toBe(true);
  });

  it("reads the daily cap, clamped to 1..1000; garbage falls back to 100", () => {
    expect(backfillConfigFromEnv({ COMPANY_DIRECTORY_BACKFILL_DAILY_CAP: "250" }).cap).toBe(250);
    expect(backfillConfigFromEnv({ COMPANY_DIRECTORY_BACKFILL_DAILY_CAP: "5000" }).cap).toBe(1000);
    expect(backfillConfigFromEnv({ COMPANY_DIRECTORY_BACKFILL_DAILY_CAP: "0" }).cap).toBe(100);
    expect(backfillConfigFromEnv({ COMPANY_DIRECTORY_BACKFILL_DAILY_CAP: "abc" }).cap).toBe(100);
  });
});
