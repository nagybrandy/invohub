import { greetingName, homeTitle } from "@/lib/dashboard/greeting";

const t = (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${String(opts.name)}` : key);

describe("homeTitle", () => {
  it("greets the signed-in user by name", () => {
    expect(homeTitle("DigitalConto", t)).toBe("home.greeting:DigitalConto");
  });

  it("falls back to the page name without a usable name", () => {
    expect(homeTitle(undefined, t)).toBe("nav.dashboard");
    expect(homeTitle("   ", t)).toBe("nav.dashboard");
    expect(homeTitle("someone@example.com", t)).toBe("nav.dashboard");
  });
});

describe("greetingName", () => {
  it("collapses whitespace and caps very long names", () => {
    expect(greetingName("  Nagy   Anna ")).toBe("Nagy Anna");
    expect(greetingName("x".repeat(60))).toHaveLength(40);
  });
});
