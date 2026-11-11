import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      campYears: {
        findFirst: vi.fn(),
      },
    },
  },
}));

import { dbAdmin } from "@playa-os/db/client";
import { campYears } from "@playa-os/db/schema";
import { desc } from "drizzle-orm";

import { getActiveYear, getPlanningYear } from "./camp-year-lifecycle-reads";

describe("getActiveYear", () => {
  it("returns the active year row when one exists", async () => {
    vi.mocked(dbAdmin.query.campYears.findFirst).mockResolvedValue({
      year: 2026,
      status: "active",
      orgId: "org-1",
      startedAt: "2026-01-01",
      finalizedAt: null,
      rolledFromYear: 2025,
      lessonsLearned: null,
      createdAt: "2026-01-01",
    });

    const result = await getActiveYear("org-1");
    expect(result).toMatchObject({ year: 2026, status: "active" });
  });

  it("returns null when no active year exists", async () => {
    vi.mocked(dbAdmin.query.campYears.findFirst).mockResolvedValue(undefined);

    const result = await getActiveYear("org-1");
    expect(result).toBeNull();
  });
});

describe("getPlanningYear", () => {
  it("returns the planning year row when one exists", async () => {
    vi.mocked(dbAdmin.query.campYears.findFirst).mockResolvedValue({
      year: 2027,
      status: "planning",
      orgId: "org-1",
      startedAt: null,
      finalizedAt: null,
      rolledFromYear: 2026,
      lessonsLearned: null,
      createdAt: "2026-12-01",
    });

    const result = await getPlanningYear("org-1");
    expect(result).toMatchObject({ year: 2027, status: "planning" });
  });

  it("asks for the newest planning year, since an org can have several", async () => {
    vi.mocked(dbAdmin.query.campYears.findFirst).mockResolvedValue(undefined);

    await getPlanningYear("org-1");
    expect(vi.mocked(dbAdmin.query.campYears.findFirst).mock.lastCall?.[0]).toMatchObject({
      orderBy: [desc(campYears.year)],
    });
  });

  it("returns null when no planning year exists", async () => {
    vi.mocked(dbAdmin.query.campYears.findFirst).mockResolvedValue(undefined);

    const result = await getPlanningYear("org-1");
    expect(result).toBeNull();
  });
});
