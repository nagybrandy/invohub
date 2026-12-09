import { isCronAuthorized } from "@/lib/api/cron-auth";

const ORIGINAL = process.env;
const req = (authorization?: string) =>
  new Request("http://x/cron", { headers: authorization ? { authorization } : {} });

afterEach(() => {
  process.env = ORIGINAL;
});

describe("isCronAuthorized", () => {
  it("accepts the exact bearer", () => {
    process.env = { ...ORIGINAL, CRON_SECRET: "s3cret" };
    expect(isCronAuthorized(req("Bearer s3cret"))).toBe(true);
  });
  it("rejects wrong, same-length wrong, short, long and missing headers", () => {
    process.env = { ...ORIGINAL, CRON_SECRET: "s3cret" };
    for (const h of ["Bearer wrong", "Bearer s3creX", "Bearer s3", "Bearer s3cretttt", undefined]) {
      expect(isCronAuthorized(req(h))).toBe(false);
    }
  });
  it("fails closed without a configured secret", () => {
    process.env = { ...ORIGINAL, CRON_SECRET: "" };
    expect(isCronAuthorized(req("Bearer "))).toBe(false);
    expect(isCronAuthorized(req())).toBe(false);
  });
});
