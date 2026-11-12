import { adminTeamMembers, adminTeams } from "@playa-os/db/schema";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * Admin teams page on the ADR-132 event scope. High-risk paths:
 * - the team read carries the org and the scope predicate (event-stamped teams OR legacy teams of
 *   the event's camp-year provenance; on the annual path, unclaimed teams of the scope's year);
 * - the year comes from the scope, never the server clock or a `?year=` search param;
 * - a scope the page cannot render shows the notice and reads no teams;
 * - the form and cards receive the rendered scope token, keyed by it.
 */

const db = vi.hoisted(() => ({
  teamRows: [] as Record<string, unknown>[],
  memberRows: [] as Record<string, unknown>[],
  selectWheres: [] as { table: unknown; where: unknown }[],
}));

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockFindProfiles: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: (scope: { kind: string; event?: { id: string }; year?: number }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: function AdminScopeUnavailable() {
    return null;
  },
}));
vi.mock("./team-card", () => ({
  TeamCard: function TeamCard() {
    return null;
  },
}));
vi.mock("./team-form", () => ({
  TeamForm: function TeamForm() {
    return null;
  },
}));

/** A chainable stand-in for the select builder; it records each where clause with its table. */
vi.mock("@playa-os/db/client", async () => {
  const schema = await import("@playa-os/db/schema");
  const rowsFor = (table: unknown) => (table === schema.adminTeams ? db.teamRows : db.memberRows);
  function selectChain() {
    let table: unknown;
    const chain = {
      from(t: unknown) {
        table = t;
        return chain;
      },
      where(where: unknown) {
        db.selectWheres.push({ table, where });
        return chain;
      },
      orderBy: async () => rowsFor(table),
      // biome-ignore lint/suspicious/noThenProperty: the member read awaits the builder directly.
      then(resolve: (rows: unknown) => unknown, reject: (error: unknown) => unknown) {
        return Promise.resolve(rowsFor(table)).then(resolve, reject);
      },
    };
    return chain;
  }
  return {
    dbAdmin: {
      select: selectChain,
      query: { profiles: { findMany: h.mockFindProfiles } },
    },
  };
});

const { default: TeamsSettingsPage } = await import("./page");
const { TeamCard } = await import("./team-card");
const { TeamForm } = await import("./team-form");
const { AdminScopeUnavailable } = await import("@/components/admin-scope-unavailable");

const dialect = new PgDialect();
function toQuery(where: unknown) {
  const query = dialect.sqlToQuery(where as SQL);
  return { sql: query.sql.replace(/\s+/g, " "), params: query.params };
}

function whereFor(table: unknown) {
  return db.selectWheres.find((entry) => entry.table === table)?.where;
}

interface El {
  type?: unknown;
  key?: unknown;
  props?: Record<string, unknown> & { children?: unknown };
}

function findAll(node: unknown, match: (el: El) => boolean): El[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, match));
  const el = node as El;
  return [...(match(el) ? [el] : []), ...findAll(el.props?.children, match)];
}

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join("");
  if (typeof node === "object") {
    const el = node as El;
    if (typeof el.type === "function") return collectText((el.type as (p: unknown) => unknown)(el.props ?? {}));
    return collectText(el.props?.children);
  }
  return "";
}

