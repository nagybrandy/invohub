import { getSupportEmail } from "@/lib/support-email";

describe("getSupportEmail", () => {
  const original = process.env.EXPO_PUBLIC_SUPPORT_EMAIL;
  afterEach(() => {
    if (original === undefined) delete process.env.EXPO_PUBLIC_SUPPORT_EMAIL;
    else process.env.EXPO_PUBLIC_SUPPORT_EMAIL = original;
  });

  it("returns null when the variable is unset or blank (no invented address)", () => {
    delete process.env.EXPO_PUBLIC_SUPPORT_EMAIL;
    expect(getSupportEmail()).toBeNull();
    process.env.EXPO_PUBLIC_SUPPORT_EMAIL = "   ";
    expect(getSupportEmail()).toBeNull();
  });

  it("returns null for a value that is not an e-mail address", () => {
    process.env.EXPO_PUBLIC_SUPPORT_EMAIL = "not-an-email";
    expect(getSupportEmail()).toBeNull();
  });

  it("returns the trimmed address when configured", () => {
    process.env.EXPO_PUBLIC_SUPPORT_EMAIL = " help@example.test ";
    expect(getSupportEmail()).toBe("help@example.test");
  });
});
