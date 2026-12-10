// POST /api/nav/incoming: the real incoming-invoice sync (NAV queryInvoiceDigest
// INBOUND). The sync itself is mocked; this covers the HTTP contract.
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
jest.mock("@/lib/dev/seed-guard", () => ({ isDevSeedAllowed: jest.fn(() => false) }));
jest.mock("@/lib/nav/incoming-sync", () => {
  class IncomingSyncError extends Error {
    mockCode: string;
    get code() {
      return this.mockCode;
    }
    constructor(c: string, message: string) {
      super(message);
      this.mockCode = c;
    }
  }
  return { IncomingSyncError, syncIncomingFromNav: jest.fn(), syncIncomingInvoices: jest.fn() };
});
jest.mock("@/db", () => ({
  db: { select: jest.fn(() => ({ from: jest.fn(() => ({ where: jest.fn(() => ({ orderBy: jest.fn().mockResolvedValue([{ id: "inc-1" }]) })) })) })) },
}));

import { POST } from "@/app/api/nav/incoming+api";
import { requireSession } from "@/lib/api/session";
import { IncomingSyncError, syncIncomingFromNav } from "@/lib/nav/incoming-sync";

const session = requireSession as jest.Mock;
const sync = syncIncomingFromNav as jest.Mock;
const post = (body?: unknown) =>
  POST(new Request("http://localhost/api/nav/incoming", { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) }));

beforeEach(() => {
  jest.clearAllMocks();
  session.mockResolvedValue({ user: { id: "acc-1" } });
});

describe("POST /api/nav/incoming", () => {
  it("401 without a session", async () => {
    session.mockResolvedValue(null);
    expect((await post()).status).toBe(401);
    expect(sync).not.toHaveBeenCalled();
  });

  it("syncs the account (default range) and returns the counts with the stored list", async () => {
    sync.mockResolvedValue({ synced: 2, scanned: 5 });
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ synced: 2, scanned: 5, invoices: [{ id: "inc-1" }] });
    expect(sync).toHaveBeenCalledWith("acc-1", { days: undefined });
  });

  it("passes a requested number of days", async () => {
    sync.mockResolvedValue({ synced: 0, scanned: 0 });
    await post({ days: 90 });
    expect(sync).toHaveBeenCalledWith("acc-1", { days: 90 });
  });

  it("409 with the reason when the account cannot sync (demo, no own NAV user, credentials)", async () => {
    sync.mockRejectedValue(new IncomingSyncError("navOwnCredentialsRequired", "x"));
    const res = await post();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "navOwnCredentialsRequired" });
  });

  it("502 navUnavailable when NAV fails, without echoing the raw error", async () => {
    sync.mockRejectedValue(new Error("NAV queryInvoiceDigest HTTP 500: <secret stuff>"));
    const res = await post();
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.code).toBe("navUnavailable");
    expect(JSON.stringify(body)).not.toContain("secret");
  });
});
