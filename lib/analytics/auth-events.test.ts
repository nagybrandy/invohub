/** @jest-environment node */
import { trackSessionCreated, trackSignup } from "@/lib/analytics/auth-events";
import { track } from "@/lib/analytics/track";

beforeEach(() => jest.clearAllMocks());

describe("auth analytics hooks", () => {
  it("records signup with the clamped role only (no e-mail or name)", async () => {
    await trackSignup({ id: "u1", email: "a@b.hu", name: "Kiss", signupRole: "accountant" });
    expect(track).toHaveBeenCalledWith("signup", { userId: "u1" }, { signupRole: "accountant" });
  });

  it("falls back to entrepreneur for an unknown role", async () => {
    await trackSignup({ id: "u1", signupRole: "admin" });
    expect(track).toHaveBeenCalledWith("signup", { userId: "u1" }, { signupRole: "entrepreneur" });
  });

  it("records login per new session", async () => {
    await trackSessionCreated({ userId: "u1", ipAddress: "1.2.3.4", userAgent: "x" });
    expect(track).toHaveBeenCalledWith("login", { userId: "u1" });
  });

  it("never throws, even if tracking does", async () => {
    (track as jest.Mock).mockRejectedValueOnce(new Error("boom"));
    await expect(trackSessionCreated({ userId: "u1" })).resolves.toBeUndefined();
  });
});
