// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const maps = vi.hoisted(() => new Map<string, Map<string, string>>());
const recorded = vi.hoisted(() => [] as unknown[]);
vi.mock("./migration-id-map", () => ({
  loadLookup: vi.fn(async (_tx: unknown, _orgId: string, key: string) => maps.get(key) ?? new Map()),
  hasMappings: vi.fn(async () => [...maps.values()].some((map) => map.size > 0)),
  recordMappings: vi.fn(
    async (_tx: unknown, _orgId: string, entries: { sourceTable: string; sourceUuid: string; targetId: string }[]) => {
      recorded.push(...entries);
      for (const e of entries) {
        const map = maps.get(e.sourceTable) ?? new Map<string, string>();
        if (!map.has(e.sourceUuid)) map.set(e.sourceUuid, e.targetId);
        maps.set(e.sourceTable, map);
      }
    },
  ),
}));

import type { MappingPlan, TableMapping } from "./migration-mapping-types";
import {
  assertImportOrigin,
  attributedYearOf,
  claimImportOrigin,
  loadRequirements,
  loadRequirementYears,
  loadSourceProjects,
  loadYearAttributions,
  ORG_SOURCE_KEY,
  REQUIREMENT_KEY,
  REQUIREMENTS_RECORDED_KEY,
  recordImportProvenance,
  SOURCE_PROJECT_KEY,
  YEAR_ATTRIBUTION_KEY,
} from "./migration-provenance";
import { requirementOf } from "./migration-requirements";

const TX = {} as never;
const ORG = "org-1";
const A = "https://source-a.supabase.co";
const B = "https://source-b.supabase.co";

const payerRequests = (year?: string): TableMapping => ({
  sourceTable: "shelter_assignments",
  targetTable: "shelter_payer_requests",
  enabled: false,
  idStrategy: { kind: "auto" },
  idMapKey: "shelter_assignments:payer_requests",
  rowTransform: "wafw_shelter_payer_request",
  columns: year === undefined ? [] : [{ kind: "constant", targetColumn: "year", value: year }],
  fkRemaps: [],
});
const plan = (tables: TableMapping[]): MappingPlan => ({
  version: 1,
  sourceProfile: "wafw",
  unmappedSourcePolicy: "warn",
  tables,
});

beforeEach(() => {
  maps.clear();
  recorded.length = 0;
});

describe("attributedYearOf", () => {
  it.each([
    ["2025", 2025],
    ["", null],
    ["twenty", null],
  ])("reads the operator's year constant %j", (value, year) => {
    expect(attributedYearOf(payerRequests(value))).toBe(year);
  });

  it("is null with no year constant", () => {
    expect(attributedYearOf(payerRequests())).toBeNull();
  });
});

describe("recordImportProvenance", () => {
  const yearEvents = new Map([
    [2024, "event-2024"],
    [2025, "event-2025"],
  ]);

  // The run claims the org's origin before it opens any year.
  beforeEach(() => {
    maps.set(ORG_SOURCE_KEY, new Map([[A, ORG]]));
  });

  it("refuses to record when the run did not claim the org's origin first", async () => {
    maps.delete(ORG_SOURCE_KEY);
    const run = recordImportProvenance(TX, ORG, { origin: A, plan: plan([]), yearEvents });
    await expect(run).rejects.toMatchObject({ reason: "origin_unrecorded" });
    expect(recorded).toEqual([]);
  });

  it("refuses a plan with a table whose year it could not read, and records nothing", async () => {
    const twice: TableMapping = {
      ...payerRequests("2025"),
      rowTransform: undefined,
      enabled: true,
      columns: [
        { kind: "copy", sourceColumn: "season", targetColumn: "year" },
        { kind: "constant", targetColumn: "year", value: "2025" },
      ],
    };
    const run = recordImportProvenance(TX, ORG, { origin: A, plan: plan([twice]), yearEvents });
    await expect(run).rejects.toMatchObject({ reason: "requirement_unresolvable" });
    expect(recorded).toEqual([]);
  });

  it("records each imported year's source project and the plan's attribution, even for a disabled table", async () => {
    await recordImportProvenance(TX, ORG, { origin: A, plan: plan([payerRequests("2025")]), yearEvents });

    expect(recorded).toEqual([
      { sourceTable: SOURCE_PROJECT_KEY, sourceUuid: `2024:${A}`, targetId: "event-2024" },
      { sourceTable: SOURCE_PROJECT_KEY, sourceUuid: `2025:${A}`, targetId: "event-2025" },
      {
        sourceTable: YEAR_ATTRIBUTION_KEY,
        sourceUuid: "shelter_assignments:payer_requests:2025",
        targetId: "event-2025",
      },
      { sourceTable: REQUIREMENTS_RECORDED_KEY, sourceUuid: "2024", targetId: "event-2024" },
      { sourceTable: REQUIREMENTS_RECORDED_KEY, sourceUuid: "2025", targetId: "event-2025" },
    ]);
  });

  it("records the base-dues Givebutter selection's camp year as its attribution", async () => {
    const provider: TableMapping = {
      sourceTable: "givebutter_active_tier",
      targetTable: "givebutter_tier_mappings",
      enabled: true,
      idStrategy: { kind: "auto" },
      rowTransform: "wafw_base_dues_provider",
      campYear: 2024,
      columns: [],
      fkRemaps: [],
    };
    await recordImportProvenance(TX, ORG, { origin: A, plan: plan([provider]), yearEvents });

    expect(recorded).toContainEqual({
      sourceTable: YEAR_ATTRIBUTION_KEY,
      sourceUuid: "givebutter_active_tier:2024",
      targetId: "event-2024",
    });
  });

  it("records each enabled table of the plan as a requirement, under the org", async () => {
    const shifts: TableMapping = {
      sourceTable: "shifts",
      targetTable: "shifts",
      enabled: true,
      idStrategy: { kind: "auto" },
      columns: [],
      fkRemaps: [],
    };
    await recordImportProvenance(TX, ORG, { origin: A, plan: plan([shifts, payerRequests("2025")]), yearEvents });

    expect(recorded.filter((e) => (e as { sourceTable: string }).sourceTable === REQUIREMENT_KEY)).toEqual([
      { sourceTable: REQUIREMENT_KEY, sourceUuid: requirementOf(shifts), targetId: ORG },
    ]);
  });

  it("records no attribution for a year the import did not open", async () => {
    maps.set(SOURCE_PROJECT_KEY, new Map([[`2024:${A}`, "event-2024"]]));

    await recordImportProvenance(TX, ORG, { origin: A, plan: plan([payerRequests("2030")]), yearEvents });

    expect(recorded.filter((e) => (e as { sourceTable: string }).sourceTable !== REQUIREMENTS_RECORDED_KEY)).toEqual([
      { sourceTable: SOURCE_PROJECT_KEY, sourceUuid: `2025:${A}`, targetId: "event-2025" },
    ]);
  });

  // Copilot round six: the id maps are org-wide, so the gate is too, whichever year the run opens.
  it("refuses an import from another project and records nothing", async () => {
    const run = recordImportProvenance(TX, ORG, { origin: B, plan: plan([payerRequests("2025")]), yearEvents });

    await expect(run).rejects.toMatchObject({ name: "RunPrerequisiteError", reason: "source_project_mismatch" });
    expect(recorded).toEqual([]);
  });
});

