import { createAuthFailureRecorder } from "@/lib/webshop/auth-failure";

const PK = `ih_pk_${"a".repeat(32)}`;
const T0 = new Date("2026-12-05T12:00:00Z");

function setup(connection: { id: string } | null = { id: "conn1" }) {
  const stamp = jest.fn().mockResolvedValue(undefined);
  const find = jest.fn().mockResolvedValue(connection);
  return { stamp, find, record: createAuthFailureRecorder({ findConnectionByPublicKey: find, stamp }) };
}

describe("webshop auth-failure stamping", () => {
  it("stamps the connection the public key belongs to", async () => {
    const { record, stamp } = setup();
    await record(PK, T0);
    expect(stamp).toHaveBeenCalledWith("conn1", T0);
  });

  it("ignores garbage that is not shaped like a public key (no lookup at all)", async () => {
    const { record, find, stamp } = setup();
    await record("garbage", T0);
    await record("ih_pk_short", T0);
    expect(find).not.toHaveBeenCalled();
    expect(stamp).not.toHaveBeenCalled();
  });

  it("does nothing when the key belongs to no webshop connection", async () => {
    const { record, stamp } = setup(null);
    await record(PK, T0);
    expect(stamp).not.toHaveBeenCalled();
  });

  it("writes at most once per minute per connection", async () => {
    const { record, stamp } = setup();
    await record(PK, T0);
    await record(PK, new Date(T0.getTime() + 30_000));
    expect(stamp).toHaveBeenCalledTimes(1);
    await record(PK, new Date(T0.getTime() + 61_000));
    expect(stamp).toHaveBeenCalledTimes(2);
  });

  it("never throws (best effort)", async () => {
    const stamp = jest.fn().mockRejectedValue(new Error("db down"));
    const record = createAuthFailureRecorder({ findConnectionByPublicKey: async () => ({ id: "c" }), stamp });
    await expect(record(PK, T0)).resolves.toBeUndefined();
  });
});
