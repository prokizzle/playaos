import { describe, expect, it } from "vitest";

import { eventConfigurationSchema, eventPhaseSchema, isEventStatusTransitionAllowed } from "./events";

const draft = { name: "Community Arts Weekend", slug: "arts-weekend" };
const published = {
  ...draft,
  status: "published",
  startDate: "2027-12-31",
  endDate: "2028-01-02",
  timezone: "America/New_York",
};

describe("canonical event configuration", () => {
  it("allows an incomplete draft without inventing dates or timezone", () => {
    expect(eventConfigurationSchema.parse(draft)).toMatchObject({ status: "draft", startDate: null, timezone: null });
  });

  it("supports a published event across New Year without a year identity", () => {
    expect(eventConfigurationSchema.parse(published)).toMatchObject(published);
  });

  it.each(["startDate", "endDate", "timezone"])("requires %s before publication", (field) => {
    expect(eventConfigurationSchema.safeParse({ ...published, [field]: null }).success).toBe(false);
  });

  it.each([
    { name: " " },
    { slug: "Another Event" },
    { startDate: "2027-02-29" },
    { endDate: "2027-12-30" },
    { timezone: "Not/A-Timezone" },
    { timezone: "+01:00" },
    { capacity: 0 },
    { capacity: 1.5 },
    { capacity: 2_147_483_648 },
    { status: "active" },
    { registrationMode: "anyone" },
    { featureOverrides: { ShelterManagement: "false" } },
    { featureOverrides: { ArbitraryFeature: true } },
    { referenceSource: "burning-man" },
    { referenceId: "external-edition" },
    { orgId: "client-supplied-tenant" },
    { year: 2027 },
  ])("rejects invalid or misplaced configuration %j", (patch) => {
    expect(eventConfigurationSchema.safeParse({ ...published, ...patch }).success).toBe(false);
  });

  it("preserves explicit module overrides without making them authorization", () => {
    expect(
      eventConfigurationSchema.parse({ ...draft, featureOverrides: { ShelterManagement: false } }).featureOverrides,
    ).toEqual({ ShelterManagement: false });
  });

  it("normalizes case and timezone aliases to identifiers PostgreSQL can validate", () => {
    expect(eventConfigurationSchema.parse({ ...published, timezone: "america/new_york" }).timezone).toBe(
      "America/New_York",
    );
    expect(eventConfigurationSchema.parse({ ...published, timezone: "Etc/UTC" }).timezone).toBe("UTC");
  });

  it("accepts optional public reference context without requiring a registry", () => {
    expect(
      eventConfigurationSchema.parse({ ...draft, referenceSource: "festival", referenceId: "synthetic-love-burn" }),
    ).toMatchObject({ referenceSource: "festival", referenceId: "synthetic-love-burn" });
  });

  it("compares registration instants rather than lexicographic timezone offsets", () => {
    expect(
      eventConfigurationSchema.safeParse({
        ...draft,
        registrationOpensAt: "2027-01-01T09:00:00+02:00",
        registrationClosesAt: "2027-01-01T08:00:00Z",
      }).success,
    ).toBe(true);
    expect(
      eventConfigurationSchema.safeParse({
        ...draft,
        registrationOpensAt: "2027-01-01T09:00:00Z",
        registrationClosesAt: "2027-01-01T10:00:00+02:00",
      }).success,
    ).toBe(false);
  });
});

describe("event phases", () => {
  it("supports explicit setup dates before the main event", () => {
    expect(
      eventPhaseSchema.safeParse({ key: "setup", label: "Setup", startDate: "2027-12-28", endDate: "2027-12-30" })
        .success,
    ).toBe(true);
  });

  it("rejects inverted phase dates", () => {
    expect(
      eventPhaseSchema.safeParse({ key: "setup", label: "Setup", startDate: "2027-12-30", endDate: "2027-12-28" })
        .success,
    ).toBe(false);
  });
});

describe("event lifecycle", () => {
  it.each([
    ["draft", "draft", true],
    ["draft", "published", true],
    ["draft", "archived", true],
    ["published", "published", true],
    ["published", "archived", true],
    ["published", "draft", false],
    ["archived", "draft", false],
    ["archived", "published", false],
    ["archived", "archived", true],
  ] as const)("%s → %s is allowed: %s", (from, to, expected) => {
    expect(isEventStatusTransitionAllowed(from, to)).toBe(expected);
  });
});
