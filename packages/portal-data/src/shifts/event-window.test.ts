import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

import { loadEventShiftWindow } from "./event-window";

describe("loadEventShiftWindow", () => {
  it("locks the org FOR KEY SHARE before the event FOR SHARE, then reads the window", async () => {
    const execute = vi.fn().mockResolvedValue([]);
    const groupBy = vi.fn().mockResolvedValue([{ startDate: "2027-08-25", endDate: "2027-09-02" }]);
    const select = vi.fn(() => ({ from: () => ({ leftJoin: () => ({ where: () => ({ groupBy }) }) }) }));

    const window = await loadEventShiftWindow({ execute, select } as never, "org-1", "event-1");

    const locks = execute.mock.calls.map(([query]) => new PgDialect().sqlToQuery(query as SQL).sql);
    expect(locks).toHaveLength(2);
    expect(locks[0]).toMatch(/from "organizations" where "organizations"."id" = \$1 for key share/);
    expect(locks[1]).toMatch(/from "events" where .* for share/);
    expect(window).toEqual({ startDate: "2027-08-25", endDate: "2027-09-02" });
  });
});
