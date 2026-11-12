import { eventMemberDuesStatus, memberDuesStatus } from "@playa-os/db/schema";
import { PgDialect } from "drizzle-orm/pg-core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";
import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * The dashboard profile hero on the rendered scope (ADR-132). High-risk paths:
 * - event A reads A's dues ledger and counts down to A's start date (the old countdown read the
 *   camp year's activation time, so it never showed);
 * - the annual path reads the scope year's annual dues lines (getAnnualMemberDuesStatus, not the
 *   latest-active-year view) under a different clock year, and shows no countdown;
 * - with no renderable scope the org-wide profile still renders, with no dues read, no dues prompt
 *   and no countdown.
 */

interface Read {
  table: unknown;
  where: unknown;
}

interface HeroProps {
  firstName: string;
  daysToGate: number | null;
  hasPaidDues: boolean | null;
}

const h = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockFindProfile: vi.fn(),
  mockSelect: vi.fn(),
  mockAnnualDues: vi.fn(),
  mockYearsAttended: vi.fn(),
  mockLogError: vi.fn(),
  reads: [] as Read[],
  duesRows: [] as unknown[],
  heroProps: [] as HeroProps[],
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: h.mockRequireOrgContext,
  requireAdminContext: h.mockRequireAdminContext,
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: h.mockSelect, query: { profiles: { findFirst: h.mockFindProfile } } },
}));
vi.mock("@playa-os/db/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/db/queries")>()),
  getAnnualMemberDuesStatus: h.mockAnnualDues,
}));
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({ getYearsAttended: h.mockYearsAttended }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: h.mockLogError }));
vi.mock("next/navigation", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/lib/gravatar", () => ({ getGravatarUrl: () => "gravatar-url" }));
vi.mock("@/components/dashboard/profile-card", () => ({
  ProfileCard: ({ name }: { name: string }) => <p>{`profile:${name}`}</p>,
}));
vi.mock("../components/hero-welcome", () => ({
  HeroWelcome: (props: HeroProps) => {
    h.heroProps.push(props);
    return <p>hero</p>;
  },
}));

import { ProfileSection } from "./profile-section";

// Midday UTC is 2026-08-01 in Los Angeles, the fallback zone for an event with no timezone.
const NOW = new Date("2026-08-01T19:00:00Z");
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn", startDate: "2026-08-24" }, 2026);
const ANNUAL: RenderableEventScope = { kind: "annual", year: 2026 };

/** A select chain that records its table and WHERE and resolves the dues rows. */
function selectChain() {
  const read: Read = { table: undefined, where: undefined };
  const chain = {
    from: vi.fn((table: unknown) => {
      read.table = table;
      h.reads.push(read);
      return chain;
    }),
    where: vi.fn((condition: unknown) => {
      read.where = condition;
      return chain;
    }),
    limit: vi.fn(() => Promise.resolve(h.duesRows)),
  };
  return chain;
}

function duesWhere(table: unknown) {
  const read = h.reads.find((candidate) => candidate.table === table);
  if (!read?.where) throw new Error("dues view was never read");
  return new PgDialect().sqlToQuery(read.where as Parameters<PgDialect["sqlToQuery"]>[0]);
}

function onlyHero(): HeroProps {
  const [props] = h.heroProps;
  if (!props || h.heroProps.length !== 1) throw new Error("expected one hero render");
  return props;
}

async function renderSection(scope: RenderableEventScope | null) {
  return renderToStaticMarkup(await ProfileSection({ scope }));
}

beforeEach(() => {
  for (const mock of [
    h.mockRequireOrgContext,
    h.mockRequireAdminContext,
    h.mockFindProfile,
    h.mockSelect,
    h.mockYearsAttended,
    h.mockLogError,
  ]) {
    mock.mockReset();
  }
  h.reads.length = 0;
  h.heroProps.length = 0;
  h.duesRows = [];
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  h.mockRequireOrgContext.mockResolvedValue({ orgId: "org-1", profileId: "member-1", role: "member" });
  h.mockFindProfile.mockResolvedValue({ name: "Dusty Rose", firstName: "Dusty", email: "dusty@example.com" });
  h.mockYearsAttended.mockResolvedValue([2024, 2025]);
  h.mockSelect.mockImplementation(() => selectChain());
  h.mockAnnualDues.mockReset().mockResolvedValue(null);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("ProfileSection", () => {
  it("reads event A's dues ledger and counts down to A's start date", async () => {
    // Arrange
    h.duesRows = [{ hasPaidBaseDues: true }];

    // Act
    await renderSection(EVENT_A);

    // Assert
    const { sql, params } = duesWhere(eventMemberDuesStatus);
    expect(sql).toContain('"event_member_dues_status"."event_id" = $');
    expect(params).toEqual(["org-1", "event-a", "member-1"]);
    expect(h.reads.some((read) => read.table === memberDuesStatus)).toBe(false);
    expect(onlyHero()).toEqual({ firstName: "Dusty", daysToGate: 23, hasPaidDues: true });
  });

  it("shows no countdown once event A has started", async () => {
    // Arrange
    vi.setSystemTime(new Date("2026-08-30T00:00:00Z"));

    // Act
    await renderSection(EVENT_A);

    // Assert
    expect(onlyHero().daysToGate).toBeNull();
  });

  it("reads the annual year's dues under a different clock year, with no countdown", async () => {
    // Arrange
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));

    // Act
    await renderSection(ANNUAL);

    // Assert
    expect(h.mockAnnualDues).toHaveBeenCalledWith("org-1", "member-1", 2026);
    expect(h.reads.some((read) => read.table === memberDuesStatus)).toBe(false);
    expect(onlyHero()).toEqual({ firstName: "Dusty", daysToGate: null, hasPaidDues: false });
  });

  it("renders the org-wide profile with no dues read, prompt or countdown when no scope is rendered", async () => {
    // Act
    const html = await renderSection(null);

    // Assert
    expect(html).toContain("profile:Dusty Rose");
    expect(h.mockSelect).not.toHaveBeenCalled();
    expect(onlyHero()).toEqual({ firstName: "Dusty", daysToGate: null, hasPaidDues: null });
    expect(h.mockYearsAttended).toHaveBeenCalledWith("member-1", "org-1");
  });

  it("reads the profile scoped to the member and org", async () => {
    // Act
    await renderSection(EVENT_A);

    // Assert
    const [call] = h.mockFindProfile.mock.calls;
    if (!call) throw new Error("profile was never read");
    const where = (call[0] as { where: Parameters<PgDialect["sqlToQuery"]>[0] }).where;
    const { sql, params } = new PgDialect().sqlToQuery(where);
    expect(sql).toContain('"profiles"."id" = $');
    expect(sql).toContain('"profiles"."org_id" = $');
    expect(params).toEqual(["member-1", "org-1"]);
    expect(h.mockLogError).not.toHaveBeenCalled();
  });
});
