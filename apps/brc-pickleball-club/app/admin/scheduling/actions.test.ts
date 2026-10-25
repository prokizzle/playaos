import { beforeEach, expect, it, vi } from "vitest";
import { connectCalendar, generateBookingToken, removeCalendar, saveAvailability } from "./actions";
const m = vi.hoisted(() => ({ session: vi.fn(), save: vi.fn(), token: vi.fn(), select: vi.fn(), remove: vi.fn() }));
vi.mock("@/lib/cache", () => ({ invalidate: { adminScheduling: vi.fn() } }));
vi.mock("@/lib/playaos/session", () => ({ getSession: m.session }));
vi.mock("@/lib/playaos/scheduling", () => ({
  setAvailability: m.save,
  createBookingToken: m.token,
  selectCalendar: m.select,
  disconnectCalendar: m.remove,
}));
const previous = { ok: false as const, reason: "" };
const ctx = { claims: { role: "admin", profileId: "profile" }, client: {} };
function form(values: Record<string, string> = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}
beforeEach(() => {
  vi.resetAllMocks();
  m.session.mockResolvedValue(ctx);
});
it.each([null, { claims: { role: "member" } }])("independently denies all admin actions", async (session) => {
  m.session.mockResolvedValue(session);
  for (const action of [saveAvailability, generateBookingToken, connectCalendar, removeCalendar])
    expect((await action(previous, form())).ok).toBe(false);
  expect(m.save).not.toHaveBeenCalled();
  expect(m.token).not.toHaveBeenCalled();
  expect(m.select).not.toHaveBeenCalled();
  expect(m.remove).not.toHaveBeenCalled();
});
it("preserves an explicit empty schedule but rejects malformed rows instead of silently clearing", async () => {
  expect((await saveAvailability(previous, form())).ok).toBe(true);
  expect(m.save).toHaveBeenCalledWith(ctx, []);
  expect((await saveAvailability(previous, form({ "day-0": "1", "start-0": "", "end-0": "17:00" }))).ok).toBe(false);
  expect((await saveAvailability(previous, form({ "day-0": "1", "start-0": "17:00", "end-0": "09:00" }))).ok).toBe(
    false,
  );
  expect(m.save).toHaveBeenCalledTimes(1);
});
it("never sends the former default placeholder as booking configuration", async () => {
  expect(
    (
      await generateBookingToken(
        previous,
        form({ applicationId: "00000000-0000-4000-8000-000000000001", bookingLinkId: "default" }),
      )
    ).ok,
  ).toBe(false);
  expect(m.token).not.toHaveBeenCalled();
});
