import { deriveConnectionStatus } from "@/lib/webshop/connection-status";

const now = new Date("2026-12-05T12:00:00Z");
const d = (iso: string) => new Date(iso);
const base = {
  status: "active",
  lastSeenAt: d("2026-12-04T12:00:00Z") as Date | null,
  lastSeenMode: "live" as string | null,
  lastAuthFailureAt: null as Date | null,
};

describe("deriveConnectionStatus", () => {
  it("disabled wins over everything", () => {
    expect(
      deriveConnectionStatus({ ...base, status: "disabled", lastAuthFailureAt: d("2026-12-05T11:00:00Z") }, now),
    ).toBe("disabled");
  });
  it("auth failure newer than last seen", () => {
    expect(deriveConnectionStatus({ ...base, lastAuthFailureAt: d("2026-12-05T11:00:00Z") }, now)).toBe("authError");
  });
  it("auth failure older than last seen is ignored", () => {
    expect(deriveConnectionStatus({ ...base, lastAuthFailureAt: d("2026-12-01T11:00:00Z") }, now)).toBe("active");
  });
  it("pending until the first ping", () => {
    expect(deriveConnectionStatus({ ...base, status: "pending", lastSeenAt: null, lastSeenMode: null }, now)).toBe(
      "pending",
    );
  });
  it("test mode", () => {
    expect(deriveConnectionStatus({ ...base, lastSeenMode: "test" }, now)).toBe("testMode");
  });
  it("stale after 7 days", () => {
    expect(deriveConnectionStatus({ ...base, lastSeenAt: d("2026-11-27T11:00:00Z") }, now)).toBe("stale");
  });
  it("active otherwise", () => {
    expect(deriveConnectionStatus(base, now)).toBe("active");
  });
});
