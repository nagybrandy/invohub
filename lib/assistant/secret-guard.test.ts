import { guessSecureKind, looksLikeSecret, redactSecrets, REDACTED } from "@/lib/assistant/secret-guard";

const NAV_KEY = "3a8f1c2e-9b7d-4e61-a0c4-5d2f8e7b6a19";
const HEX32 = "0123456789abcdef0123456789abcdef";
const API_KEY = "ih_sk_" + "ab12cd34".repeat(8);

describe("looksLikeSecret", () => {
  it.each([
    ["NAV sign key (uuid-like)", `az aláírókulcs ${NAV_KEY}`],
    ["32 hex exchange key", `csere kulcs: ${HEX32}`],
    ["API key", `itt a kulcs ${API_KEY}`],
    ["password after jelszó:", "a jelszó: Titok123!"],
    ["password after password =", "password = hunter2hunter"],
    ["bearer token", "Authorization: Bearer abcdefghijklmnop12345"],
    ["sk- style key", "sk-proj-abcdefghijklmnopqrstuvwx"],
  ])("flags %s", (_n, text) => {
    expect(looksLikeSecret(text)).toBe(true);
  });

  it.each([
    "Mennyi a kintlévőség?",
    "Állíts be 30 napos fizetési határidőt",
    "A számlaszámom 11773016-11111018-00000000",
    "A jelszó beállításához hol kattintsak?",
    "Nagy Péter EV partnert hozd létre",
  ])("does not flag %j", (text) => {
    expect(looksLikeSecret(text)).toBe(false);
  });
});

describe("guessSecureKind", () => {
  it("picks the secure form that matches what the user seems to be typing", () => {
    expect(guessSecureKind(`aláírókulcs ${NAV_KEY}`)).toBe("nav_credentials");
    expect(guessSecureKind("NAV jelszó: Titok123!")).toBe("nav_credentials");
    expect(guessSecureKind("a jelszó: Titok123!")).toBe("login_password");
  });
});

describe("redactSecrets", () => {
  it("replaces every secret-looking value and keeps the rest", () => {
    const out = redactSecrets(`kulcs ${NAV_KEY}, key2 ${HEX32}, ${API_KEY}, jelszó: Titok123!`);
    for (const s of [NAV_KEY, HEX32, API_KEY, "Titok123!"]) expect(out).not.toContain(s);
    expect(out).toContain(REDACTED);
    expect(out).toContain("kulcs");
  });

  it("leaves harmless text byte-for-byte unchanged", () => {
    const text = "Számla Nagy Péter EV részére 30 napra";
    expect(redactSecrets(text)).toBe(text);
  });
});

describe("reviewer regressions: real NAV formats and prose passwords", () => {
  const cases = [
    "ce-8f5e-215119fa7dd621DLMRHRLH2S",
    "CE8F5E215119FA7D",
    "a NAV jelszavam Tavasz2026!",
    "my password is Hunter22x",
  ];
  it.each(cases)("detects and redacts %s", (text) => {
    expect(looksLikeSecret(text)).toBe(true);
    const out = redactSecrets(text);
    for (const secret of ["215119fa7dd621DLMRHRLH2S", "CE8F5E215119FA7D", "Tavasz2026!", "Hunter22x"]) expect(out).not.toContain(secret);
  });
  it("does not flag ordinary text, invoice numbers or sentences about passwords", () => {
    for (const ok of ["EV-2026-0007 számla", "INV20260007", "A jelszó beállításához kattints a gombra", "my password manager is great", "HU42117730161111101800000000"]) {
      expect(looksLikeSecret(ok)).toBe(false);
    }
  });
});
