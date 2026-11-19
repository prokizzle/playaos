// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/platform-auth", () => ({
  requirePlatformUser: vi.fn(async () => ({ id: "user-1" })),
  requireOrgAccess: vi.fn(async () => ({ id: "org-1", name: "Camp", slug: "camp" })),
}));
vi.mock("@/lib/migration-session", () => ({
  openMigrationSession: vi.fn(async () => ({
    orgId: "org-1",
    projectUrl: "https://src.supabase.co",
    serviceRoleKey: "key",
  })),
}));
const runnerPorts = vi.hoisted(() => ({ readSource: vi.fn(), loadLookup: vi.fn() }));
vi.mock("@/lib/migration-execute", () => ({
  createRunnerPorts: vi.fn(() => runnerPorts),
  createSourceReader: vi.fn(() => runnerPorts.readSource),
}));
vi.mock("@/lib/migration-source", () => ({
  SOURCE_KEY_NOT_SERVICE_ROLE: "source_key_not_service_role",
  verifyServiceRoleKey: vi.fn(async () => ({ ok: true })),
  fetchOpenApiSpec: vi.fn(),
  extractTableNames: (spec: { tables: string[] }) => spec.tables,
  normalizeSourceUrl: (url: string) => url,
}));
vi.mock("@/lib/migration-camp-years", () => ({ loadIntents: vi.fn() }));
vi.mock("@/lib/migration-year-pending", () => ({ importedYearPending: vi.fn() }));
vi.mock("@/lib/migration-finalize", () => ({
  finalizeImportedYear: vi.fn(),
  loadImportProvenance: vi.fn(async () => ({
    projects: new Map([[2025, "https://src.supabase.co"]]),
    attributions: new Map(),
    requirements: [],
    requirementYears: new Set([2025]),
  })),
  sourceMatches: (projects: Map<number, string>, year: number, origin: string) =>
    projects.has(year) ? projects.get(year) === origin : null,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-import-intent", () => ({
  importedYearVerified: vi.fn(async () => false),
}));
const where = vi.fn(async () => [{ year: 2025, status: "planning" }]);
vi.mock("@playa-os/db", () => ({
  campYears: {},
  dbAdmin: {
    select: () => ({ from: () => ({ where }) }),
    transaction: vi.fn(async (work: (tx: unknown) => unknown) => work({})),
  },
}));
const logError = vi.fn();
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: (...args: unknown[]) => logError(...args) }));

import { loadIntents } from "@/lib/migration-camp-years";
import { createSourceReader } from "@/lib/migration-execute";
import { finalizeImportedYear, loadImportProvenance } from "@/lib/migration-finalize";
import { SourceReadError } from "@/lib/migration-run-errors";
import { fetchOpenApiSpec, verifyServiceRoleKey } from "@/lib/migration-source";
import { importedYearPending } from "@/lib/migration-year-pending";

import { finalizeImportedYearAction, listImportedYears } from "./finalize-action";

const spec = (tables: string[]) => ({ ok: true as const, spec: { tables } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchOpenApiSpec).mockResolvedValue(spec(["camp_years", "shifts"]));
});

