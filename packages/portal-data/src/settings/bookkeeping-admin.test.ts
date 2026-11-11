import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ finalize: vi.fn(), rollover: vi.fn(), resync: vi.fn(), lessons: vi.fn() }));
vi.mock("./camp-year-lifecycle", () => ({
  finalizeCampYear: m.finalize,
  rolloverCampYear: m.rollover,
  resyncCampYear: m.resync,
  saveCampYearLessons: m.lessons,
}));
const { bookkeepingOperationResultSchema, runBookkeepingOperation } = await import("./bookkeeping-admin");

const event = { eventId: "11111111-1111-4111-8111-111111111111", link: "adopted", publication: null, blocker: null };
beforeEach(() => {
  vi.resetAllMocks();
});

it("closes without implicitly rolling into the next year", async () => {
  m.finalize.mockResolvedValue({ year: 2030, event, next: null });
  const result = await runBookkeepingOperation("org", { action: "close", year: 2030 });
  expect(m.finalize).toHaveBeenCalledWith("org", 2030, { rollover: false });
  expect(result).toEqual({ success: true, year: 2030, event });
  expect(bookkeepingOperationResultSchema.parse(result)).toEqual(result);
});

it("reports the new planning year and its event for a rollover", async () => {
  const minted = { ...event, link: "minted" };
  m.rollover.mockResolvedValue({ year: 2031, event: minted });
  await expect(runBookkeepingOperation("org", { action: "rollover", year: 2030 })).resolves.toEqual({
    success: true,
    year: 2031,
    event: minted,
  });
  expect(m.rollover).toHaveBeenCalledWith("org", 2030);
});

it("re-checks a year's event link through the lifecycle and reports the outcome", async () => {
  m.resync.mockResolvedValue({ year: 2030, event });
  await expect(runBookkeepingOperation("org", { action: "resync", year: 2030 })).resolves.toEqual({
    success: true,
    year: 2030,
    event,
  });
  expect(m.resync).toHaveBeenCalledWith("org", 2030);
  expect(m.finalize).not.toHaveBeenCalled();
});

it("accepts resync with only a year", async () => {
  const { bookkeepingOperationSchema } = await import("./bookkeeping-admin");
  expect(bookkeepingOperationSchema.safeParse({ action: "resync", year: 2030 }).success).toBe(true);
  expect(bookkeepingOperationSchema.safeParse({ action: "resync", year: 2030, text: "x" }).success).toBe(false);
});

it("saves lessons through the lifecycle and reports no event when the year has none", async () => {
  m.lessons.mockResolvedValue({ year: 2030, event: null });
  await expect(runBookkeepingOperation("org", { action: "lessons", year: 2030, text: "More shade" })).resolves.toEqual({
    success: true,
    year: 2030,
    event: null,
  });
  expect(m.lessons).toHaveBeenCalledWith("org", 2030, "More shade");
});

it("propagates a lifecycle refusal for the route to map", async () => {
  const refusal = Object.assign(new Error("Year 2030 must be active"), { code: "conflict" });
  m.finalize.mockRejectedValue(refusal);
  await expect(runBookkeepingOperation("org", { action: "close", year: 2030 })).rejects.toBe(refusal);
});
