import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ find: vi.fn(), remove: vi.fn(), update: vi.fn(), insert: vi.fn() }));
vi.mock("@playa-os/db/client", () => {
  const db = { query: { importantDates: { findFirst: m.find } }, delete: m.remove, update: m.update, insert: m.insert };
  return { dbAdmin: { ...db, transaction: async (fn: (tx: unknown) => unknown) => fn(db) } };
});
vi.mock("../queries/active-year", () => ({ getActiveYear: vi.fn() }));
const { updateAdminImportantDates } = await import("./important-dates-admin");
beforeEach(() => {
  vi.resetAllMocks();
  m.remove.mockReturnValue({ where: vi.fn() });
  m.update.mockReturnValue({ set: () => ({ where: vi.fn() }) });
});
it("does not delete protected system dates", async () => {
  m.find.mockResolvedValue({ id: "date", isSystem: true });
  await expect(updateAdminImportantDates("org", { action: "delete", id: "date" })).rejects.toThrow(
    "System dates cannot be deleted",
  );
  expect(m.remove).not.toHaveBeenCalled();
});
it("does not edit missing or foreign dates", async () => {
  m.find.mockResolvedValue(undefined);
  await expect(updateAdminImportantDates("org", { action: "delete", id: "other" })).rejects.toMatchObject({
    code: "not_found",
  });
  expect(m.remove).not.toHaveBeenCalled();
});
it("deletes ordinary dates", async () => {
  m.find.mockResolvedValue({ id: "date", isSystem: false });
  await expect(updateAdminImportantDates("org", { action: "delete", id: "date" })).resolves.toEqual({ success: true });
  expect(m.remove).toHaveBeenCalledOnce();
});
