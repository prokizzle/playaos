import type { ReactNode } from "react";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockHasAdminRole, mockGetScope, mockNotFound, mockRedirect, mockSelectRows, actions } =
  vi.hoisted(() => ({
    mockRequireAdminContext: vi.fn(),
    mockHasAdminRole: vi.fn(),
    mockGetScope: vi.fn(),
    mockNotFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
    mockRedirect: vi.fn(() => {
      throw new Error("NEXT_REDIRECT");
    }),
    // One FIFO entry per select: fee tiers, commitments, add-ons (Promise.all order).
    mockSelectRows: [] as unknown[][],
    actions: {
      createFeeTier: vi.fn(),
      createRvFeeTier: vi.fn(),
      deleteFeeTier: vi.fn(),
      setFeeTierActive: vi.fn(),
      updateFeeTier: vi.fn(),
      updateTierEligibilityRules: vi.fn(),
    },
  }));

vi.mock("next/navigation", () => ({ notFound: mockNotFound, redirect: mockRedirect }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));

vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: mockGetScope,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        where: () => ({ orderBy: () => Promise.resolve(mockSelectRows.shift() ?? []) }),
      }),
    }),
  },
}));

// Real predicates, spied so tests can assert which scope each list used.
vi.mock("./fee-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./fee-scope")>();
  return { ...actual, feeTierScope: vi.fn(actual.feeTierScope) };
});
vi.mock("@playa-os/portal-data/dues/definition-scope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playa-os/portal-data/dues/definition-scope")>();
  return { ...actual, definitionScope: vi.fn(actual.definitionScope) };
});

vi.mock("./actions", () => actions);

vi.mock("@/components/event-required-notice", () => ({
  EventRequiredNotice: (props: { year: number; candidates: unknown[]; action: string }) => ({
    props: { children: `EventRequiredNotice ${props.year} ${props.candidates.length} ${props.action}` },
  }),
}));

// Keep the rule builder's props visible so tests can read its definitions and saveAction.
vi.mock("./rule-builder", () => ({
  RuleBuilder: (props: Record<string, unknown>) => ({ props: { ...props, ruleBuilder: true, children: null } }),
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));

import { addOns, commitments } from "@playa-os/db/schema";
import { definitionScope } from "@playa-os/portal-data/dues/definition-scope";

import { feeTierScope } from "./fee-scope";

const { default: AdminFeesPage } = await import("./page");

const ACTOR = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const EVENT_A = { kind: "event", event: { id: "event-a", name: "Event A" }, year: 2026 };

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") return collectText((node as { props?: { children?: unknown } }).props?.children);
  return "";
}

/** Render a tree, expanding function components (server components are plain functions here). */
async function render(node: unknown): Promise<unknown> {
  if (node == null || typeof node !== "object") return node;
  if (Array.isArray(node)) return Promise.all(node.map(render));
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (typeof el.type === "function") return render(await (el.type as (p: unknown) => unknown)(el.props ?? {}));
  if (!el.props) return node;
  return { ...el, props: { ...el.props, children: await render(el.props.children) } };
}

function findAll(node: unknown, match: (props: Record<string, unknown>) => boolean): Record<string, unknown>[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, match));
  const props = (node as { props?: Record<string, unknown> }).props;
  if (!props) return [];
  return [...(match(props) ? [props] : []), ...findAll(props.children, match)];
}

