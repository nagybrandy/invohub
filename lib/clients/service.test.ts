// createClient/updateClient maintain client.dedupe_key. Mocks @/db.
const mockInsertValues = jest.fn();
const mockUpdateSet = jest.fn();
let mockExisting: Record<string, unknown> | null = null;

function mockRow(over: Record<string, unknown>) {
  return { id: "c1", userId: "u1", name: "", createdAt: new Date(), updatedAt: new Date(), ...over };
}

jest.mock("@/db", () => ({
  db: {
    insert: jest.fn(() => ({
      values: jest.fn((v: Record<string, unknown>) => {
        mockInsertValues(v);
        return { returning: jest.fn(async () => [mockRow(v)]) };
      }),
    })),
    select: jest.fn(() => ({
      from: jest.fn(() => ({ where: jest.fn(async () => (mockExisting ? [mockExisting] : [])) })),
    })),
    update: jest.fn(() => ({
      set: jest.fn((v: Record<string, unknown>) => {
        mockUpdateSet(v);
        return { where: jest.fn(() => ({ returning: jest.fn(async () => [mockRow({ ...mockExisting, ...v })]) })) };
      }),
    })),
  },
}));

import { createClient, updateClient } from "@/lib/clients/service";

beforeEach(() => {
  jest.clearAllMocks();
  mockExisting = null;
});

describe("client dedupe_key maintenance", () => {
  it("createClient stores the törzsszám key", async () => {
    await createClient("u1", { name: "Acme", taxNumber: "12345678-2-13" });
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ dedupeKey: "tax:12345678" }));
  });

  it("updateClient re-keys when the tax number changes", async () => {
    mockExisting = mockRow({ name: "Acme", taxNumber: null, dedupeKey: "na:acme|" });
    await updateClient("u1", "c1", { taxNumber: "12345678-2-13" });
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ dedupeKey: "tax:12345678" }));
  });
});
