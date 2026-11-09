import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  select: vi.fn(),
  where: vi.fn(),
  requireOrgContext: vi.fn(),
  hasAdminRole: vi.fn(),
  pageScope: vi.fn(),
  rendered: vi.fn(),
  transfer: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.select } }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: h.requireOrgContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: h.hasAdminRole }));
vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: h.rendered,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("../../shelters/actions", () => ({ transferShelterOwnership: h.transfer }));
vi.mock("./make-owner-button", () => ({ MakeOwnerButton: () => null }));

import { AdminMemberShelterPanel } from "./admin-member-shelter-panel";
import { MakeOwnerButton } from "./make-owner-button";

const EVENT_A = "0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const eventScope = (status = "published") => ({ kind: "event", year: 2026, event: { id: EVENT_A, status } });
const nonOwner = { shelterId: "shelter-1", shelterName: "Camp Tent", shelterType: "tent", isOwner: false };

function queueSelect(rows: unknown[]) {
  h.select.mockReturnValue({
    from: () => ({
      innerJoin: () => ({
        where: (condition: unknown) => {
          h.where(condition);
          return { orderBy: () => ({ limit: () => Promise.resolve(rows) }) };
        },
      }),
    }),
  });
}

/** The MakeOwnerButton element in the panel's own (unexpanded) tree, if any. */
function findMakeOwner(node: unknown): { props: Record<string, unknown> } | undefined {
  if (!node || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findMakeOwner(child);
      if (found) return found;
    }
    return undefined;
  }
  const el = node as { type?: unknown; props?: { children?: unknown } };
  if (el.type === MakeOwnerButton) return el as { props: Record<string, unknown> };
  return findMakeOwner(el.props?.children);
}

/** `pageScope` stands in for the page's resolved scope; the panel re-authorizes its token. */
const render = async () => {
  const scope = await h.pageScope();
  h.rendered.mockResolvedValue(scope);
  return AdminMemberShelterPanel({ memberId: "member-1", orgId: "org-1", scope });
};

beforeEach(() => {
  vi.clearAllMocks();
  h.requireOrgContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  h.hasAdminRole.mockResolvedValue(true);
  h.pageScope.mockResolvedValue(eventScope());
  queueSelect([nonOwner]);
});

describe("AdminMemberShelterPanel (ADR-132, playa-0i3qp.11.2.12)", () => {
  it("renders nothing when the request needs an event choice", async () => {
    h.pageScope.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [] });

    expect(await render()).toBeNull();
    expect(h.select).not.toHaveBeenCalled();
  });

  it("reads the member's assignment in the selected event only", async () => {
    await render();

    const where = new PgDialect().sqlToQuery(h.where.mock.calls[0][0]);
    expect(where.sql).toContain('"shelter_assignments"."event_id" = $');
    expect(where.sql).toContain('"shelters"."event_id" = $');
    expect(where.sql).not.toContain('"shelters"."year"');
    expect(where.params.filter((p) => p === EVENT_A)).toHaveLength(2);
  });

  it("reads the annual scope's year, never the clock", async () => {
    h.pageScope.mockResolvedValue({ kind: "annual", year: 2025 });

    await render();

    const where = new PgDialect().sqlToQuery(h.where.mock.calls[0][0]);
    expect(where.sql).toContain('"shelters"."event_id" is null');
    expect(where.params).toContain(2025);
  });

  it("renders nothing when the member has no confirmed assignment in scope", async () => {
    queueSelect([]);

    expect(await render()).toBeNull();
  });

  it("offers Make Owner to an operations caller, bound to the rendered scope's token", async () => {
    const button = findMakeOwner(await render());

    if (!button) throw new Error("Make Owner not rendered");
    expect(button.props).toMatchObject({ shelterId: "shelter-1", memberId: "member-1", isOwner: false });
    await (button.props.action as (...args: unknown[]) => unknown)("shelter-1", "member-1");
    expect(h.transfer).toHaveBeenCalledWith(EVENT_A, "shelter-1", "member-1");
  });

  it("shows a finance delegate the panel without Make Owner, read as that caller", async () => {
    h.hasAdminRole.mockResolvedValue(false);
    h.requireOrgContext.mockResolvedValue({ orgId: "org-1", profileId: "finance-1", role: "member" });

    const tree = await render();

    // The panel is a read: a delegate without operations still sees the member's shelter.
    expect(tree).not.toBeNull();
    expect(JSON.stringify(tree)).toContain("Camp Tent");
    expect(findMakeOwner(tree)).toBeUndefined();
    expect(h.hasAdminRole).toHaveBeenCalledWith("operations");
    // Not elevated, and resolved for reading: "manage" would refuse a plain delegate.
    expect(h.rendered).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "finance-1", role: "member" },
      EVENT_A,
      "read_description",
      { access: "read" },
    );
  });

  it("hides Make Owner on an archived event", async () => {
    h.pageScope.mockResolvedValue(eventScope("archived"));

    expect(findMakeOwner(await render())).toBeUndefined();
  });

  it("keeps the control mounted for the owner, so a transfer's fee warning survives the re-render", async () => {
    queueSelect([{ ...nonOwner, isOwner: true }]);

    const tree = await render();

    expect(JSON.stringify(tree)).toContain("Owner");
    // Same element, same key as before the transfer: React keeps its warning state.
    expect(findMakeOwner(tree)?.props).toMatchObject({ shelterId: "shelter-1", isOwner: true });
  });
});
