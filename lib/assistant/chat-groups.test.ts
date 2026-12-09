import { groupConversations, matchesTitle, relativeTimeLabel } from "@/lib/assistant/chat-groups";

const NOW = new Date(2026, 11, 5, 15, 0, 0); // local time: 5 Dec 2026 15:00
const at = (d: number, h = 10) => new Date(2026, 11, d, h, 0, 0);
const c = (id: string, updatedAt: Date, title: string | null = id) => ({ id, title, updatedAt });

describe("groupConversations", () => {
  it("splits into today, yesterday and earlier by local calendar day, keeping order, dropping empty groups", () => {
    const groups = groupConversations([c("a", at(5, 14)), c("b", at(5, 9)), c("y", at(4, 23)), c("o", at(1)), c("o2", new Date(2025, 0, 1))], NOW);
    expect(groups.map((g) => [g.key, g.items.map((i) => i.id)])).toEqual([
      ["today", ["a", "b"]],
      ["yesterday", ["y"]],
      ["earlier", ["o", "o2"]],
    ]);
    expect(groupConversations([c("o", at(1))], NOW).map((g) => g.key)).toEqual(["earlier"]);
  });
});

describe("matchesTitle", () => {
  it("is case- and diacritic-insensitive and matches substrings", () => {
    expect(matchesTitle("Árfolyam kérdés", "arfolyam")).toBe(true);
    expect(matchesTitle("Árfolyam kérdés", "KERDES")).toBe(true);
    expect(matchesTitle("Árfolyam kérdés", "áfa")).toBe(false);
    expect(matchesTitle(null, "x")).toBe(false);
    expect(matchesTitle("anything", "  ")).toBe(true);
  });
});

describe("relativeTimeLabel", () => {
  it("shows HH:MM for today and a short date otherwise", () => {
    expect(relativeTimeLabel(at(5, 9), NOW, "hu")).toBe("09:00");
    expect(relativeTimeLabel(at(1, 9), NOW, "hu")).toMatch(/12\.\s*01\.|dec/i);
  });
});
