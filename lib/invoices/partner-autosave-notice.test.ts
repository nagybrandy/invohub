import {
  partnerAutoSaveNoticeFor,
  rememberPartnerAutoSaveNotice,
  takePartnerAutoSaveNotice,
} from "@/lib/invoices/partner-autosave-notice";
import type { Invoice } from "@/lib/invoices/types";

const base = { id: "inv1", clientName: "Acme Kft.", clientAddress: "Fő u. 1", clientZipCode: "1051", clientCity: "Budapest" } as Invoice;

describe("partnerAutoSaveNoticeFor", () => {
  it("returns a notice for created", () => {
    const n = partnerAutoSaveNoticeFor({ ...base, partnerAutoSave: { action: "created", clientId: "c1", changed: [] } });
    expect(n).toMatchObject({ kind: "created", clientId: "c1", name: "Acme Kft.", private: false });
  });

  it("returns an updated notice that carries what changed", () => {
    const n = partnerAutoSaveNoticeFor({ ...base, partnerAutoSave: { action: "updated", clientId: "c1", changed: ["address"] } });
    expect(n).toMatchObject({ kind: "updated", changed: ["address"], address: "1051 Budapest, Fő u. 1" });
  });

  it.each([
    [{ action: "unchanged", clientId: "c1" }],
    [{ action: "skipped", reason: "proforma" }],
    [undefined],
  ] as const)("returns null for %j", (result) => {
    expect(partnerAutoSaveNoticeFor({ ...base, partnerAutoSave: result as never })).toBeNull();
  });
});

describe("notice hand-off", () => {
  it("is taken exactly once, only for its invoice", () => {
    const n = partnerAutoSaveNoticeFor({ ...base, partnerAutoSave: { action: "created", clientId: "c1", changed: [] } })!;
    rememberPartnerAutoSaveNotice("inv1", n);
    expect(takePartnerAutoSaveNotice("other")).toBeNull();
    expect(takePartnerAutoSaveNotice("inv1")).toEqual(n);
    expect(takePartnerAutoSaveNotice("inv1")).toBeNull();
  });
});
