const mockReturning = jest.fn();
const mockValues = jest.fn(() => ({ returning: mockReturning }));
jest.mock("@/db", () => ({ db: { insert: jest.fn(() => ({ values: mockValues })) } }));

import { createApiKey } from "@/lib/api-keys/service";

function row(scopes: string[] | null) {
  const now = new Date();
  return { id: "i", userId: "u", name: "n", publicKey: "p", secretHash: "h", enabled: true, scopes, lastUsedAt: null, createdAt: now, updatedAt: now };
}

describe("createApiKey scopes", () => {
  beforeEach(() => jest.clearAllMocks());

  it("defaults to a legacy full-access key (scopes null)", async () => {
    mockReturning.mockResolvedValue([row(null)]);
    const key = await createApiKey("u", "n");
    expect((mockValues.mock.calls[0] as unknown[])[0]).toMatchObject({ scopes: null });
    expect(key.scopes).toBeNull();
  });

  it("stores validated scopes", async () => {
    mockReturning.mockResolvedValue([row(["webshop:orders"])]);
    const key = await createApiKey("u", "n", { scopes: ["webshop:orders"] });
    expect((mockValues.mock.calls[0] as unknown[])[0]).toMatchObject({ scopes: ["webshop:orders"] });
    expect(key.scopes).toEqual(["webshop:orders"]);
  });

  it("rejects unknown scopes before touching the database", async () => {
    await expect(createApiKey("u", "n", { scopes: ["root"] })).rejects.toThrow("Unknown API key scope");
    expect(mockValues).not.toHaveBeenCalled();
  });
});
