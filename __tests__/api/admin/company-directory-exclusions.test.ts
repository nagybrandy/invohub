/** @jest-environment node */
jest.mock("@/lib/admin/step-up", () => {
  const { requireAdminAccess } = jest.requireActual("@/lib/api/permissions");
  return { requireAdminWithStepUp: jest.fn(async (s: never) => requireAdminAccess(s)) };
});
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
jest.mock("@/lib/company/exclusions", () => ({
  excludeFromDirectory: jest.fn(),
  includeInDirectory: jest.fn(),
  listExclusions: jest.fn(),
}));

import { DELETE, GET, POST } from "@/app/api/admin/company-directory-exclusions+api";
import { requireSession } from "@/lib/api/session";
import { excludeFromDirectory, includeInDirectory, listExclusions } from "@/lib/company/exclusions";

const mockSession = requireSession as jest.Mock;
const URL_ = "http://localhost/api/admin/company-directory-exclusions";
const post = (body: unknown) => new Request(URL_, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

beforeEach(() => {
  jest.clearAllMocks();
  mockSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
});

describe("/api/admin/company-directory-exclusions", () => {
  it("401 without a session, 403 for a non-admin, for every method", async () => {
    mockSession.mockResolvedValue(null);
    expect((await GET(new Request(URL_))).status).toBe(401);
    mockSession.mockResolvedValue({ user: { id: "u1", role: "entrepreneur" } });
    expect((await GET(new Request(URL_))).status).toBe(403);
    expect((await POST(post({ taxNumber: "12345678" }))).status).toBe(403);
    expect((await DELETE(new Request(`${URL_}?taxNumber=12345678`, { method: "DELETE" }))).status).toBe(403);
    expect(excludeFromDirectory).not.toHaveBeenCalled();
    expect(includeInDirectory).not.toHaveBeenCalled();
  });

  it("GET lists the exclusions", async () => {
    (listExclusions as jest.Mock).mockResolvedValue([{ taxNumberBase: "12345678" }]);
    expect(await (await GET(new Request(URL_))).json()).toEqual({ exclusions: [{ taxNumberBase: "12345678" }] });
  });

  it("POST excludes a törzsszám, recording the admin", async () => {
    (excludeFromDirectory as jest.Mock).mockResolvedValue("12345678");
    const res = await POST(post({ taxNumber: "12345678-2-41" }));
    expect(res.status).toBe(200);
    expect(excludeFromDirectory).toHaveBeenCalledWith("12345678-2-41", "admin-1");
    expect(await res.json()).toEqual({ taxNumberBase: "12345678" });
  });

  it("POST 400 for a missing or invalid adószám", async () => {
    (excludeFromDirectory as jest.Mock).mockResolvedValue(null);
    expect((await POST(post({ taxNumber: "abc" }))).status).toBe(400);
    expect((await POST(post({}))).status).toBe(400);
    expect((await POST(new Request(URL_, { method: "POST", body: "{" }))).status).toBe(400);
  });

  it("DELETE lifts an exclusion", async () => {
    (includeInDirectory as jest.Mock).mockResolvedValue("12345678");
    const res = await DELETE(new Request(`${URL_}?taxNumber=12345678`, { method: "DELETE" }));
    expect(res.status).toBe(200);
    expect(includeInDirectory).toHaveBeenCalledWith("12345678");
    (includeInDirectory as jest.Mock).mockResolvedValue(null);
    expect((await DELETE(new Request(URL_, { method: "DELETE" }))).status).toBe(400);
  });
});
