import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ execute: vi.fn(), find: vi.fn(), update: vi.fn(), set: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: async (fn: (tx: unknown) => unknown) =>
      fn({ execute: m.execute, query: { campYears: { findFirst: m.find } }, update: m.update }),
  },
}));
const { runBookkeepingOperation } = await import("./bookkeeping-admin");
beforeEach(() => {
  vi.resetAllMocks();
  m.update.mockReturnValue({ set: m.set });
  m.set.mockReturnValue({ where: vi.fn() });
});
it("refuses closing a planning year", async () => {
  m.execute.mockResolvedValue([{ status: "planning" }]);
  await expect(runBookkeepingOperation("org", { action: "close", year: 2030 })).rejects.toMatchObject({
    code: "conflict",
  });
  expect(m.update).not.toHaveBeenCalled();
});
it("closes without implicitly rolling into the next year", async () => {
  m.execute.mockResolvedValue([{ status: "active" }]);
  await expect(runBookkeepingOperation("org", { action: "close", year: 2030 })).resolves.toEqual({ success: true });
  expect(m.execute).toHaveBeenCalledOnce();
  expect(m.set).toHaveBeenCalledWith(expect.objectContaining({ status: "finalized" }));
});
it("refuses duplicate next year before RPC", async () => {
  m.execute.mockResolvedValue([{ status: "finalized" }]);
  m.find.mockResolvedValue({ year: 2031 });
  await expect(runBookkeepingOperation("org", { action: "rollover", year: 2030 })).rejects.toMatchObject({
    code: "conflict",
  });
  expect(m.execute).toHaveBeenCalledOnce();
});
it("rolls finalized year through the existing tenant-scoped function", async () => {
  m.execute.mockResolvedValue([{ status: "finalized" }]);
  m.find.mockResolvedValue(undefined);
  await expect(runBookkeepingOperation("org", { action: "rollover", year: 2030 })).resolves.toEqual({ success: true });
  expect(m.execute).toHaveBeenCalledTimes(2);
});
