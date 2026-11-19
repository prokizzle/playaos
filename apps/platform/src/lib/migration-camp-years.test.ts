// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  provisionImportedCampYears: vi.fn(),
  loadLookup: vi.fn(),
  recordMappings: vi.fn(),
  campYearEvent: vi.fn(),
  importMemberCampYears: vi.fn(),
  bindKey: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/db", () => ({
  dbAdmin: { transaction: (fn: (tx: unknown) => unknown) => fn({}) },
}));
vi.mock("@playa-os/portal-data/participation/import-camp-years", () => ({
  importMemberCampYears: mocks.importMemberCampYears,
  provisionImportedCampYears: mocks.provisionImportedCampYears,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-event", () => ({ campYearEvent: mocks.campYearEvent }));
vi.mock("./migration-id-map", () => ({ loadLookup: mocks.loadLookup, recordMappings: mocks.recordMappings }));
vi.mock("./migration-key-binding-write", () => ({ bindKey: mocks.bindKey }));

const {
  importedYearsNote,
  parseIntents,
  provisionCampYearsForImport,
  resolveCampYearsForImport,
  sourceCampYears,
  writeImportedCampYearRows,
} = await import("./migration-camp-years");
const { CAMP_YEAR_INTENT_KEY } = await import("./migration-camp-years");

/** The id-map an earlier run left, by key; `loadLookup` reads it whatever transaction it is given. */
function idMap(recorded: Record<string, string[]>) {
  mocks.loadLookup.mockReset();
  mocks.recordMappings.mockReset();
  mocks.loadLookup.mockImplementation(
    async (_tx: unknown, _orgId: string, key: string) => new Map((recorded[key] ?? []).map((k) => [k, "org-1"])),
  );
}

/** The `<sourceTable> <sourceUuid>` entries one `recordMappings` call wrote. */
const entriesOf = (call: unknown[] | undefined) =>
  ((call?.[2] ?? []) as { sourceTable: string; sourceUuid: string }[]).map((e) => `${e.sourceTable} ${e.sourceUuid}`);

describe("sourceCampYears", () => {
  it("reads a source year and drops a row with no valid status, with a warning", () => {
    const warnings: string[] = [];
    const years = sourceCampYears(
      [
        {
          year: 2024,
          status: "finalized",
          started_at: "2024-01-01T00:00:00Z",
          finalized_at: "2024-09-10T00:00:00Z",
          rolled_from_year: 2023,
          lessons_learned: "",
        },
        { year: 2025, status: "archived" },
      ],
      warnings,
    );
    expect(years).toEqual([
      {
        year: 2024,
        status: "finalized",
        startedAt: "2024-01-01T00:00:00Z",
        finalizedAt: "2024-09-10T00:00:00Z",
        rolledFromYear: 2023,
        lessonsLearned: null,
      },
    ]);
    expect(warnings).toEqual(["A source camp_years row has no valid year or status (2025, archived)."]);
  });
});

describe("parseIntents", () => {
  it("reads <year>:<status> records", () => {
    expect(parseIntents(new Map([["2024:finalized", "e-1"]]))).toEqual(new Map([[2024, { status: "finalized" }]]));
  });

  it("refuses an unreadable record or two records for one year", () => {
    expect(() => parseIntents(new Map([["2024:archived", "e-1"]]))).toThrow(
      'Unreadable camp year import record "2024:archived"',
    );
    expect(() =>
      parseIntents(
        new Map([
          ["2024:finalized", "e-1"],
          ["2024:active", "e-1"],
        ]),
      ),
    ).toThrow("Camp year 2024 has more than one import record");
  });
});

describe("provisionCampYearsForImport", () => {
  it("opens the source years with the recorded intents, warns for each refused year, and notes the imported years", async () => {
    idMap({ [CAMP_YEAR_INTENT_KEY]: ["2024:active"] });
    const refusal = { reason: "2023 has no single event to write to", closed: false };
    mocks.provisionImportedCampYears.mockResolvedValue(new Map([[2023, refusal]]));
    const readSource = vi.fn(async () => [
      { year: 2023, status: "finalized" },
      { year: 2024, status: "finalized" },
    ]);

    const result = await provisionCampYearsForImport("org-1", readSource);

    expect(readSource).toHaveBeenCalledWith("camp_years");
    const [orgId, years, store] = mocks.provisionImportedCampYears.mock.calls[0];
    expect(orgId).toBe("org-1");
    expect(years.map((y: { year: number }) => y.year)).toEqual([2023, 2024]);
    expect(store.intents).toEqual(new Map([[2024, { status: "active" }]]));
    expect(result.refused).toEqual(new Map([[2023, refusal]]));
    expect(result.warnings).toEqual([
      "Camp year 2023 was not opened: 2023 has no single event to write to. Its rows are not imported into any table.",
      importedYearsNote([2024]),
    ]);
  });

  it("writes only the created year's intent, in the transaction that creates it (playa-0i3qp.11.5.13)", async () => {
    idMap({});
    const creation = { tx: "creation" };
    mocks.provisionImportedCampYears.mockImplementation(async (_orgId, _years, store) => {
      await store.recordIntent(creation, 2024, { status: "finalized" }, "ev-2024");
      return new Map();
    });

    await provisionCampYearsForImport("org-1", async () => [{ year: 2024, status: "finalized" }]);

    expect(mocks.recordMappings).toHaveBeenCalledTimes(1);
    expect(mocks.recordMappings.mock.calls[0]?.[0]).toBe(creation);
    expect(entriesOf(mocks.recordMappings.mock.calls[0])).toEqual([`${CAMP_YEAR_INTENT_KEY} 2024:finalized`]);
  });
});

describe("resolveCampYearsForImport", () => {
  it("refuses a provisioned year whose event cannot take rows and writes nothing", async () => {
    idMap({ [CAMP_YEAR_INTENT_KEY]: ["2023:finalized", "2024:finalized", "2025:active"] });
    mocks.campYearEvent.mockImplementation(async (_db: unknown, _orgId: string, year: number) => {
      if (year === 2023) return { status: "missing" };
      if (year === 2024) return { status: "mapped", event: { id: "ev-2024", name: "Camp 2024", status: "archived" } };
      return { status: "mapped", event: { id: "ev-2025", name: "Camp 2025", status: "draft" } };
    });

    const result = await resolveCampYearsForImport("org-1");

    expect([...result.refused.keys()]).toEqual([2023, 2024]);
    expect(result.warnings[0]).toBe(
      "Camp year 2023 cannot take rows: its camp-year mapping is missing. Its rows are not imported into any table.",
    );
    expect(result.warnings.at(-1)).toBe(importedYearsNote([2023, 2024, 2025]));
    expect(mocks.recordMappings).not.toHaveBeenCalled();
  });
});

describe("importedYearsNote", () => {
  it("says the years stay planning until finalized under Org > Import", () => {
    expect(importedYearsNote([2025, 2024, 2025])).toBe(
      "Imported camp years stay planning (2024, 2025). Finalize each year under Org > Import once every row is in.",
    );
    expect(importedYearsNote([])).toBeNull();
  });
});

// #2512: the participation writer binds its key with its first rows, in the same transaction.
describe("writeImportedCampYearRows key binding", () => {
  type RecordRows = (tx: unknown, entries: { sourceUuid: string; participationId: string }[]) => Promise<void>;
  async function recordRowsFor(mapKey: string): Promise<RecordRows> {
    idMap({});
    mocks.bindKey.mockReset();
    mocks.importMemberCampYears.mockReset();
    mocks.importMemberCampYears.mockResolvedValue({ participationIds: [], refused: 0, closed: 0, warnings: [] });
    await writeImportedCampYearRows("org-1", [], mapKey, async () => []);
    const deps = mocks.importMemberCampYears.mock.calls[0]?.[2] as { recordRows: RecordRows };
    return deps.recordRows;
  }

  it("binds the key to member_camp_years before recording the participations", async () => {
    const recordRows = await recordRowsFor("my_years");
    const tx = { id: "tx" };

    await recordRows(tx, [{ sourceUuid: "s1", participationId: "p1" }]);

    expect(mocks.bindKey).toHaveBeenCalledWith(tx, "org-1", "my_years", "member_camp_years");
    expect(mocks.bindKey.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.recordMappings.mock.invocationCallOrder[0] ?? 0,
    );
    expect(entriesOf(mocks.recordMappings.mock.calls[0])).toEqual(["my_years s1"]);
  });

  it("binds nothing when no participation was written", async () => {
    const recordRows = await recordRowsFor("my_years");

    await recordRows({}, []);

    expect(mocks.bindKey).not.toHaveBeenCalled();
  });

  it("records nothing when the binding refuses the key", async () => {
    const recordRows = await recordRowsFor("my_years");
    mocks.bindKey.mockRejectedValueOnce(new Error("key_conflict"));

    await expect(recordRows({}, [{ sourceUuid: "s1", participationId: "p1" }])).rejects.toThrow("key_conflict");
    expect(mocks.recordMappings).not.toHaveBeenCalled();
  });
});
