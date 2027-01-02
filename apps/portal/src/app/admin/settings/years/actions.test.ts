import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The camp-years settings actions are thin adapters over the camp-year lifecycle
 * (playa-0i3qp.11.5.6): admin gate, org pass-through, refusal mapping, outcomes returned.
 */

const h = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  finalize: vi.fn(),
  rollover: vi.fn(),
  lessons: vi.fn(),
  resync: vi.fn(),
  settingsYears: vi.fn(),
  adminBookkeeping: vi.fn(),
  profile: { role: "admin", adminRoles: [] as string[], isDeveloper: false },
}));

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.requireAdminContext }));
// The real finance rule, over the caller's profile: finalize and resync go through the finance gate.
vi.mock("@playa-os/portal-auth/roles", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-auth/roles")>();
  return { ...actual, hasAdminRole: async (role: "finance") => actual.profileHasAdminRole(h.profile, role) };
});
vi.mock("@/lib/request-event-scope", () => ({}));
vi.mock("@/lib/finance-event-scope", () => ({}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle", () => ({
  finalizeCampYear: h.finalize,
  rolloverCampYear: h.rollover,
  saveCampYearLessons: h.lessons,
  resyncCampYear: h.resync,
}));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { settingsYears: h.settingsYears, adminBookkeeping: h.adminBookkeeping },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));

import { SettingsError } from "@playa-os/portal-data/settings/admin";
import { unverifiedImportedYearMessage } from "@playa-os/portal-data/settings/camp-year-import-intent";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { beginNewYear, finalizeYear, resyncYear, saveLessonsLearned } from "./actions";

const event = { eventId: "11111111-1111-4111-8111-111111111111", link: "adopted", publication: null, blocker: null };

beforeEach(() => {
  vi.resetAllMocks();
  h.requireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  h.profile = { role: "admin", adminRoles: [], isDeveloper: false };
});

/** A delegate with only the scholarship sub-role: requireAdminContext admits them, finance does not. */
function asScholarshipOnly() {
  h.requireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "delegate-1", role: "member" });
  h.profile = { role: "member", adminRoles: ["scholarship"], isDeveloper: false };
}

describe("finance gate on the actions that can publish or archive an event (Copilot 4534549889)", () => {
  it("refuses a scholarship-only admin on finalizeYear without reaching the lifecycle", async () => {
    asScholarshipOnly();
    await expect(finalizeYear(2030)).resolves.toMatchObject({ success: false });
    expect(h.finalize).not.toHaveBeenCalled();
  });

  it("refuses a scholarship-only admin on resyncYear without reaching the lifecycle", async () => {
    asScholarshipOnly();
    await expect(resyncYear(2030)).resolves.toMatchObject({ success: false });
    expect(h.resync).not.toHaveBeenCalled();
  });

  it("admits a finance delegate on finalizeYear and resyncYear", async () => {
    h.requireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "delegate-1", role: "member" });
    h.profile = { role: "member", adminRoles: ["finance"], isDeveloper: false };
    h.finalize.mockResolvedValue({ year: 2030, event, next: null });
    h.resync.mockResolvedValue({ year: 2030, event });
    await expect(finalizeYear(2030)).resolves.toMatchObject({ success: true });
    await expect(resyncYear(2030)).resolves.toMatchObject({ success: true });
  });

  // Beginning a year makes it active, which can publish its event.
  it("refuses a scholarship-only admin on beginNewYear without reaching the lifecycle", async () => {
    asScholarshipOnly();
    await expect(beginNewYear(2030)).resolves.toMatchObject({ success: false });
    expect(h.rollover).not.toHaveBeenCalled();
  });

  // Neither publishes nor archives: its gate stays requireAdminContext.
  it("keeps saveLessonsLearned on the admin gate", async () => {
    asScholarshipOnly();
    h.lessons.mockResolvedValue({ year: 2030, event: null });
    await expect(saveLessonsLearned(2030, "shade")).resolves.toMatchObject({ success: true });
  });
});

describe("finalizeYear", () => {
  it("finalizes without rolling over and returns the year's event outcome", async () => {
    h.finalize.mockResolvedValue({ year: 2030, event, next: null });

    const result = await finalizeYear(2030);

    expect(h.finalize).toHaveBeenCalledWith("org-1", 2030, { rollover: false });
    expect(result).toEqual({ success: true, data: [{ year: 2030, event }] });
    expect(h.settingsYears).toHaveBeenCalled();
  });

  it("surfaces the lifecycle's refusal", async () => {
    h.finalize.mockRejectedValue(new SettingsError("conflict", "Camp year 2030 is planning, not active."));

    const result = await finalizeYear(2030);

    expect(result).toMatchObject({ success: false, error: "Camp year 2030 is planning, not active." });
    expect(h.settingsYears).not.toHaveBeenCalled();
  });

  it("surfaces the refusal to finalize a year the importer provisioned (playa-0i3qp.11.5.13)", async () => {
    h.finalize.mockRejectedValue(new SettingsError("conflict", unverifiedImportedYearMessage(2030)));

    const result = await finalizeYear(2030);

    expect(result).toMatchObject({ success: false, error: unverifiedImportedYearMessage(2030) });
    expect(h.settingsYears).not.toHaveBeenCalled();
  });
});

describe("beginNewYear", () => {
  it("rolls over through the lifecycle and returns the new year's event outcome", async () => {
    const next = { year: 2031, event: { ...event, link: "minted" }, activationBlocker: "another_year_active" };
    h.rollover.mockResolvedValue(next);

    const result = await beginNewYear(2030);

    expect(h.rollover).toHaveBeenCalledWith("org-1", 2030);
    expect(result).toEqual({ success: true, data: [next] });
    expect(h.adminBookkeeping).toHaveBeenCalled();
  });

  it("refuses to roll over a year that is not finalized", async () => {
    h.rollover.mockRejectedValue(new SettingsError("conflict", "Finalize the current year before starting the next"));

    const result = await beginNewYear(2030);

    expect(result).toMatchObject({ success: false, error: "Finalize the current year before starting the next" });
  });
});

describe("saveLessonsLearned", () => {
  it("saves through the lifecycle for the session org", async () => {
    h.lessons.mockResolvedValue({ year: 2030, event: null });

    const result = await saveLessonsLearned(2030, "More shade");

    expect(h.lessons).toHaveBeenCalledWith("org-1", 2030, "More shade");
    expect(result).toEqual({ success: true, data: undefined });
  });

  it("is admin-gated", async () => {
    h.requireAdminContext.mockRejectedValue(new ForbiddenError("Admin role required"));

    const result = await saveLessonsLearned(2030, "x");

    expect(result.success).toBe(false);
    expect(h.lessons).not.toHaveBeenCalled();
  });
});

describe("resyncYear", () => {
  it("re-checks the year's event link for the session org and returns its outcome", async () => {
    h.resync.mockResolvedValue({ year: 2030, event });

    const result = await resyncYear(2030);

    expect(h.resync).toHaveBeenCalledWith("org-1", 2030);
    expect(result).toEqual({ success: true, data: [{ year: 2030, event }] });
    expect(h.settingsYears).toHaveBeenCalled();
    expect(h.adminBookkeeping).toHaveBeenCalled();
  });

  it("is admin-gated", async () => {
    h.requireAdminContext.mockRejectedValue(new ForbiddenError("Admin required"));

    const result = await resyncYear(2030);

    expect(result).toMatchObject({ success: false });
    expect(h.resync).not.toHaveBeenCalled();
  });
});
