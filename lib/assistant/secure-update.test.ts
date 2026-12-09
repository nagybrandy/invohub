import { submitSecureUpdate } from "@/lib/assistant/secure-update";

const mockApiFetch = jest.fn();
jest.mock("@/lib/api/client", () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));
const mockChangePassword = jest.fn();
const mockChangeEmail = jest.fn();
jest.mock("@/lib/auth-client", () => ({
  authClient: {
    changePassword: (...a: unknown[]) => mockChangePassword(...a),
    changeEmail: (...a: unknown[]) => mockChangeEmail(...a),
  },
}));

beforeEach(() => jest.clearAllMocks());

const urlsCalled = () => mockApiFetch.mock.calls.map((c) => String(c[0]));

describe("submitSecureUpdate (secrets go from the form to the settings endpoints, never to the assistant)", () => {
  it("nav_credentials: posts only the filled fields, with the company name, to /api/companies", async () => {
    mockApiFetch.mockResolvedValueOnce({ company: { name: "Teszt EV" } }); // GET
    mockApiFetch.mockResolvedValueOnce({ company: { name: "Teszt EV" } }); // POST
    const result = await submitSecureUpdate("nav_credentials", {
      navTechnicalUser: "tech1",
      navTechnicalPassword: "pw-123",
      navXmlSignKey: "",
      navXmlChangeKey: "ck",
    });
    expect(result).toBe("updated");
    expect(urlsCalled()).toEqual(["/api/companies", "/api/companies"]);
    expect(urlsCalled().some((u) => u.startsWith("/api/assistant"))).toBe(false);
    const body = JSON.parse(mockApiFetch.mock.calls[1][1].body);
    expect(body).toEqual({ name: "Teszt EV", navTechnicalUser: "tech1", navTechnicalPassword: "pw-123", navXmlChangeKey: "ck" });
  });

  it("nav_credentials without a saved company fails without posting", async () => {
    mockApiFetch.mockResolvedValueOnce({ company: null });
    expect(await submitSecureUpdate("nav_credentials", { navTechnicalUser: "x" })).toBe("failed");
    expect(mockApiFetch).toHaveBeenCalledTimes(1);
  });

  it("login_password uses Better Auth changePassword with the current password", async () => {
    mockChangePassword.mockResolvedValueOnce({ data: {}, error: null });
    const result = await submitSecureUpdate("login_password", { currentPassword: "old", newPassword: "newpassword1" });
    expect(result).toBe("updated");
    expect(mockChangePassword).toHaveBeenCalledWith({ currentPassword: "old", newPassword: "newpassword1", revokeOtherSessions: true });
    expect(mockApiFetch).not.toHaveBeenCalled();
  });

  it("login_email uses Better Auth changeEmail (verification flow)", async () => {
    mockChangeEmail.mockResolvedValueOnce({ data: {}, error: null });
    expect(await submitSecureUpdate("login_email", { newEmail: "uj@pelda.hu" })).toBe("updated");
    expect(mockChangeEmail).toHaveBeenCalledWith(expect.objectContaining({ newEmail: "uj@pelda.hu" }));
  });

  it("reports failed when the endpoint or Better Auth errors, and never throws the values", async () => {
    mockChangePassword.mockResolvedValueOnce({ data: null, error: { message: "bad" } });
    expect(await submitSecureUpdate("login_password", { currentPassword: "a", newPassword: "bbbbbbbb" })).toBe("failed");
    mockApiFetch.mockRejectedValueOnce(new Error("boom"));
    expect(await submitSecureUpdate("nav_credentials", { navTechnicalUser: "x" })).toBe("failed");
  });
});
