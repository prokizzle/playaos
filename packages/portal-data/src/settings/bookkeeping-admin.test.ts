import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  activate: vi.fn(),
  finalize: vi.fn(),
  rollover: vi.fn(),
  resync: vi.fn(),
  lessons: vi.fn(),
}));
vi.mock("./camp-year-lifecycle", () => ({
  NEXT_YEAR_ACTIVATION_BLOCKERS: [
    "another_year_active",
    "later_year_finalized",
    "import_unverified",
    "event_archived",
    "event_unresolved",
  ],
  activateCampYear: m.activate,
  finalizeCampYear: m.finalize,
  rolloverCampYear: m.rollover,
  resyncCampYear: m.resync,
  saveCampYearLessons: m.lessons,
}));
const { bookkeepingOperationResultSchema, bookkeepingOperationSchema, runBookkeepingOperation } = await import(
  "./bookkeeping-admin"
);

const event = { eventId: "11111111-1111-4111-8111-111111111111", link: "adopted", publication: null, blocker: null };
/** What every operation but a rollover or a close with startNext answers besides its year and event. */
const plain = { activationBlocker: null, next: null };
beforeEach(() => {
  vi.resetAllMocks();
});

it("closes without implicitly rolling into the next year", async () => {
  m.finalize.mockResolvedValue({ year: 2030, event, next: null });
  const result = await runBookkeepingOperation("org", { action: "close", year: 2030 });
  expect(m.finalize).toHaveBeenCalledWith("org", 2030, { rollover: false });
  expect(result).toEqual({ success: true, year: 2030, event, ...plain });
  expect(bookkeepingOperationResultSchema.parse(result)).toEqual(result);
});

it("closes and starts the next year in one call when asked", async () => {
  const next = { year: 2031, event: { ...event, publication: "needs_dates" }, activationBlocker: null };
  m.finalize.mockResolvedValue({ year: 2030, event, next });
  const operation = bookkeepingOperationSchema.parse({ action: "close", year: 2030, startNext: true });
  const result = await runBookkeepingOperation("org", operation);
  expect(m.finalize).toHaveBeenCalledWith("org", 2030, { rollover: true });
  expect(result).toEqual({ success: true, year: 2030, event, activationBlocker: null, next });
  expect(bookkeepingOperationResultSchema.parse(result)).toEqual(result);
});

it("starts no year that the other operations would refuse", () => {
  const parses = (operation: object) => bookkeepingOperationSchema.safeParse(operation).success;
  expect(parses({ action: "close", year: 2100, startNext: true })).toBe(false);
  expect(parses({ action: "close", year: 2100 })).toBe(true);
  expect(parses({ action: "close", year: 2099, startNext: true })).toBe(true);
});

it("activates a planning year through the lifecycle", async () => {
  const activated = { ...event, publication: "needs_dates" };
  m.activate.mockResolvedValue({ year: 2031, event: activated });
  const operation = bookkeepingOperationSchema.parse({ action: "activate", year: 2031 });
  await expect(runBookkeepingOperation("org", operation)).resolves.toEqual({
    success: true,
    year: 2031,
    event: activated,
    ...plain,
  });
  expect(m.activate).toHaveBeenCalledWith("org", 2031);
});

it("says why a rollover left the next year in planning", async () => {
  m.rollover.mockResolvedValue({ year: 2031, event, activationBlocker: "import_unverified" });
  const result = await runBookkeepingOperation("org", { action: "rollover", year: 2030 });
  expect(result).toMatchObject({ year: 2031, activationBlocker: "import_unverified" });
  expect(bookkeepingOperationResultSchema.parse(result)).toEqual(result);
});

it("reports the next year and its event for a rollover", async () => {
  const minted = { ...event, link: "minted" };
  m.rollover.mockResolvedValue({ year: 2031, event: minted, activationBlocker: null });
  await expect(runBookkeepingOperation("org", { action: "rollover", year: 2030 })).resolves.toEqual({
    success: true,
    year: 2031,
    event: minted,
    ...plain,
  });
  expect(m.rollover).toHaveBeenCalledWith("org", 2030);
});

it("re-checks a year's event link through the lifecycle and reports the outcome", async () => {
  m.resync.mockResolvedValue({ year: 2030, event });
  await expect(runBookkeepingOperation("org", { action: "resync", year: 2030 })).resolves.toEqual({
    success: true,
    year: 2030,
    event,
    ...plain,
  });
  expect(m.resync).toHaveBeenCalledWith("org", 2030);
  expect(m.finalize).not.toHaveBeenCalled();
});

it("accepts resync with only a year", async () => {
  expect(bookkeepingOperationSchema.safeParse({ action: "resync", year: 2030 }).success).toBe(true);
  expect(bookkeepingOperationSchema.safeParse({ action: "resync", year: 2030, text: "x" }).success).toBe(false);
});

it("saves lessons through the lifecycle and reports no event when the year has none", async () => {
  m.lessons.mockResolvedValue({ year: 2030, event: null });
  await expect(runBookkeepingOperation("org", { action: "lessons", year: 2030, text: "More shade" })).resolves.toEqual({
    success: true,
    year: 2030,
    event: null,
    ...plain,
  });
  expect(m.lessons).toHaveBeenCalledWith("org", 2030, "More shade");
});

it("propagates a lifecycle refusal for the route to map", async () => {
  const refusal = Object.assign(new Error("Year 2030 must be active"), { code: "conflict" });
  m.finalize.mockRejectedValue(refusal);
  await expect(runBookkeepingOperation("org", { action: "close", year: 2030 })).rejects.toBe(refusal);
});
