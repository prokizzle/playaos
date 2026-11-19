import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({ openImportedCampYear: vi.fn(), campYearEvent: vi.fn() }));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("../settings/camp-year-lifecycle", () => ({
  openImportedCampYear: mocks.openImportedCampYear,
}));
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: vi.fn() }));
vi.mock("../settings/camp-year-event", () => ({ campYearEvent: mocks.campYearEvent }));

const { provisionImportedCampYears } = await import("./import-camp-years");

const source = (year: number, status: "planning" | "active" | "finalized" = "finalized") => ({
  year,
  status,
  startedAt: null,
  finalizedAt: null,
  rolledFromYear: null,
  lessonsLearned: null,
});

describe("provisionImportedCampYears", () => {
  beforeEach(() => {
    mocks.openImportedCampYear.mockReset();
    // By default every opened year's mapping names its event (`ev-<year>`).
    mocks.campYearEvent.mockReset();
    mocks.campYearEvent.mockImplementation(async (_tx: unknown, _orgId: string, year: number) => ({
      status: "mapped",
      event: { id: `ev-${year}`, name: String(year), status: "draft" },
    }));
  });

  it("opens every source year in ascending order and records the intent of a year it creates", async () => {
    const tx = { tag: "tx" };
    mocks.openImportedCampYear.mockImplementation(
      async (_orgId: string, target: { year: number }, opts: { onCreated: (tx: unknown, id: string) => unknown }) => {
        await opts.onCreated(tx, `ev-${target.year}`);
        return { eventId: `ev-${target.year}`, refusal: null };
      },
    );
    const store = { intents: new Map(), recordIntent: vi.fn() };

    const refused = await provisionImportedCampYears("org-1", [source(2024), source(2023, "active")], store);

    expect(refused.size).toBe(0);
    expect(mocks.openImportedCampYear.mock.calls.map(([, target]) => target.year)).toEqual([2023, 2024]);
    expect(store.recordIntent).toHaveBeenCalledWith(tx, 2023, { status: "active" }, "ev-2023");
    expect(store.recordIntent).toHaveBeenCalledWith(tx, 2024, { status: "finalized" }, "ev-2024");
  });

  it("opens a rerun's year with the status recorded the first time, not the source's current one", async () => {
    mocks.openImportedCampYear.mockResolvedValue({ eventId: "ev-2024", refusal: null });
    const store = { intents: new Map([[2024, { status: "active" as const }]]), recordIntent: vi.fn() };

    await provisionImportedCampYears("org-1", [source(2024, "finalized")], store);

    expect(mocks.openImportedCampYear).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ year: 2024, status: "active" }),
      expect.anything(),
    );
    expect(store.recordIntent).not.toHaveBeenCalled();
  });

  it("returns each refused year with why, and closes only a finalized one", async () => {
    mocks.openImportedCampYear.mockImplementation(async (_orgId: string, target: { year: number }) => {
      if (target.year === 2022) return { eventId: null, refusal: "year_finalized" };
      if (target.year === 2023) return { eventId: null, refusal: "event_unresolved" };
      return { eventId: "ev-2024", refusal: null };
    });
    const store = { intents: new Map(), recordIntent: vi.fn() };

    const refused = await provisionImportedCampYears("org-1", [source(2022), source(2023), source(2024)], store);

    expect([...refused]).toEqual([
      [2022, { reason: "2022 is finalized in PlayaOS, so its event is read-only", closed: true }],
      [2023, { reason: "2023 has no single event to write to", closed: false }],
    ]);
  });

  it("refuses a year that opens on an unresolved or foreign camp-year mapping", async () => {
    // An org's own year whose draft event has no dates opens, but campYearEvent cannot resolve it.
    mocks.openImportedCampYear.mockImplementation(async (_orgId: string, target: { year: number }) => ({
      eventId: `ev-${target.year}`,
      refusal: null,
    }));
    mocks.campYearEvent.mockImplementation(async (_tx: unknown, _orgId: string, year: number) => {
      if (year === 2023) return { status: "blocked", reason: "its event has no dates" };
      if (year === 2024) return { status: "mapped", event: { id: "other", name: "Other", status: "draft" } };
      return { status: "mapped", event: { id: `ev-${year}`, name: String(year), status: "draft" } };
    });
    const store = { intents: new Map(), recordIntent: vi.fn() };

    const refused = await provisionImportedCampYears("org-1", [source(2022), source(2023), source(2024)], store);

    expect([...refused]).toEqual([
      [2023, { reason: "2023's camp-year mapping is unresolved (its event has no dates)", closed: false }],
      [2024, { reason: "2024's camp-year mapping does not name its event", closed: false }],
    ]);
  });

  // Copilot (#2512): an archived event's blocker closes its year, at the open and at the mapping read.
  it("closes a year whose event is archived, not left for a re-run", async () => {
    mocks.openImportedCampYear.mockImplementation(async (_orgId: string, target: { year: number }) => {
      if (target.year === 2022)
        return {
          eventId: null,
          refusal: "event_unresolved",
          event: { link: "blocked", eventId: null, blocker: "camp_year_event_archived" },
        };
      return { eventId: `ev-${target.year}`, refusal: null };
    });
    mocks.campYearEvent.mockImplementation(async (_tx: unknown, _orgId: string, year: number) => {
      if (year === 2023) return { status: "blocked", reason: "camp_year_event_archived", archived: true };
      // Copilot (#2512): a mapped event archived after the open closes its year too.
      if (year === 2024) return { status: "mapped", event: { id: "ev-2024", name: "2024", status: "archived" } };
      return { status: "mapped", event: { id: `ev-${year}`, name: String(year), status: "draft" } };
    });
    const store = { intents: new Map(), recordIntent: vi.fn() };

    const refused = await provisionImportedCampYears(
      "org-1",
      [source(2022), source(2023), source(2024), source(2025)],
      store,
    );

    expect([...refused]).toEqual([
      [2022, { reason: "2022's event is archived and read-only", closed: true }],
      [2023, { reason: "2023's event is archived and read-only", closed: true }],
      [2024, { reason: "2024's event is archived and read-only", closed: true }],
    ]);
  });
});