function tier(id: string, amount: string) {
  return {
    id,
    name: id,
    displayName: id,
    amount,
    isActive: true,
    guideline: null,
    description: null,
    eligibilityRules: [],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockSelectRows.length = 0;
  mockHasAdminRole.mockResolvedValue(true);
  mockRequireAdminContext.mockResolvedValue({ ...ACTOR, userId: "u-1", email: "a@test.com" });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("AdminFeesPage scope", () => {
  it("lists event A's tiers and A-owned plus reusable definitions, binding A's token", async () => {
    mockGetScope.mockResolvedValue(EVENT_A);
    mockSelectRows.push(
      [tier("tier-1", "100"), tier("tier-2", "200")],
      [{ id: "c-1", eventId: "event-a", name: "shifts", displayName: "Shifts", dataType: "integer", isActive: true }],
      [
        {
          id: "ao-reusable",
          eventId: null,
          name: "bike",
          displayName: "Bike",
          isActive: true,
          countsForTierEligibility: true,
        },
        {
          id: "ao-a",
          eventId: "event-a",
          name: "bike",
          displayName: "Bike A",
          isActive: true,
          countsForTierEligibility: true,
        },
      ],
    );

    const tree = await render(await AdminFeesPage());

    expect(mockGetScope).toHaveBeenCalledWith(ACTOR, "manage");
    expect(feeTierScope).toHaveBeenCalledWith(EVENT_A);
    expect(definitionScope).toHaveBeenCalledWith(commitments, { eventId: "event-a", year: 2026 });
    expect(definitionScope).toHaveBeenCalledWith(addOns, { eventId: "event-a", year: 2026 });
    expect(collectText(tree)).toContain("Event A");

    const builders = findAll(tree, (p) => p.ruleBuilder === true);
    expect(builders).toHaveLength(2);
    // The event-owned add-on shadows the reusable one with the same name.
    expect(((builders[0]?.addOns ?? []) as Array<{ id: string }>).map((a) => a.id)).toEqual(["ao-a"]);

    const save = builders[0]?.saveAction as (json: string) => Promise<unknown>;
    await save("[]");
    expect(actions.updateTierEligibilityRules).toHaveBeenCalledWith("event-a", "tier-1", "[]");
  });

  it("annual path lists that year's tiers and definitions, from the scope not the clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
    const annual = { kind: "annual", year: 2026 };
    mockGetScope.mockResolvedValue(annual);
    mockSelectRows.push([], [], []);

    const tree = await render(await AdminFeesPage());

    expect(feeTierScope).toHaveBeenCalledWith(annual);
    expect(definitionScope).toHaveBeenCalledWith(commitments, { eventId: null, year: 2026 });
    expect(definitionScope).toHaveBeenCalledWith(addOns, { eventId: null, year: 2026 });
    expect(collectText(tree)).toContain("2026");
    expect(collectText(tree)).not.toContain("2027");
  });

  it("renders EventRequiredNotice when the year matches several events", async () => {
    mockGetScope.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [{ id: "a" }, { id: "b" }] });

    const tree = await render(await AdminFeesPage());

    expect(collectText(tree)).toContain("EventRequiredNotice 2026 2 /admin/settings/fees");
    expect(feeTierScope).not.toHaveBeenCalled();
  });

  it("404s an explicit event the actor cannot use", async () => {
    mockGetScope.mockResolvedValue({ kind: "event_not_found" });

    await expect(render(await AdminFeesPage())).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("asks for a camp year when none is configured", async () => {
    mockGetScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    const tree = await render(await AdminFeesPage());

    expect(collectText(tree)).toContain("No active camp year");
    expect(feeTierScope).not.toHaveBeenCalled();
  });

  it("redirects non-finance admins before resolving scope", async () => {
    mockHasAdminRole.mockResolvedValue(false);

    await expect(AdminFeesPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockGetScope).not.toHaveBeenCalled();
  });
});

/** Every <form> element in a rendered tree, with its React key. */
function findForms(node: unknown): Array<{ key: unknown }> {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(findForms);
  const el = node as { type?: unknown; key?: unknown; props?: Record<string, unknown> };
  if (!el.props) return [];
  return [...(el.type === "form" ? [{ key: el.key }] : []), ...findForms(el.props.children)];
}

describe("AdminFeesPage finance delegates", () => {
  it("scopes a finance delegate (role member) as admin of their own org and renders", async () => {
    mockRequireAdminContext.mockResolvedValue({ ...ACTOR, profileId: "delegate-1", role: "member" });
    mockHasAdminRole.mockResolvedValue(true);
    mockGetScope.mockResolvedValue(EVENT_A);
    mockSelectRows.push([], [], []);

    const tree = await render(await AdminFeesPage());

    expect(mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "delegate-1", role: "admin" }, "manage");
    expect(collectText(tree)).toContain("Event A");
  });

  it("redirects a plain member without finance before resolving scope", async () => {
    mockRequireAdminContext.mockResolvedValue({ ...ACTOR, profileId: "member-1", role: "member" });
    mockHasAdminRole.mockResolvedValue(false);

    await expect(AdminFeesPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/admin");
    expect(mockGetScope).not.toHaveBeenCalled();
  });
});

describe("AdminFeesPage create forms", () => {
  it("keys the Add tier and Add RV tier forms by the scope token", async () => {
    mockGetScope.mockResolvedValue(EVENT_A);
    mockSelectRows.push([], [], []);

    const tree = await render(await AdminFeesPage());

    // No existing tiers, so the only forms are the two create forms.
    const keyed = findForms(tree).filter((f) => f.key === "event-a");
    expect(keyed).toHaveLength(2);
  });

  it("remounts the create forms under another scope (annual 2026)", async () => {
    mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });
    mockSelectRows.push([], [], []);

    const tree = await render(await AdminFeesPage());

    const forms = findForms(tree);
    expect(forms.filter((f) => f.key === "annual:2026")).toHaveLength(2);
    expect(forms.some((f) => f.key === "event-a")).toBe(false);
  });
});
