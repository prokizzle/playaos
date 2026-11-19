import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => {
  // A chained select that resolves to no application, as Drizzle's builder does.
  const select = () => {
    const chain: Record<string, unknown> = {};
    for (const step of ["from", "where", "orderBy"]) chain[step] = () => chain;
    chain.limit = () => Promise.resolve([]);
    return chain;
  };
  const tx = { select, transaction: (fn: (savepoint: unknown) => unknown) => fn(tx) };
  return {
    tx,
    writeParticipation: vi.fn(),
    openImportedCampYear: vi.fn(),
    releaseEventShiftSeats: vi.fn(),
    campYearEvent: vi.fn(),
  };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: (fn: (tx: unknown) => unknown) => fn(mocks.tx) },
}));
vi.mock("./write", () => ({ writeParticipation: mocks.writeParticipation }));
vi.mock("../settings/camp-year-lifecycle", () => ({
  openImportedCampYear: mocks.openImportedCampYear,
}));
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: mocks.releaseEventShiftSeats }));
vi.mock("../settings/camp-year-event", () => ({ campYearEvent: mocks.campYearEvent }));

const { importMemberCampYears, rowDataError } = await import("./import-camp-years");

const YEAR = 2072;
const SOURCE = {
  year: YEAR,
  status: "active" as const,
  startedAt: null,
  finalizedAt: null,
  rolledFromYear: null,
  lessonsLearned: null,
};

/** A failed Drizzle query: the driver's error hangs off `cause`. */
function failedQuery(fields: Record<string, string>): Error {
  return Object.assign(new Error("Failed query: insert ..."), { cause: Object.assign(new Error("pg"), fields) });
}

function store() {
  return { intents: new Map(), recordIntent: vi.fn(), recordRows: vi.fn() };
}

const row = (id: string, values: Record<string, unknown> = {}) => ({
  sourceUuid: id,
  profileId: `profile-${id}`,
  year: YEAR,
  values,
});

describe("rowDataError", () => {
  it.each([
    ["23514", "camp_participation_details_container_item_count_check"],
    ["23502", "arrival_date"],
    ["22007", "arrival_date"],
    ["22P02", "container_item_count"],
  ])("treats SQLSTATE %s as the row's own data", (code, target) => {
    const field: Record<string, string> = code === "23514" ? { constraint_name: target } : { column_name: target };
    expect(rowDataError(failedQuery({ code, ...field }))).toEqual({ code, target });
  });

  it.each(["40001", "40P01", "55P03", "23505", "08006", "ECONNRESET"])("leaves %s to fail the chunk", (code) => {
    expect(rowDataError(failedQuery({ code }))).toBeNull();
  });

  it("is null for an error with no SQLSTATE", () => {
    expect(rowDataError(new Error("boom"))).toBeNull();
  });
});

describe("importMemberCampYears row failures", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.openImportedCampYear.mockResolvedValue({ year: YEAR, created: false, eventId: "event-1", refusal: null });
    mocks.campYearEvent.mockResolvedValue({
      status: "mapped",
      event: { id: "event-1", name: "Burn", status: "active" },
    });
    mocks.writeParticipation.mockImplementation(async (_tx, target: { profileId: string }) => {
      if (target.profileId === "profile-bad") {
        throw failedQuery({ code: "22007", column_name: "arrival_date" });
      }
      return { event: { status: "written", participationId: `p-${target.profileId}` } };
    });
  });

  it("refuses every row of a year whose camp-year mapping is unresolved and records none for a retry", async () => {
    mocks.campYearEvent.mockResolvedValue({ status: "blocked", reason: "its event has no dates" });
    const ids = store();

    const result = await importMemberCampYears("org-1", { rows: [row("a"), row("b")], sourceYears: [SOURCE] }, ids);

    expect(result).toEqual({
      participationIds: [],
      refused: 2,
      // An unresolved mapping is fixed by the org: not a closed year.
      closed: 0,
      warnings: [
        `2 camp year row(s) not imported: ${YEAR}'s camp-year mapping is unresolved (its event has no dates).`,
      ],
    });
    expect(mocks.writeParticipation).not.toHaveBeenCalled();
    expect(ids.recordRows).not.toHaveBeenCalled();
  });

  // 22 (#2512): only a finalized year is closed; the runner codes its rows final and finalize never asks.
  it("counts a finalized year's refused rows as closed", async () => {
    mocks.openImportedCampYear.mockResolvedValue({
      year: YEAR,
      created: false,
      eventId: null,
      refusal: "year_finalized",
    });
    const ids = store();

    const result = await importMemberCampYears("org-1", { rows: [row("a"), row("b")], sourceYears: [SOURCE] }, ids);

    expect(result).toMatchObject({ participationIds: [], refused: 2, closed: 2 });
    expect(mocks.writeParticipation).not.toHaveBeenCalled();
  });

  it("refuses a negative container count before writing, and the rest of the chunk lands", async () => {
    const ids = store();
    const result = await importMemberCampYears(
      "org-1",
      { rows: [row("a"), row("neg", { container_item_count: -2 }), row("b")], sourceYears: [SOURCE] },
      ids,
    );
    expect(result.participationIds).toEqual(["p-profile-a", "p-profile-b"]);
    expect(result.refused).toBe(1);
    expect(result.closed).toBe(0);
    expect(result.warnings).toEqual([
      `1 camp year row(s) not imported: ${YEAR} row neg: container_item_count -2 must be zero or more.`,
    ]);
    expect(mocks.writeParticipation).toHaveBeenCalledTimes(2);
    // Every source row is an annual row.
    expect(mocks.writeParticipation.mock.calls[0]?.[3]).toMatchObject({ ensureAnnualRow: true });
  });

  it("refuses a row the database rejects for its data, naming the column and SQLSTATE", async () => {
    const result = await importMemberCampYears(
      "org-1",
      { rows: [row("a"), row("bad"), row("b")], sourceYears: [SOURCE] },
      store(),
    );
    expect(result.participationIds).toEqual(["p-profile-a", "p-profile-b"]);
    expect(result.warnings).toEqual([
      `1 camp year row(s) not imported: ${YEAR} row bad: rejected by arrival_date (SQLSTATE 22007).`,
    ]);
  });

  it("fails the chunk on an error that is not the row's data", async () => {
    mocks.writeParticipation.mockRejectedValueOnce(failedQuery({ code: "40P01" }));
    const ids = store();
    await expect(
      importMemberCampYears("org-1", { rows: [row("a"), row("b")], sourceYears: [SOURCE] }, ids),
    ).rejects.toThrow("Failed query");
    expect(ids.recordRows).not.toHaveBeenCalled();
  });
});
