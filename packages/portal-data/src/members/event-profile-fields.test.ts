import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  limit: vi.fn(),
  where: vi.fn(),
  organizations: vi.fn(),
  events: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        where: (condition: unknown) => {
          db.where(condition);
          return { limit: db.limit };
        },
      }),
    }),
    query: {
      organizations: { findFirst: db.organizations },
      events: { findFirst: db.events },
    },
  },
}));

import {
  isEventCampLogisticsEnabled,
  isEventKitchenEnabled,
  loadYearMainEventProfileFieldApplicability,
  profileFieldApplicability,
} from "./event-requirement-status";

const eventWithPreset = (preset: string, featureOverrides: Record<string, boolean> | null = null) => ({
  org: { preset: "theme_camp", features: null },
  event: { preset, featureOverrides, startDate: "2027-08-29" },
});

describe("event profile-field applicability (real presets)", () => {
  it("asks a camp event for both shirt size and dietary", () => {
    const ctx = eventWithPreset("theme_camp");
    expect(isEventCampLogisticsEnabled(ctx)).toBe(true);
    expect(isEventKitchenEnabled(ctx)).toBe(true);
    expect(profileFieldApplicability(ctx)).toEqual({ dietary: true, tshirtSize: true });
  });

  it("asks a nonprofit event for neither", () => {
    expect(profileFieldApplicability(eventWithPreset("nonprofit"))).toEqual({ dietary: false, tshirtSize: false });
  });

  it("follows each capability independently through event overrides", () => {
    expect(profileFieldApplicability(eventWithPreset("theme_camp", { KitchenManagement: false }))).toEqual({
      dietary: false,
      tshirtSize: true,
    });
  });

  it("asks for nothing when the org or event is missing", () => {
    expect(profileFieldApplicability({ org: undefined, event: undefined })).toEqual({
      dietary: false,
      tshirtSize: false,
    });
  });
});

describe("loadYearMainEventProfileFieldApplicability", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.organizations.mockResolvedValue({ preset: "theme_camp", features: null });
    db.events.mockResolvedValue({ preset: "nonprofit", featureOverrides: null, startDate: "2027-08-29" });
  });

  it("uses the year's single main event, scoped to the org and year", async () => {
    db.limit.mockResolvedValue([{ eventId: "event-main" }]);

    await expect(loadYearMainEventProfileFieldApplicability("org-a", 2027)).resolves.toEqual({
      dietary: false,
      tshirtSize: false,
    });
    expect(new PgDialect().sqlToQuery(db.where.mock.calls[0][0]).params).toEqual(["org-a", 2027]);
    expect(db.limit).toHaveBeenCalledWith(2);
  });

  it.each([[[]], [[{ eventId: "a" }, { eventId: "b" }]]])(
    "returns undefined with no main event or an ambiguous year (%o)",
    async (rows) => {
      db.limit.mockResolvedValue(rows);

      await expect(loadYearMainEventProfileFieldApplicability("org-a", 2027)).resolves.toBeUndefined();
      expect(db.events).not.toHaveBeenCalled();
    },
  );
});
