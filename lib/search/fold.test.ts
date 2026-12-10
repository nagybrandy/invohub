import { fold, foldChar } from "@/lib/search/fold";
import * as globalSearch from "@/lib/search/global-search";

describe("lib/search/fold", () => {
  it("strips Hungarian accents and lower-cases", () => {
    expect(foldChar("Ő")).toBe("o");
    expect(foldChar("ű")).toBe("u");
    expect(foldChar("É")).toBe("e");
    expect(fold("SZÁMLA Kiállítása").folded).toBe("szamla kiallitasa");
  });

  it("keeps an origin map back to the original characters", () => {
    const { folded, origin } = fold("Árfolyam");
    expect(folded).toBe("arfolyam");
    expect(origin).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("global search still highlights through the moved helpers", () => {
    expect(globalSearch.highlightSegments("Számla", "szamla")).toEqual([{ text: "Számla", match: true }]);
  });
});
