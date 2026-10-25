import { beforeEach, expect, it, vi } from "vitest";
import type { BrcAdminContext } from "./admin-context";
import { listMembers } from "./members";

const year = vi.hoisted(() => vi.fn());
vi.mock("./admin-context", () => ({ readAdminCampYear: year }));
const members = vi.fn();
const dues = vi.fn();
const ctx = {
  claims: { orgId: "camp" },
  client: { members: { list: members }, dues: { list: dues } },
} as unknown as BrcAdminContext;
beforeEach(() => {
  year.mockReset().mockResolvedValue(2027);
  members.mockReset().mockResolvedValue({ data: [{ id: "profile", orgId: "camp" }], nextCursor: null });
  dues.mockReset().mockResolvedValue({ data: [{ userId: "profile", year: 2027, balance: null }], nextCursor: null });
});
it("batches request-bound reads using configured year and profile IDs", async () => {
  const result = await listMembers(ctx);
  expect(dues).toHaveBeenCalledWith({ year: 2027, cursor: undefined });
  expect(result[0].dues?.balance).toBeNull();
  expect(members).toHaveBeenCalledTimes(1);
  expect(dues).toHaveBeenCalledTimes(1);
});
it("does not convert an unavailable financial read into members without dues", async () => {
  dues.mockRejectedValue(new Error("unavailable"));
  await expect(listMembers(ctx)).rejects.toThrow("unavailable");
});
it("rejects cross-camp roster projections", async () => {
  members.mockResolvedValue({ data: [{ id: "other", orgId: "other-camp" }], nextCursor: null });
  await expect(listMembers(ctx)).rejects.toThrow("another camp");
});

it("rejects wrong-year rows instead of silently turning them into missing dues", async () => {
  dues.mockResolvedValue({ data: [{ userId: "profile", year: 2026, balance: "0" }], nextCursor: null });
  await expect(listMembers(ctx)).rejects.toThrow("configured camp year");
});
it("preserves a genuinely missing row and tolerates other current-year members in a filtered dues response", async () => {
  dues.mockResolvedValue({ data: [{ userId: "other-profile", year: 2027, balance: "0" }], nextCursor: null });
  expect((await listMembers(ctx, { role: "member" }))[0].dues).toBeNull();
});
