/** @jest-environment node */
const mockExecute = jest.fn();
const mockDeleteReturning = jest.fn();
jest.mock("@/db", () => ({
  db: {
    execute: (q: unknown) => mockExecute(q),
    delete: () => ({ where: () => ({ returning: () => mockDeleteReturning() }) }),
  },
}));

import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { EVENT_RETENTION_DAYS, purgeAppEvents, rollupAppEventDay } from "@/lib/analytics/retention";

beforeEach(() => {
  jest.clearAllMocks();
  mockExecute.mockResolvedValue({ rowCount: 4 });
  mockDeleteReturning.mockResolvedValue([{ id: "a" }, { id: "b" }]);
});

describe("retention", () => {
  it("keeps raw events for 12 months (owner decision 2026-12-09)", () => {
    expect(EVENT_RETENTION_DAYS).toBe(365);
  });

  it("purges and returns the number of deleted rows", async () => {
    await expect(purgeAppEvents(new Date("2026-12-09T03:00:00Z"))).resolves.toBe(2);
  });

  it("rolls one UTC day up into app_event_daily without user ids, idempotently", async () => {
    await rollupAppEventDay(new Date("2026-12-08T00:00:00Z"));
    const query = new PgDialect().sqlToQuery(mockExecute.mock.calls[0][0] as SQL);
    expect(query.sql).toMatch(/insert into "app_event_daily"/i);
    expect(query.sql).toMatch(/on conflict .* do update/i);
    expect(query.sql).not.toMatch(/user_id"?\s*,/i);
    expect(query.params).toEqual(expect.arrayContaining(["2026-12-08"]));
  });
});
