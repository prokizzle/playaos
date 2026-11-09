// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  viewer: vi.fn(),
  members: vi.fn(),
  scope: vi.fn(),
  attendance: vi.fn(),
  paid: vi.fn(),
  teams: vi.fn(),
  unavailable: vi.fn(),
  years: vi.fn(),
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: mocks.context }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { profiles: { findFirst: mocks.viewer, findMany: mocks.members } },
  },
}));
vi.mock("@playa-os/portal-data/members/directory", () => ({
  getDirectoryAttendance: mocks.attendance,
  getDirectoryYearsAttended: mocks.years,
  hasPaidBaseDuesInScope: mocks.paid,
}));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: mocks.scope }));
vi.mock("@/lib/scope-team-names", () => ({ getScopeTeamNamesByProfile: mocks.teams }));
vi.mock("@/components/member-scope-unavailable", () => ({
  MemberScopeUnavailable: (props: { scope: { kind: string } }) => {
    mocks.unavailable(props);
    return null;
  },
}));

import DirectoryPage from "./page";

function memberPredicate() {
  return new PgDialect().sqlToQuery(mocks.members.mock.calls[0][0].where as SQL);
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.context.mockResolvedValue({ profileId: "viewer-1", orgId: "org-1", role: "member" });
  mocks.viewer.mockResolvedValue({ role: "admin" });
  mocks.members.mockResolvedValue([]);
  mocks.scope.mockResolvedValue({ kind: "annual", year: 2031 });
  mocks.attendance.mockResolvedValue(new Map());
  mocks.paid.mockResolvedValue(true);
  mocks.teams.mockResolvedValue(new Map());
  mocks.years.mockResolvedValue(new Map());
});

describe("directory page name search", () => {
  it("uses the shared name predicate with tenant/role/test-account restrictions and no private email search", async () => {
    await DirectoryPage({ searchParams: Promise.resolve({ q: "  José%_  " }) });
    const query = memberPredicate();
    expect(query.sql).toContain("word_similarity");
    expect(query.sql).toContain("immutable_unaccent");
    expect(query.sql).toContain('"profiles"."org_id"');
    expect(query.sql).toContain('"profiles"."role"');
    expect(query.sql).toContain('"profiles"."is_test_account"');
    expect(query.sql).not.toContain('"profiles"."email"');
    expect(query.sql).not.toContain("José");
    expect(query.params).toContain("org-1");
    expect(query.params).toContain("José%_");
    expect(query.params.filter((value) => value === "José%_")).toHaveLength(2);
  });

  it("ignores a repeated q parameter instead of throwing", async () => {
    await DirectoryPage({ searchParams: Promise.resolve({ q: ["Jose", "Ana"] }) });
    expect(memberPredicate().sql).not.toContain("word_similarity");
  });

  it("omits blank search and keeps the attendance restriction", async () => {
    await DirectoryPage({ searchParams: Promise.resolve({ q: "   ", filter: "attending" }) });
    const query = memberPredicate();
    expect(query.sql).not.toContain("word_similarity");
    expect(query.params).toContain("00000000-0000-0000-0000-000000000000");
    expect(query.params).toContain("org-1");
  });

  it("gates a member on dues paid in the rendered scope before searching", async () => {
    mocks.viewer.mockResolvedValue({ role: "member" });
    await DirectoryPage({ searchParams: Promise.resolve({ q: "Jose" }) });
    expect(mocks.paid).toHaveBeenCalledWith("org-1", "viewer-1", { kind: "annual", year: 2031 });
  });

  it("shows the paywall, and lists nobody, when the member has not paid in that scope", async () => {
    mocks.viewer.mockResolvedValue({ role: "member" });
    mocks.paid.mockResolvedValue(false);
    await DirectoryPage({ searchParams: Promise.resolve({}) });
    expect(mocks.members).not.toHaveBeenCalled();
  });
});

describe("directory page event scope (ADR-132, playa-0i3qp.11.2.21)", () => {
  const eventScope = { kind: "event", event: { id: "event-a", name: "Burn A" }, year: 2031 };

  it("resolves the member's published-event scope, never the server clock", async () => {
    await DirectoryPage({ searchParams: Promise.resolve({}) });
    expect(mocks.scope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "viewer-1", role: "member" },
      "read_member_event",
      expect.objectContaining({ allowEvent: expect.any(Function) }),
    );
  });

  it("filters attending to the event's participants and reads its teams", async () => {
    mocks.scope.mockResolvedValue(eventScope);
    mocks.attendance.mockResolvedValue(new Map([["m-1", { arrivalDate: null, departureDate: null }]]));
    await DirectoryPage({ searchParams: Promise.resolve({ filter: "attending" }) });
    expect(mocks.attendance).toHaveBeenCalledWith("org-1", eventScope);
    expect(memberPredicate().params).toContain("m-1");
    expect(mocks.teams).toHaveBeenCalledWith("org-1", eventScope, []);
  });

  it("keeps every annual history badge on an event the member is not attending (#2359 review)", async () => {
    mocks.scope.mockResolvedValue(eventScope);
    mocks.members.mockResolvedValue([{ id: "m-1", name: "Ana", email: "ana@example.com", role: "member" }]);
    mocks.years.mockResolvedValue(new Map([["m-1", [2031]]]));
    render(await DirectoryPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText("2031")).toBeTruthy();
    expect(screen.queryByText("New member")).toBeNull();
    cleanup();
  });

  it("drops the current-year history badge only on the annual path", async () => {
    mocks.members.mockResolvedValue([{ id: "m-1", name: "Ana", email: "ana@example.com", role: "member" }]);
    mocks.years.mockResolvedValue(new Map([["m-1", [2030, 2031]]]));
    mocks.attendance.mockResolvedValue(new Map([["m-1", { arrivalDate: null, departureDate: null }]]));
    render(await DirectoryPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getAllByText("2031")).toHaveLength(1);
    expect(screen.getByText("2030")).toBeTruthy();
    cleanup();
  });

  it.each([
    ["an event choice", { kind: "event_required", year: 2031, candidates: [] }],
    ["a configured year", { kind: "year_required", reason: "no_active_year" }],
  ])("asks for %s instead of listing anyone", async (_label, scope) => {
    mocks.scope.mockResolvedValue(scope);
    render(await DirectoryPage({ searchParams: Promise.resolve({}) }));
    cleanup();
    expect(mocks.unavailable).toHaveBeenCalledWith(expect.objectContaining({ scope, action: "/member/directory" }));
    expect(mocks.members).not.toHaveBeenCalled();
    expect(mocks.paid).not.toHaveBeenCalled();
  });
});
