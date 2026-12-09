// lib/companies/logo-service.test.ts
jest.mock("@/db", () => ({ db: { select: jest.fn(), update: jest.fn() } }));

import { db } from "@/db";
import { clearCompanyLogo, getCompanyLogo, setCompanyLogo } from "@/lib/companies/logo-service";

const mockSelect = db.select as jest.Mock;
const mockUpdate = db.update as jest.Mock;

function updateChain(rows: unknown[]) {
  const set = jest.fn().mockReturnValue({ where: jest.fn().mockReturnValue({ returning: jest.fn().mockResolvedValue(rows) }) });
  mockUpdate.mockReturnValue({ set });
  return set;
}

describe("logo service", () => {
  beforeEach(() => jest.clearAllMocks());

  it("setCompanyLogo writes logo_url and reports whether a company row existed", async () => {
    const set = updateChain([{ id: "c1" }]);
    expect(await setCompanyLogo("u1", "data:image/png;base64,AAAA")).toBe(true);
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ logoUrl: "data:image/png;base64,AAAA" }));
    updateChain([]);
    expect(await setCompanyLogo("u1", "data:image/png;base64,AAAA")).toBe(false);
  });

  it("clearCompanyLogo nulls logo_url", async () => {
    const set = updateChain([{ id: "c1" }]);
    expect(await clearCompanyLogo("u1")).toBe(true);
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ logoUrl: null }));
  });

  it("getCompanyLogo returns mime/size for a stored data URI and null otherwise", async () => {
    const where = jest.fn().mockResolvedValue([{ logoUrl: "data:image/png;base64,AAAA" }]);
    mockSelect.mockReturnValue({ from: () => ({ where }) });
    expect(await getCompanyLogo("u1")).toEqual({ dataUri: "data:image/png;base64,AAAA", mime: "image/png", size: 3 });
    where.mockResolvedValue([{ logoUrl: "https://example.com/x.png" }]);
    expect(await getCompanyLogo("u1")).toBeNull();
    where.mockResolvedValue([]);
    expect(await getCompanyLogo("u1")).toBeNull();
  });
});
