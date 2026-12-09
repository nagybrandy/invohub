// lib/auth-terms.test.ts
import { acceptTermsOnSignup, stripTermsFromUpdate, TERMS_NOT_ACCEPTED } from "@/lib/auth-terms";

const now = new Date("2026-12-08T12:00:00Z");

describe("ÁSZF acceptance at signup", () => {
  it("records the server time when the signup says the terms were accepted", () => {
    expect(acceptTermsOnSignup({ email: "a@b.hu", termsAcceptedAt: "2020-01-01T00:00:00Z" }, now)).toEqual({
      ok: true,
      data: { email: "a@b.hu", termsAcceptedAt: now },
    });
    expect(acceptTermsOnSignup({ termsAcceptedAt: new Date(0) }, now)).toMatchObject({ ok: true, data: { termsAcceptedAt: now } });
  });

  it("refuses a signup without acceptance", () => {
    for (const value of [undefined, null, "", "not-a-date", false, 0]) {
      expect(acceptTermsOnSignup({ termsAcceptedAt: value }, now)).toEqual({ ok: false, code: TERMS_NOT_ACCEPTED });
    }
  });

  it("never lets a profile update rewrite the acceptance time", () => {
    expect(stripTermsFromUpdate({ name: "X", termsAcceptedAt: new Date() })).toEqual({ name: "X" });
  });
});
