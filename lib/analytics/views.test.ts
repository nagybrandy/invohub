/** @jest-environment node */
import { classifyView, utmSourceOf } from "@/lib/analytics/views";
import { validateEventProps } from "@/lib/analytics/events";

describe("classifyView", () => {
  it.each([
    ["/", { kind: "page", page: "landing" }],
    ["/arak", { kind: "page", page: "pricing" }],
    ["/pricing", { kind: "page", page: "pricing" }],
    ["/blog/some-post", { kind: "page", page: "blog" }],
    ["/aszf", { kind: "page", page: "legal" }],
    ["/developers", { kind: "page", page: "docs" }],
    ["/login", { kind: "page", page: "auth" }],
    ["/dashboard", { kind: "screen", screen: "dashboard" }],
    ["/invoices", { kind: "screen", screen: "invoices" }],
    ["/invoices/new", { kind: "screen", screen: "invoice_new" }],
    ["/invoices/abc-123", { kind: "screen", screen: "invoice_detail" }],
    ["/invoices/bank/review", { kind: "screen", screen: "bank" }],
    ["/invoices/recurring", { kind: "screen", screen: "recurring" }],
    ["/settings/nav", { kind: "screen", screen: "settings" }],
    ["/admin/users/u1", { kind: "screen", screen: "admin" }],
    ["/something-else", { kind: "page", page: "other" }],
  ])("%s", (path, expected) => {
    expect(classifyView(path)).toEqual(expected);
  });

  it("ignores query strings and never returns an id", () => {
    expect(classifyView("/invoices/inv-9?tab=pdf")).toEqual({ kind: "screen", screen: "invoice_detail" });
  });

  it("every classification is a valid event prop", () => {
    for (const p of ["/", "/blog/x", "/invoices/1", "/settings", "/nope"]) {
      const v = classifyView(p);
      const ok =
        v.kind === "page"
          ? validateEventProps("page_view", { page: v.page }).ok
          : validateEventProps("screen_view", { screen: v.screen }).ok;
      expect(ok).toBe(true);
    }
  });
});

describe("utmSourceOf", () => {
  it("maps known sources and buckets the rest", () => {
    expect(utmSourceOf("Google")).toBe("google");
    expect(utmSourceOf("fb")).toBe("facebook");
    expect(utmSourceOf("my-newsletter")).toBe("newsletter");
    expect(utmSourceOf("whatever")).toBe("other");
    expect(utmSourceOf(undefined)).toBeUndefined();
  });
});