const ADMIN = { orgId: "org-1", profileId: "p-1", role: "admin" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Event A" });
const TEAM_A = {
  id: "team-a",
  name: "Gate",
  description: null,
  responsibilities: null,
  eventId: "event-a",
  year: 2026,
  orgId: "org-1",
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2031-07-01T12:00:00Z"));
  h.mockRequireAdminContext.mockReset();
  h.mockGetScope.mockReset();
  h.mockFindProfiles.mockReset();
  h.mockRequireAdminContext.mockResolvedValue(ADMIN);
  h.mockGetScope.mockResolvedValue(EVENT_A);
  h.mockFindProfiles.mockResolvedValue([{ id: "u-1", name: "Ada", email: "ada@example.com" }]);
  db.teamRows = [TEAM_A];
  db.memberRows = [{ id: "m-1", teamId: "team-a", userId: "u-1", role: "lead" }];
  db.selectWheres.length = 0;
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("admin teams page event scope", () => {
  it("reads event A's teams, and legacy teams only for its year's sole camp-year mapping, org-pinned", async () => {
    const tree = await TeamsSettingsPage();

    const { sql, params } = toQuery(whereFor(adminTeams));
    expect(sql).toContain('"admin_teams"."org_id" = $1');
    expect(sql).toContain('"admin_teams"."event_id" = $2 or ("admin_teams"."event_id" is null and exists (');
    expect(sql).toContain(
      'from legacy_camp_year_details lcy where lcy.org_id = $3 and lcy.event_id = $4 and lcy.source_year = "admin_teams"."year" and not exists ( select 1 from legacy_camp_year_details lcy_other where lcy_other.org_id = lcy.org_id and lcy_other.source_year = lcy.source_year and lcy_other.event_id <> lcy.event_id )',
    );
    expect(params).toEqual(["org-1", "event-a", "org-1", "event-a"]);
    expect(collectText(tree)).toContain("for Event A.");
  });

  it("reads only the listed teams' memberships, filtered in SQL with the org", async () => {
    const tree = await TeamsSettingsPage();

    const { sql, params } = toQuery(whereFor(adminTeamMembers));
    expect(sql).toBe('("admin_team_members"."org_id" = $1 and "admin_team_members"."team_id" in ($2))');
    expect(params).toEqual(["org-1", "team-a"]);
    const [card] = findAll(tree, (el) => el.type === TeamCard);
    expect((card?.props?.team as { members: unknown[] } | undefined)?.members).toEqual([
      { id: "m-1", userId: "u-1", name: "Ada", email: "ada@example.com", role: "lead" },
    ]);
  });

  it("passes the rendered scope token to the form and cards, keyed by it", async () => {
    const tree = await TeamsSettingsPage();

    const [form] = findAll(tree, (el) => el.type === TeamForm);
    expect(form?.props).toEqual({ scopeToken: "event-a" });
    expect(form?.key).toBe("event-a");
    const cards = findAll(tree, (el) => el.type === TeamCard);
    expect(cards.map((card) => card.props?.scopeToken)).toEqual(["event-a"]);
    expect(findAll(tree, (el) => el.key === "event-a" && el.type === "div")).toHaveLength(1);
  });

  it("binds the annual scope's year and the unclaimed branch, never the 2031 clock", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });
    db.teamRows = [];

    const tree = await TeamsSettingsPage();

    const { sql, params } = toQuery(whereFor(adminTeams));
    expect(sql).toBe(
      '("admin_teams"."org_id" = $1 and ("admin_teams"."event_id" is null and "admin_teams"."year" = $2))',
    );
    expect(params).toEqual(["org-1", 2026]);
    expect(params).not.toContain(2031);
    // No teams, so no membership read at all.
    expect(whereFor(adminTeamMembers)).toBeUndefined();
    expect(findAll(tree, (el) => el.type === TeamForm)[0]?.props).toEqual({ scopeToken: "annual:2026" });
    expect(collectText(tree)).toContain("No teams for 2026.");
  });

  it.each([
    { kind: "event_required", year: 2026, candidates: [{ id: "event-a" }, { id: "event-b" }] },
    { kind: "year_required", reason: "no_active_year" },
    { kind: "event_not_found" },
  ])("shows the scope notice and reads no teams for $kind", async (scope) => {
    h.mockGetScope.mockResolvedValue(scope);

    const tree = await TeamsSettingsPage();

    const [notice] = findAll(tree, (el) => el.type === AdminScopeUnavailable);
    expect(notice?.props).toMatchObject({ scope, action: "/admin/settings/teams", feature: "admin teams" });
    expect(db.selectWheres).toEqual([]);
    expect(h.mockFindProfiles).not.toHaveBeenCalled();
    expect(findAll(tree, (el) => el.type === TeamForm)).toEqual([]);
  });

  it("ignores a ?year= search param: the scope alone picks the year", async () => {
    let searchParamsRead = false;
    const props = {
      get searchParams() {
        searchParamsRead = true;
        return Promise.resolve({ year: "2031" });
      },
    };
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });

    await (TeamsSettingsPage as unknown as (props: unknown) => Promise<unknown>)(props);

    expect(searchParamsRead).toBe(false);
    expect(toQuery(whereFor(adminTeams)).params).toEqual(["org-1", 2026]);
  });

  it("gates with requireAdminContext before resolving the scope as manage", async () => {
    await TeamsSettingsPage();

    expect(h.mockRequireAdminContext.mock.invocationCallOrder[0]).toBeLessThan(
      h.mockGetScope.mock.invocationCallOrder[0],
    );
    expect(h.mockGetScope).toHaveBeenCalledWith(ADMIN, "manage");
  });

  it("sends a delegated admin back to the member portal before any scope or team read", async () => {
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-2", role: "member" });

    await expect(TeamsSettingsPage()).rejects.toThrow("REDIRECT:/member/dashboard");
    expect(h.mockGetScope).not.toHaveBeenCalled();
    expect(db.selectWheres).toEqual([]);
  });
});
