import type { ReactElement } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Admin accounts page on the request scope (playa-0i3qp.11.61). The tabs hold a profile selection
 * that promote-to-active writes into the rendered scope, so the tabs are keyed by that scope's token:
 * switching events remounts them and drops a selection made for the previous event.
 */

const h = vi.hoisted(() => ({
  mockGetScope: vi.fn(),
  mockPromote: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
vi.mock("@/lib/delegated-event-scope", () => ({ delegatedScopeActor: (actor: unknown) => actor }));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: (scope: { kind: string; event?: { id: string }; year?: number }) =>
    scope.kind === "event" ? `event:${scope.event?.id}` : `annual:${scope.year}`,
}));
vi.mock("./accounts-tabs", () => ({ AccountsTabs: () => null }));
vi.mock("./actions", () => ({
  getAccountCounts: vi.fn().mockResolvedValue({
    success: true,
    data: { duplicateCount: 0, attentionCount: 0, orphanCount: 0 },
  }),
}));
vi.mock("./detect-duplicates", () => ({ detectDuplicates: vi.fn().mockResolvedValue([]) }));
vi.mock("./get-needs-attention", () => ({ getNeedsAttention: vi.fn().mockResolvedValue([]) }));
vi.mock("./get-orphans", () => ({ getOrphans: vi.fn().mockResolvedValue([]) }));
vi.mock("./promote-to-active", () => ({ promoteToActive: h.mockPromote }));
vi.mock("./send-orphan-invite", () => ({ sendOrphanInvite: vi.fn() }));

const { default: AdminAccountsPage } = await import("./page");
const { AccountsTabs } = await import("./accounts-tabs");

interface TabsProps {
  actions: { promoteToActive: unknown };
}

/** The rendered `<AccountsTabs>` element, found in the page's returned tree. */
function findTabs(node: unknown): ReactElement<TabsProps> | undefined {
  if (!node || typeof node !== "object") return undefined;
  if (Array.isArray(node)) return node.map(findTabs).find(Boolean);
  const element = node as ReactElement<{ children?: unknown }>;
  if (element.type === AccountsTabs) return element as ReactElement<TabsProps>;
  return findTabs(element.props?.children);
}

async function renderedTabs(scope: unknown) {
  h.mockGetScope.mockResolvedValue(scope);
  const tabs = findTabs(await AdminAccountsPage());
  if (!tabs) throw new Error("AccountsTabs not rendered");
  return tabs;
}

describe("AdminAccountsPage scope key (playa-0i3qp.11.61)", () => {
  beforeEach(() => {
    h.mockGetScope.mockReset();
  });

  it("keys the tabs by the rendered event, so switching events remounts them", async () => {
    const eventA = await renderedTabs({ kind: "event", event: { id: "a" } });
    const eventB = await renderedTabs({ kind: "event", event: { id: "b" } });

    expect(eventA.key).toBe("event:a");
    expect(eventB.key).toBe("event:b");
  });

  it("keys the tabs by the annual year on the annual path", async () => {
    expect((await renderedTabs({ kind: "annual", year: 2030 })).key).toBe("annual:2030");
  });

  it("keys an unrenderable scope apart from any event and binds no promote action", async () => {
    const tabs = await renderedTabs({ kind: "event_required" });

    expect(tabs.key).toBe("no-scope");
    expect(tabs.props.actions.promoteToActive).toBeNull();
  });
});
