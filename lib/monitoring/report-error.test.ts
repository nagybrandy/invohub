import { reportError } from "@/lib/monitoring/report-error";

describe("reportError", () => {
  let spy: jest.SpyInstance;
  beforeEach(() => {
    spy = jest.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => spy.mockRestore());

  it("emits exactly one structured JSON line", () => {
    reportError(new Error("boom"), { source: "cron:test", companyId: "c1" });
    expect(spy).toHaveBeenCalledTimes(1);
    const line = JSON.parse(spy.mock.calls[0][0]);
    expect(line.level).toBe("error");
    expect(line.source).toBe("cron:test");
    expect(line.message).toBe("boom");
    expect(typeof line.stack).toBe("string");
    expect(line.context).toEqual({ companyId: "c1" });
    expect(Number.isNaN(Date.parse(line.timestamp))).toBe(false);
  });

  it("redacts sensitive keys and truncates long strings", () => {
    reportError(new Error("x"), {
      source: "s",
      password: "p",
      apiKey: "k",
      Authorization: "a",
      userEmail: "a@b.hu",
      taxNumber: "123",
      adoszam: "123",
      nested: { token: "t", ok: "fine" },
      long: "x".repeat(1000),
    });
    const { context } = JSON.parse(spy.mock.calls[0][0]);
    expect(Object.keys(context).sort()).toEqual(["long", "nested"]);
    expect(context.nested).toEqual({ ok: "fine" });
    expect(context.long.length).toBeLessThan(300);
  });

  it("never throws on weird input", () => {
    const circular: Record<string, unknown> = { source: "s" };
    circular.self = circular;
    expect(() => reportError(circular, circular)).not.toThrow();
    expect(() => reportError(undefined, undefined)).not.toThrow();
    expect(() => reportError("str", { n: BigInt(1) })).not.toThrow();
    spy.mockImplementation(() => {
      throw new Error("console broke");
    });
    expect(() => reportError(new Error("x"), {})).not.toThrow();
  });
});
