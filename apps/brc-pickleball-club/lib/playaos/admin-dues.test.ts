import { expect, it, vi } from "vitest";
import type { BrcAdminContext } from "./admin-context";
import { readAdminDuesSnapshot } from "./admin-dues";
const list = vi.hoisted(() => vi.fn());
vi.mock("./members", () => ({ listMembers: list }));
it("preserves real pre-existing dues rows and canonical eligible payers", async () => {
  const members = [{ id: "member", dues: { amountOwed: "10", amountPaid: "0", balance: "10" } }];
  list.mockResolvedValue(members);
  const payers = [{ id: "member", name: "Member", email: "member@test.com", balance: 10 }];
  const page = vi.fn().mockResolvedValue({ year: 2027, membersForPayment: payers });
  const ctx = { client: { payments: { adminPage: page } } } as unknown as BrcAdminContext;
  expect(await readAdminDuesSnapshot(ctx, 2027)).toEqual({ members, payers });
  expect(page).toHaveBeenCalledWith({ year: 2027 });
  page.mockResolvedValue({ year: 2026, membersForPayment: payers });
  await expect(readAdminDuesSnapshot(ctx, 2027)).rejects.toThrow("configured camp year");
});
