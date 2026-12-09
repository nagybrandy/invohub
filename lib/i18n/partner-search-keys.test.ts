// Spec 2026-12-05 §8 (test 44): the invoices.partnerSearch.* keys exist in hu
// and en with the same interpolation variables.
import en from "@/lib/i18n/locales/en";
import hu from "@/lib/i18n/locales/hu";

const KEYS = [
  "groupOwn",
  "groupNetwork",
  "groupNetworkNote",
  "groupDirectory",
  "groupNav",
  "groupNavNote",
  "chipSaved",
  "chipOnlyYou",
  "privatePerson",
  "minCharsHint",
  "oneMoreChar",
  "taxNumberHint",
  "addressAfterPick",
  "noResultsTitle",
  "noResultsBody",
  "newPartner",
  "rateLimited",
  "remoteError",
  "retry",
  "resolveFailed",
  "announceResults",
  "sourceNetwork",
  "clear",
  "editDetails",
  "pickAnother",
];

function leaf(dict: unknown, key: string): unknown {
  return `invoices.partnerSearch.${key}`
    .split(".")
    .reduce<unknown>((node, part) => (node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined), dict);
}

const vars = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

describe("invoices.partnerSearch.* keys", () => {
  it.each(KEYS)("%s exists in hu and en as non-empty strings", (key) => {
    expect(typeof leaf(hu, key)).toBe("string");
    expect(typeof leaf(en, key)).toBe("string");
    expect((leaf(hu, key) as string).length).toBeGreaterThan(0);
    expect((leaf(en, key) as string).length).toBeGreaterThan(0);
  });

  it.each(KEYS)("%s uses the same {{variables}} in hu and en", (key) => {
    expect(vars(leaf(hu, key) as string)).toEqual(vars(leaf(en, key) as string));
  });

  it("has no extra hu-only or en-only partnerSearch keys", () => {
    const huKeys = Object.keys(((hu as unknown as { invoices: { partnerSearch: object } }).invoices.partnerSearch)).sort();
    const enKeys = Object.keys(((en as unknown as { invoices: { partnerSearch: object } }).invoices.partnerSearch)).sort();
    expect(huKeys).toEqual(enKeys);
    expect(huKeys).toEqual([...KEYS].sort());
  });

  it("interpolates the spec variables", () => {
    expect(vars(leaf(hu, "oneMoreChar") as string)).toEqual(["count"]);
    expect(vars(leaf(hu, "noResultsTitle") as string)).toEqual(["query"]);
    expect(vars(leaf(hu, "rateLimited") as string)).toEqual(["seconds"]);
    expect(vars(leaf(hu, "announceResults") as string)).toEqual(["count", "groups"]);
  });
});
