import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The bookkeeping year actions are thin adapters over the camp-year lifecycle
 * (`@playa-os/portal-data/settings/camp-year-lifecycle`, playa-0i3qp.11.5.6). These tests pin the
 * adapter: the finance gate, the org passed through, the refusal mapping and the outcomes returned.
 */

const h = vi.hoisted(() => ({
  profileFindFirst: vi.fn(),
  requireAdminContext: vi.fn(),
  start: vi.fn(),
  activate: vi.fn(),
  finalize: vi.fn(),
  invalidate: { adminBookkeeping: vi.fn(), settingsYears: vi.fn() },
}));

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { profiles: { findFirst: (...a: unknown[]) => h.profileFindFirst(...a) } } },
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.requireAdminContext }));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle", () => ({
  startCampYear: h.start,
  activateCampYear: h.activate,
  finalizeCampYear: h.finalize,
}));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: h.invalidate }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));

import { SettingsError } from "@playa-os/portal-data/settings/admin";
import { unverifiedImportedYearMessage } from "@playa-os/portal-data/settings/camp-year-import-intent";

import { activateYear, closeYear, startCampYear } from "./actions";

const event = { eventId: "11111111-1111-4111-8111-111111111111", link: "adopted", publication: null, blocker: null };

beforeEach(() => {
  vi.resetAllMocks();
  h.requireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "profile-1" });
  h.profileFindFirst.mockResolvedValue({ role: "admin", adminRoles: ["finance"], isDeveloper: false });
});

describe("finance gate: a scholarship-only admin is refused (Copilot 4534549889)", () => {
  it.each([
    ["startCampYear", () => startCampYear(2026), () => h.start],
    ["activateYear", () => activateYear(2026), () => h.activate],
    ["closeYear", () => closeYear(2026), () => h.finalize],
  ] as const)("%s", async (_name, run, lifecycle) => {
    h.profileFindFirst.mockResolvedValue({ role: "member", adminRoles: ["scholarship"], isDeveloper: false });

    await expect(run()).resolves.toMatchObject({
      success: false,
      error: expect.stringContaining("Finance role required"),
    });
    expect(lifecycle()).not.toHaveBeenCalled();
  });
});

describe("activateYear", () => {
  it("returns error when finance role is missing, without reaching the lifecycle", async () => {
    h.profileFindFirst.mockResolvedValue({ role: "admin", adminRoles: ["operations"], isDeveloper: false });

    const result = await activateYear(2026);

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("Finance role required") });
    expect(h.activate).not.toHaveBeenCalled();
  });

  it("activates through the lifecycle for the session org and returns the event outcome", async () => {
    const outcome = { year: 2026, event: { ...event, publication: "needs_dates" } };
    h.activate.mockResolvedValue(outcome);

    const result = await activateYear(2026);

    expect(h.activate).toHaveBeenCalledWith("org-1", 2026);
    expect(result).toEqual({ success: true, data: [outcome] });
    expect(h.invalidate.adminBookkeeping).toHaveBeenCalled();
    expect(h.invalidate.settingsYears).toHaveBeenCalled();
  });

  it("surfaces the lifecycle's conflict message", async () => {
    h.activate.mockRejectedValue(new SettingsError("conflict", "Year 2025 is already active. Finalize it first."));

    const result = await activateYear(2026);

    expect(result).toMatchObject({ success: false, error: "Year 2025 is already active. Finalize it first." });
    expect(h.invalidate.adminBookkeeping).not.toHaveBeenCalled();
  });

  it("surfaces the lifecycle's not-found message", async () => {
    h.activate.mockRejectedValue(new SettingsError("not_found", "Camp year 2026 not found"));

    const result = await activateYear(2026);

    expect(result).toMatchObject({ success: false, error: "Camp year 2026 not found" });
  });
});

describe("startCampYear", () => {
  it("starts the first year through the lifecycle and returns its minted event", async () => {
    const outcome = { year: 2026, event: { ...event, link: "minted" } };
    h.start.mockResolvedValue(outcome);

    const result = await startCampYear(2026);

    expect(h.start).toHaveBeenCalledWith("org-1", 2026);
    expect(result).toEqual({ success: true, data: [outcome] });
    // Starting as active can publish the year's event, so it checks the finance role.
    expect(h.profileFindFirst).toHaveBeenCalled();
  });

  it("returns the lifecycle's conflict when the org already has camp years", async () => {
    h.start.mockRejectedValue(new SettingsError("conflict", "This org already has camp years."));

    const result = await startCampYear(2026);

    expect(result).toMatchObject({ success: false, error: "This org already has camp years." });
  });
});

describe("closeYear", () => {
  it("returns error when finance role is missing", async () => {
    h.profileFindFirst.mockResolvedValue({ role: "admin", adminRoles: ["membership"], isDeveloper: false });

    const result = await closeYear(2025);

    expect(result.success).toBe(false);
    expect(h.finalize).not.toHaveBeenCalled();
  });

  it("finalizes with rollover and returns the closed and the new year's outcomes", async () => {
    const next = { year: 2026, event: { ...event, link: "minted" } };
    h.finalize.mockResolvedValue({ year: 2025, event: { ...event, link: "adopted" }, next });

    const result = await closeYear(2025);

    expect(h.finalize).toHaveBeenCalledWith("org-1", 2025, { rollover: true });
    expect(result).toEqual({ success: true, data: [{ year: 2025, event: { ...event, link: "adopted" } }, next] });
  });

  it("surfaces the refusal to close a year the importer provisioned (playa-0i3qp.11.5.13)", async () => {
    h.finalize.mockRejectedValue(new SettingsError("conflict", unverifiedImportedYearMessage(2025)));

    const result = await closeYear(2025);

    expect(result).toMatchObject({ success: false, error: unverifiedImportedYearMessage(2025) });
  });

  it("surfaces a year that is not active", async () => {
    h.finalize.mockRejectedValue(
      new SettingsError("conflict", "Camp year 2025 is finalized, not active. Only active years can be closed."),
    );

    const result = await closeYear(2025);

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("Only active years can be closed") });
  });
});
