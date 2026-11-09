// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ scope: vi.fn(), table: vi.fn(), unavailable: vi.fn() }));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.scope,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: (props: { scope: { kind: string } }) => {
    h.unavailable(props);
    return <p>scope unavailable: {props.scope.kind}</p>;
  },
}));
vi.mock("./members-table", () => ({
  MembersTable: (props: unknown) => {
    h.table(props);
    return <p>members table</p>;
  },
}));
vi.mock("./add-member-modal", () => ({ AddMemberModal: () => null }));
vi.mock("./import-modal", () => ({ ImportMembersModal: () => null }));
vi.mock("@playaos/ui-kit", () => ({
  PageHeader: ({ title, actions }: { title: string; actions?: React.ReactNode }) => (
    <header>
      <h1>{title}</h1>
      {actions}
    </header>
  ),
}));

import AdminMembersPage from "./page";

describe("admin members page scope (#2352 review)", () => {
  beforeEach(() => {
    h.scope.mockReset();
    h.table.mockReset();
    h.unavailable.mockReset();
  });
  afterEach(cleanup);

  it.each([
    ["an event choice", { kind: "event_required", year: 2031, candidates: [] }],
    ["a configured year", { kind: "year_required", reason: "no_active_year" }],
  ])("asks for %s instead of mounting a table that can only show No results", async (_label, scope) => {
    h.scope.mockResolvedValue(scope);

    render(await AdminMembersPage());

    expect(h.table).not.toHaveBeenCalled();
    expect(h.unavailable).toHaveBeenCalledWith(expect.objectContaining({ scope, action: "/admin/members" }));
    expect(screen.getByText(`scope unavailable: ${scope.kind}`)).toBeTruthy();
  });

  it("mounts the table with the rendered token on a renderable scope", async () => {
    h.scope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2031 });

    render(await AdminMembersPage());

    expect(h.unavailable).not.toHaveBeenCalled();
    expect(h.table).toHaveBeenCalledWith(expect.objectContaining({ scopeToken: "event-a" }));
  });
});