describe("listImportedYears", () => {
  it("returns no years when the org has no import records", async () => {
    vi.mocked(loadIntents).mockResolvedValue(new Map());
    await expect(listImportedYears("org-1", { sessionHandle: "h" })).resolves.toEqual({ ok: true, years: [] });
  });

  it("lists each year with its source check, against the tables the source exposes", async () => {
    vi.mocked(loadIntents).mockResolvedValue(new Map([[2025, { status: "finalized" }]]));
    const pending = { year: 2025, pending: [], yearCount: 0, orgCount: 0, total: 0, vanished: [], excluded: [] };
    vi.mocked(importedYearPending).mockResolvedValue(pending);

    await expect(listImportedYears("org-1", { sessionHandle: "h" })).resolves.toEqual({
      ok: true,
      years: [
        {
          year: 2025,
          recordedStatus: "finalized",
          status: "planning",
          verified: false,
          sourceMatches: true,
          requirementsRecorded: true,
          requirementsReadable: true,
          pending,
        },
      ],
    });
    expect(importedYearPending).toHaveBeenCalledWith(2025, expect.anything(), {
      sourceTables: new Set(["camp_years", "shifts"]),
      attributions: new Map(),
      requirements: [],
    });
  });

  // Copilot round seven: one unreadable recorded table must not take down the whole listing.
  it("lists each year as unreadable, counting nothing, when a recorded requirement cannot be read", async () => {
    vi.mocked(loadIntents).mockResolvedValue(new Map([[2025, { status: "finalized" }]]));
    vi.mocked(loadImportProvenance).mockResolvedValueOnce({
      projects: new Map([[2025, "https://src.supabase.co"]]),
      attributions: new Map(),
      requirements: null,
      requirementYears: new Set([2025]),
    });

    const result = await listImportedYears("org-1", { sessionHandle: "h" });

    expect(result).toMatchObject({ ok: true, years: [{ year: 2025, requirementsReadable: false, pending: null }] });
    expect(importedYearPending).not.toHaveBeenCalled();
  });

  // Copilot 4548142934: without the schema an absent table and an unreadable one look alike.
  it("refuses when the source schema cannot be read", async () => {
    vi.mocked(fetchOpenApiSpec).mockResolvedValue({ ok: false, error: "The service role key was rejected." });
    await expect(listImportedYears("org-1", { sessionHandle: "h" })).resolves.toEqual({
      ok: false,
      error: "The service role key was rejected.",
    });
    expect(loadIntents).not.toHaveBeenCalled();
  });

  // Copilot 4548142864: several years share one id-map read per key.
  it("reads each source table and id map once per request", async () => {
    vi.mocked(loadIntents).mockResolvedValue(
      new Map([
        [2024, { status: "finalized" }],
        [2025, { status: "finalized" }],
      ]),
    );
    runnerPorts.loadLookup.mockResolvedValue(new Map());
    runnerPorts.readSource.mockResolvedValue([]);
    vi.mocked(importedYearPending).mockImplementation(async (year, ports) => {
      await ports.loadLookup("shifts");
      await ports.readSource("shifts");
      return { year, pending: [], yearCount: 0, orgCount: 0, total: 0, vanished: [], excluded: [] };
    });

    await listImportedYears("org-1", { sessionHandle: "h" });
    expect(runnerPorts.loadLookup).toHaveBeenCalledTimes(1);
    expect(runnerPorts.readSource).toHaveBeenCalledTimes(1);
  });

  // Copilot round twelve: certifying a year reads the source with the keys-only second pass.
  it("reads the source with verification on", async () => {
    vi.mocked(loadIntents).mockResolvedValue(new Map());
    await listImportedYears("org-1", { sessionHandle: "h" });
    expect(createSourceReader).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1" }), { verify: true });
  });

  // Copilot 4547546296: a source failure must come back as an error, not reject the action.
  it("logs a failed read and returns a message, not the error", async () => {
    const cause = new Error("source rejected the key");
    vi.mocked(loadIntents).mockRejectedValue(cause);
    await expect(listImportedYears("org-1", { sessionHandle: "h" })).resolves.toEqual({
      ok: false,
      error: "The source could not be read. Check the migration source connection and try again.",
    });
    expect(logError).toHaveBeenCalledWith(cause, { action: "migrationListImportedYears", extra: { orgId: "org-1" } });
  });
});

// Copilot 4550242101: a read the source's RLS filtered is not evidence of the whole source.
describe("the service-role re-check", () => {
  const refusal = {
    ok: false as const,
    reason: "source_key_not_service_role" as const,
    error: "The source key is not a service role key.",
  };

  it("refuses finalize with source_key_not_service_role, reading nothing", async () => {
    vi.mocked(verifyServiceRoleKey).mockResolvedValueOnce(refusal);
    await expect(finalizeImportedYearAction("org-1", { sessionHandle: "h", year: 2025 })).resolves.toEqual({
      ok: false,
      outcome: "source_key_not_service_role",
      error: refusal.error,
    });
    expect(verifyServiceRoleKey).toHaveBeenCalledWith("https://src.supabase.co", "key");
    expect(fetchOpenApiSpec).not.toHaveBeenCalled();
    expect(finalizeImportedYear).not.toHaveBeenCalled();
  });

  it("refuses the listing too, counting nothing", async () => {
    vi.mocked(verifyServiceRoleKey).mockResolvedValueOnce({
      ...refusal,
      error: "The source key could not be verified as a service role key.",
    });
    const result = await listImportedYears("org-1", { sessionHandle: "h" });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("could not be verified") });
    expect(loadIntents).not.toHaveBeenCalled();
  });
});

describe("finalizeImportedYearAction", () => {
  it("finalizes against the connected project's origin and tables", async () => {
    vi.mocked(finalizeImportedYear).mockResolvedValue({ ok: true, outcome: "verified", year: 2025, excluded: [] });

    await expect(finalizeImportedYearAction("org-1", { sessionHandle: "h", year: 2025 })).resolves.toEqual({
      ok: true,
      outcome: "verified",
      year: 2025,
      excluded: [],
    });
    expect(finalizeImportedYear).toHaveBeenCalledWith(
      "org-1",
      2025,
      "user-1",
      expect.objectContaining({ origin: "https://src.supabase.co", sourceTables: new Set(["camp_years", "shifts"]) }),
    );
  });

  // A read that could not see every source row says which table, instead of a generic failure.
  it("names an incomplete source read", async () => {
    const cause = new SourceReadError("source_read_truncated", "shifts", 'The read of "shifts" was incomplete: x.');
    vi.mocked(finalizeImportedYear).mockRejectedValue(cause);

    await expect(finalizeImportedYearAction("org-1", { sessionHandle: "h", year: 2025 })).resolves.toEqual({
      ok: false,
      outcome: "error",
      error: cause.message,
    });
  });
});
