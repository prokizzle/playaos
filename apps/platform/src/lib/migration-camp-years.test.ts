// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/db", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-data/participation/import-camp-years", () => ({ importMemberCampYears: vi.fn() }));

const { parseIntents, sourceCampYears } = await import("./migration-camp-years");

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
