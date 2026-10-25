import { beforeEach, expect, it, vi } from "vitest";
import { createDiscountCode, createTicket } from "./actions";
const m = vi.hoisted(() => ({ session: vi.fn(), discount: vi.fn(), ticket: vi.fn() }));
vi.mock("@/lib/cache", () => ({ invalidate: { adminGivebutter: vi.fn() } }));
vi.mock("@/lib/playaos/session", () => ({ getSession: m.session }));
const previous = { ok: false as const, reason: "" };
function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}
beforeEach(() => {
  vi.resetAllMocks();
  m.session.mockResolvedValue({
    claims: { role: "admin" },
    client: {
      admin: { givebutter: { campaigns: { discountCodes: { create: m.discount }, tickets: { create: m.ticket } } } },
    },
  });
});
it.each([null, { claims: { role: "member" } }])("denies both provider actions independently", async (session) => {
  m.session.mockResolvedValue(session);
  expect((await createDiscountCode(previous, form({}))).ok).toBe(false);
  expect((await createTicket(previous, form({}))).ok).toBe(false);
  expect(m.discount).not.toHaveBeenCalled();
  expect(m.ticket).not.toHaveBeenCalled();
});
it("uses bound provider endpoints only after finite validated input", async () => {
  expect(
    (await createDiscountCode(previous, form({ campaignId: "1", code: "CAMP", type: "percentage", amount: "20" }))).ok,
  ).toBe(true);
  expect(m.discount).toHaveBeenCalledWith(1, { code: "CAMP", type: "percent", value: 20 });
  expect((await createTicket(previous, form({ campaignId: "1", name: "Camp", price: "Infinity" }))).ok).toBe(false);
  expect(
    (await createTicket(previous, form({ campaignId: "1", name: "Camp", price: "0", totalQuantity: "10" }))).ok,
  ).toBe(true);
  expect(m.ticket).toHaveBeenCalledWith(1, { name: "Camp", price: 0, totalQuantity: 10 });
});
it("does not claim provider writes succeeded on errors", async () => {
  m.discount.mockRejectedValue(new Error("unconfigured"));
  expect(
    (await createDiscountCode(previous, form({ campaignId: "1", code: "CAMP", type: "fixed", amount: "20" }))).ok,
  ).toBe(false);
});

it.each([undefined, "", "   "])(
  "rejects missing or blank ticket prices without creating a free ticket (%s)",
  async (price) => {
    const data = form({ campaignId: "1", name: "Camp" });
    if (price !== undefined) data.set("price", price);
    expect((await createTicket(previous, data)).ok).toBe(false);
    expect(m.ticket).not.toHaveBeenCalled();
  },
);
