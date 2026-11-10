// @vitest-environment jsdom
import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * Member documents page on the request scope (ADR-132, playa-0i3qp.11.2.23). High-risk paths:
 * - the loader and the waiver variables get the rendered scope and its year, never the clock;
 * - the feature guard checks the rendered event, or the org on the annual path;
 * - an unrenderable scope reads nothing and shows the member fallback;
 * - the page root is keyed by the scope token.
 */

const h = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockFeatureGuard: vi.fn(),
  mockLoad: vi.fn(),
  mockWaiverVars: vi.fn(),
  listProps: [] as {
    signerName: string;
    requiredDocuments: unknown[];
    actions: { sign: (...args: unknown[]) => unknown };
  }[],
  memberOptions: { allowEvent: () => true },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireOrgContext: h.mockRequireOrgContext,
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: (scope: { kind: string; event?: { id: string }; year?: number }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: h.memberOptions }));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.mockFeatureGuard }));
vi.mock("@/components/member-scope-unavailable", () => ({
  MemberScopeUnavailable: ({ scope, action }: { scope: { kind: string }; action: string }) => (
    <p>
      unavailable:{scope.kind}:{action}
    </p>
  ),
}));
vi.mock("@/components/documents/document-list", () => ({
  DocumentList: (props: {
    signerName: string;
    requiredDocuments: unknown[];
    actions: { sign: (...args: unknown[]) => unknown };
  }) => {
    h.listProps.push(props);
    return null;
  },
}));
vi.mock("@playa-os/portal-data/waivers/vars", () => ({ getWaiverVars: h.mockWaiverVars }));
vi.mock("@playaos/ui-kit", () => ({
  Card: ({ title, children }: { title?: string; children?: ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
}));
vi.mock("./actions", () => ({ getDocumentDownloadUrl: vi.fn(), signDocument: vi.fn() }));
vi.mock("./load-member-documents", () => ({ getMemberDocumentsData: h.mockLoad }));

const { default: MemberDocumentsPage } = await import("./page");
const { signDocument } = await import("./actions");

const ACTOR = { orgId: "org-1", profileId: "member-1", role: "member" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2026);

function expectNoReads() {
  expect(h.mockLoad).not.toHaveBeenCalled();
  expect(h.mockWaiverVars).not.toHaveBeenCalled();
}

beforeEach(() => {
  for (const mock of [
    h.mockRequireOrgContext,
    h.mockRequireAdminContext,
    h.mockGetScope,
    h.mockFeatureGuard,
    h.mockLoad,
    h.mockWaiverVars,
  ]) {
    mock.mockReset();
  }
  h.listProps.length = 0;
  h.mockRequireOrgContext.mockResolvedValue(ACTOR);
  h.mockGetScope.mockResolvedValue(EVENT_A);
  h.mockFeatureGuard.mockResolvedValue(undefined);
  h.mockLoad.mockResolvedValue({
    requiredDocuments: [],
    resourceDocuments: [],
    pastYearGroups: [],
    signerName: "Member",
    year: 2026,
  });
  h.mockWaiverVars.mockResolvedValue({ campName: "Camp", year: 2026 });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("member documents page scope", () => {
  it("loads event A's documents and A's waiver year, guarded by A's features", async () => {
    // Act
    render(await MemberDocumentsPage());

    // Assert
    expect(h.mockGetScope).toHaveBeenCalledWith(ACTOR, "read_member_event", h.memberOptions);
    expect(h.mockFeatureGuard).toHaveBeenCalledWith("DocumentManagement", "org-1", "event-a");
    expect(h.mockLoad).toHaveBeenCalledWith("org-1", "member-1", EVENT_A);
    expect(h.mockWaiverVars).toHaveBeenCalledWith("org-1", { kind: "event", eventId: "event-a", year: 2026 });
    expect(h.listProps[0]?.signerName).toBe("Member");
  });

  it("binds the annual scope's year, not the clock, and guards on the org's own features", async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    const annual = { kind: "annual" as const, year: 2026 };
    h.mockGetScope.mockResolvedValue(annual);

    // Act
    render(await MemberDocumentsPage());

    // Assert
    expect(h.mockFeatureGuard).toHaveBeenCalledWith("DocumentManagement", "org-1", null);
    expect(h.mockLoad).toHaveBeenCalledWith("org-1", "member-1", annual);
    expect(h.mockWaiverVars).toHaveBeenCalledWith("org-1", { kind: "annual", year: 2026 });
  });

  it.each([
    ["event A", EVENT_A, "event-a"],
    ["the annual year", { kind: "annual" as const, year: 2026 }, "annual:2026"],
  ])("binds the rendered scope token for %s into the sign action (playa-0i3qp.11.49)", async (_label, scope, token) => {
    // Arrange
    h.mockGetScope.mockResolvedValue(scope);
    const signature = { dataUrl: "data:image/png;base64,AA==", type: "drawn", signerName: "Member" };

    // Act
    render(await MemberDocumentsPage());
    await h.listProps.at(-1)?.actions.sign("doc-1", signature);

    // Assert
    expect(vi.mocked(signDocument)).toHaveBeenLastCalledWith(token, "doc-1", signature);
  });

  it("keys the page root by the scope token, so switching events remounts the signing forms", async () => {
    // Arrange
    const keyFor = async (scope: unknown) => {
      h.mockGetScope.mockResolvedValue(scope);
      return ((await MemberDocumentsPage()) as { key: string | null }).key;
    };

    // Act
    const keyA = await keyFor(EVENT_A);
    const keyB = await keyFor(eventScopeFixture({ id: "event-b", name: "Other Event" }, 2026));
    const keyAgain = await keyFor(EVENT_A);

    // Assert
    expect(keyA).toBeTruthy();
    expect(keyB).not.toBe(keyA);
    expect(keyAgain).toBe(keyA);
  });

  it.each([
    [{ kind: "event_required", year: 2026, candidates: [] }, "event_required"],
    [{ kind: "event_not_found" }, "event_not_found"],
    [{ kind: "year_required", reason: "no_active_year" }, "year_required"],
  ])("hands an unrenderable %o scope to the member fallback and reads nothing", async (scope, kind) => {
    // Arrange
    h.mockGetScope.mockResolvedValue(scope);

    // Act
    render(await MemberDocumentsPage());

    // Assert
    expect(screen.getByText(`unavailable:${kind}:/member/documents`)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Documents");
    expect(h.mockFeatureGuard).toHaveBeenCalledWith("DocumentManagement", "org-1", null);
    expectNoReads();
  });
});
