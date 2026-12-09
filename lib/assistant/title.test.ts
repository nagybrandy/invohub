import { deriveConversationTitle } from "@/lib/assistant/title";

describe("deriveConversationTitle", () => {
  it("returns short text unchanged, whitespace collapsed", () => {
    expect(deriveConversationTitle("  Mennyi   a\n kintlévőségem? ")).toBe("Mennyi a kintlévőségem?");
  });

  it("cuts at the last word boundary within 48 characters and adds an ellipsis", () => {
    const source = "Készíts egy számlát a Kovács Bt. nevére a múlt havi munkáról, kérlek";
    const title = deriveConversationTitle(source)!;
    expect(title.endsWith("…")).toBe(true);
    expect(title.length).toBeLessThanOrEqual(49);
    expect(title).not.toMatch(/ …$/);
    expect(source.startsWith(title.slice(0, -1))).toBe(true);
  });

  it("hard-cuts a single very long word", () => {
    expect(deriveConversationTitle("x".repeat(100))).toBe("x".repeat(48) + "…");
  });

  it("redacts secrets before deriving the title", () => {
    const title = deriveConversationTitle("a jelszavam: hunter2hunter2 kérlek mentsd el");
    expect(title ?? "").not.toContain("hunter2hunter2");
  });

  it("returns null for empty or whitespace-only text", () => {
    expect(deriveConversationTitle("")).toBeNull();
    expect(deriveConversationTitle("  \n ")).toBeNull();
  });
});
