import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetWaiverVars,
  mockGetRequestEventScope,
  mockScopeUnavailable,
  mockWaiverChat,
  mockPublishWaiver,
  mockRequireFeature,
} = vi.hoisted(() => ({
  mockRequireFeature: vi.fn(),
  mockGetWaiverVars: vi.fn(),
  mockGetRequestEventScope: vi.fn(),
  mockScopeUnavailable: vi.fn(() => null),
  mockWaiverChat: vi.fn(() => null),
  mockPublishWaiver: vi.fn(),
}));

// The capability guard has its own tests (lib/event-features.test.ts); here only its input matters.
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: mockRequireFeature }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
vi.mock("@playa-os/portal-data/waivers/vars", () => ({ getWaiverVars: mockGetWaiverVars }));
vi.mock("@/lib/delegated-event-scope", () => ({ delegatedScopeActor: (context: unknown) => context }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: mockGetRequestEventScope }));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: mockScopeUnavailable }));
vi.mock("@/lib/waivers/templates", () => ({ WAIVER_TEMPLATES: [] }));
vi.mock("./actions", () => ({ publishWaiver: mockPublishWaiver }));
vi.mock("./waiver-chat", () => ({ WaiverChat: mockWaiverChat }));

const { default: WaiverBuilderPage } = await import("./page");

type Node = { type: unknown; props: { children?: unknown; [key: string]: unknown } };

/** The props of the first element of `type` in a rendered server-component tree. */
function propsOf(tree: unknown, type: unknown): Record<string, unknown> | undefined {
  if (!tree || typeof tree !== "object") return undefined;
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = propsOf(child, type);
      if (found) return found;
    }
    return undefined;
  }
  const node = tree as Node;
  if (node.type === type) return node.props;
  return propsOf(node.props?.children, type);
}

describe("WaiverBuilderPage preview vars (playa-0i3qp.11.4.8)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireFeature.mockReset().mockResolvedValue(undefined);
    mockGetWaiverVars.mockResolvedValue({ campName: "Camp", eventYear: 2030 });
  });

  it("previews in the selected event's scope and binds that event for publishing", async () => {
    mockGetRequestEventScope.mockResolvedValue({ kind: "event", event: { id: "event-1" }, year: 2030 });

    const tree = await WaiverBuilderPage();

    expect(mockGetRequestEventScope).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1" }), "manage");
    expect(mockGetWaiverVars).toHaveBeenCalledWith("org-1", { kind: "event", eventId: "event-1", year: 2030 });
    const chat = propsOf(tree, mockWaiverChat) as { actions: { publishWaiver: (input: unknown) => unknown } };
    chat.actions.publishWaiver({ content: {} });
    expect(mockPublishWaiver).toHaveBeenCalledWith("event-1", { content: {} });
  });

  it("404s an automatically resolved event with document management off, before previewing", async () => {
    // No selection: the year's only event is resolved, and that event has the feature disabled.
    mockGetRequestEventScope.mockResolvedValue({ kind: "event", event: { id: "event-1" }, year: 2030 });
    mockRequireFeature.mockRejectedValueOnce(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));

    await expect(WaiverBuilderPage()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");

    expect(mockRequireFeature).toHaveBeenCalledWith("DocumentManagement", "org-1", "event-1");
    expect(mockGetWaiverVars).not.toHaveBeenCalled();
  });

  it("guards the organization's features on the annual path", async () => {
    mockGetRequestEventScope.mockResolvedValue({ kind: "annual", year: 2031 });

    await WaiverBuilderPage();

    expect(mockRequireFeature).toHaveBeenCalledWith("DocumentManagement", "org-1", null);
  });

  it("previews in the annual year, never the clock, and binds no event", async () => {
    vi.useFakeTimers({ now: new Date("2040-01-01T00:00:00Z") });
    try {
      mockGetRequestEventScope.mockResolvedValue({ kind: "annual", year: 2031 });

      const tree = await WaiverBuilderPage();

      expect(mockGetWaiverVars).toHaveBeenCalledWith("org-1", { kind: "annual", year: 2031 });
      const chat = propsOf(tree, mockWaiverChat) as { actions: { publishWaiver: (input: unknown) => unknown } };
      chat.actions.publishWaiver({ content: {} });
      expect(mockPublishWaiver).toHaveBeenCalledWith(null, { content: {} });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    { kind: "event_required", year: 2030, candidates: [{ id: "a" }, { id: "b" }] },
    { kind: "year_required", reason: "no_active_year" },
    { kind: "event_not_found" },
  ])("hands a $kind scope to AdminScopeUnavailable and previews nothing", async (scope) => {
    mockGetRequestEventScope.mockResolvedValue(scope);

    const tree = await WaiverBuilderPage();

    expect(propsOf(tree, mockScopeUnavailable)).toMatchObject({
      scope,
      action: "/admin/documents/waiver-builder",
    });
    expect(mockGetWaiverVars).not.toHaveBeenCalled();
    expect(propsOf(tree, mockWaiverChat)).toBeUndefined();
  });
});
