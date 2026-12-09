// lib/release/review-account.test.ts
import { planReviewAccount } from "./review-account";

const env = { DATABASE_URL: "postgresql://x", REVIEW_EMAIL: "Apple-Review@InvoHub.hu", REVIEW_PASSWORD: "Str0ng-and-long-pass" };

describe("planReviewAccount", () => {
  it("refuses without --confirm so nobody seeds a database by accident", () => {
    expect(planReviewAccount([], env)).toEqual({ ok: false, error: expect.stringMatching(/--confirm/) });
  });

  it("needs DATABASE_URL, e-mail and password", () => {
    expect(planReviewAccount(["--confirm"], { ...env, DATABASE_URL: "" })).toMatchObject({ ok: false, error: expect.stringMatching(/DATABASE_URL/) });
    expect(planReviewAccount(["--confirm"], { ...env, REVIEW_EMAIL: "" })).toMatchObject({ ok: false, error: expect.stringMatching(/REVIEW_EMAIL/) });
    expect(planReviewAccount(["--confirm"], { ...env, REVIEW_PASSWORD: "" })).toMatchObject({ ok: false, error: expect.stringMatching(/REVIEW_PASSWORD/) });
  });

  it("rejects a short password", () => {
    expect(planReviewAccount(["--confirm"], { ...env, REVIEW_PASSWORD: "short" })).toMatchObject({ ok: false, error: expect.stringMatching(/12/) });
  });

  it("only accepts a dedicated review address, never a real customer's", () => {
    expect(planReviewAccount(["--confirm"], { ...env, REVIEW_EMAIL: "kovacs.janos@gmail.com" })).toMatchObject({ ok: false, error: expect.stringMatching(/review/) });
  });

  it("normalises the e-mail and never reseeds an existing account unless asked", () => {
    expect(planReviewAccount(["--confirm"], env)).toEqual({ ok: true, email: "apple-review@invohub.hu", password: env.REVIEW_PASSWORD, name: "App Store Review", reseed: false });
    expect(planReviewAccount(["--confirm", "--reseed"], env)).toMatchObject({ ok: true, reseed: true });
  });
});