describe("claimImportOrigin", () => {
  it("binds a fresh org to the project of its first import", async () => {
    await claimImportOrigin(TX, ORG, A);
    expect(recorded).toEqual([{ sourceTable: ORG_SOURCE_KEY, sourceUuid: A, targetId: ORG }]);
  });

  // Copilot round seven: a first run that opens no year (member_camp_years disabled) records no
  // year origin, so the org-level record is what refuses the clone.
  it("refuses a second project after a first import that opened no year, writing nothing", async () => {
    await claimImportOrigin(TX, ORG, A);
    maps.set("shifts", new Map([["s1", "target-s1"]]));
    recorded.length = 0;
    const before = structuredClone([...maps]);

    await expect(claimImportOrigin(TX, ORG, B)).rejects.toMatchObject({
      name: "RunPrerequisiteError",
      reason: "source_project_mismatch",
    });
    expect(recorded).toEqual([]);
    expect([...maps]).toEqual(before);
  });

  it("accepts the bound project again", async () => {
    maps.set(ORG_SOURCE_KEY, new Map([[A, ORG]]));
    await expect(claimImportOrigin(TX, ORG, A)).resolves.toBeUndefined();
    expect(recorded).toEqual([]);
  });

  it("refuses an org with imported rows but no recorded origin", async () => {
    maps.set("shifts", new Map([["s1", "target-s1"]]));
    await expect(claimImportOrigin(TX, ORG, A)).rejects.toMatchObject({ reason: "origin_unrecorded" });
    expect(recorded).toEqual([]);
  });
});

describe("assertImportOrigin", () => {
  it("accepts an org with no recorded origin, or only this one", () => {
    expect(() => assertImportOrigin(new Map(), B)).not.toThrow();
    expect(() => assertImportOrigin(new Map([[2024, A]]), A)).not.toThrow();
  });

  it("refuses an origin that differs from any recorded year's, naming the recorded one", () => {
    expect(() =>
      assertImportOrigin(
        new Map([
          [2024, A],
          [2025, A],
        ]),
        B,
      ),
    ).toThrow(expect.objectContaining({ reason: "source_project_mismatch", message: expect.stringContaining(A) }));
  });
});

describe("loading what was recorded", () => {
  it("reads each year's project, splitting at the first colon of the origin", async () => {
    maps.set(SOURCE_PROJECT_KEY, new Map([[`2024:${A}`, "e"]]));
    await expect(loadSourceProjects(TX, ORG)).resolves.toEqual(new Map([[2024, A]]));
  });

  it("collects every year a table was attributed to", async () => {
    maps.set(
      YEAR_ATTRIBUTION_KEY,
      new Map([
        ["shelter_assignments:payer_requests:2024", "e1"],
        ["shelter_assignments:payer_requests:2025", "e2"],
      ]),
    );
    await expect(loadYearAttributions(TX, ORG)).resolves.toEqual(
      new Map([["shelter_assignments:payer_requests", new Set([2024, 2025])]]),
    );
  });

  it("reads back recorded requirements and the years they were recorded for", async () => {
    const shifts = payerRequests("2025");
    maps.set(REQUIREMENT_KEY, new Map([[requirementOf(shifts), ORG]]));
    maps.set(REQUIREMENTS_RECORDED_KEY, new Map([["2024", "e"]]));

    await expect(loadRequirements(TX, ORG)).resolves.toEqual([
      expect.objectContaining({ sourceTable: "shelter_assignments", rowTransform: "wafw_shelter_payer_request" }),
    ]);
    await expect(loadRequirementYears(TX, ORG)).resolves.toEqual(new Set([2024]));
  });

  it("refuses a requirement it cannot read rather than skip it", async () => {
    maps.set(REQUIREMENT_KEY, new Map([['{"sourceTable":1}', ORG]]));
    await expect(loadRequirements(TX, ORG)).rejects.toThrow("could not be read");
  });
});
