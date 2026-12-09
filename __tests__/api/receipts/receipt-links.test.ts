// GET /api/receipts/[id] — the sztornó link between an original and its cancelling receipt.
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
jest.mock("@/lib/receipts/service", () => ({ getReceiptById: jest.fn() }));
jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: jest.fn() }));
jest.mock("@/db", () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ orderBy: () => Promise.resolve([]) }) }) }) },
}));
jest.mock("@/db/schema", () => ({
  navReceiptSubmission: { id: "a", userId: "b", reportDate: "c", createdAt: "d" },
}));

import { GET } from "@/app/api/receipts/[id]+api";
import { requireSession } from "@/lib/api/session";
import { getReceiptById } from "@/lib/receipts/service";
import { getCompanyByUserId } from "@/lib/companies/service";

const mockSession = requireSession as jest.Mock;
const mockGet = getReceiptById as jest.Mock;

const base = {
  userId: "u1",
  currency: "HUF",
  totalAmount: 100,
  navSubmitted: false,
  lineItems: [],
  stornoOfReceiptId: null,
  cancelledAt: null,
  cancelledByReceiptId: null,
  issuedAt: "2026-12-03T10:00:00.000Z",
};

function call(id: string) {
  return GET(new Request(`http://localhost/api/receipts/${id}`), { params: { id } });
}

describe("GET /api/receipts/[id] — sztornó links", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSession.mockResolvedValue({ user: { id: "u1" } });
    (getCompanyByUserId as jest.Mock).mockResolvedValue({ navEnvironment: "demo" });
  });

  it("returns the sztornó receipt's number for a cancelled original", async () => {
    mockGet.mockImplementation(async (_u: string, id: string) =>
      id === "r1"
        ? { ...base, id: "r1", receiptNumber: "NYG-001", cancelledAt: "x", cancelledByReceiptId: "r2" }
        : { ...base, id: "r2", receiptNumber: "NYG-002", stornoOfReceiptId: "r1" }
    );
    const body = await (await call("r1")).json();
    expect(body.linkedReceipt).toEqual({ id: "r2", receiptNumber: "NYG-002", relation: "cancelledBy" });
    expect(mockGet).toHaveBeenCalledWith("u1", "r2");
  });

  it("returns the original's number for a sztornó receipt", async () => {
    mockGet.mockImplementation(async (_u: string, id: string) =>
      id === "r2"
        ? { ...base, id: "r2", receiptNumber: "NYG-002", stornoOfReceiptId: "r1" }
        : { ...base, id: "r1", receiptNumber: "NYG-001" }
    );
    const body = await (await call("r2")).json();
    expect(body.linkedReceipt).toEqual({ id: "r1", receiptNumber: "NYG-001", relation: "stornoOf" });
  });

  it("has no link for a plain receipt", async () => {
    mockGet.mockResolvedValue({ ...base, id: "r3", receiptNumber: "NYG-003" });
    const body = await (await call("r3")).json();
    expect(body.linkedReceipt).toBeNull();
  });
});
