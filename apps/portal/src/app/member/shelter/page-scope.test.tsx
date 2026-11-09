import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetRequestEventScope, mockScopeUnavailable, mockFetchGateCheckInput, mockRequireFeature } = vi.hoisted(
  () => ({
    mockRequireFeature: vi.fn(),
    mockGetRequestEventScope: vi.fn(),
    mockScopeUnavailable: vi.fn(() => null),
    mockFetchGateCheckInput: vi.fn(),
  }),
);

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/db/schema", () => ({ profiles: {}, shelterAssignments: {}, shelters: {} }));
vi.mock("drizzle-orm/pg-core", () => ({ alias: () => ({}) }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "member-1", role: "member" }),
}));
vi.mock("@playa-os/portal-data/gates", () => ({ checkShelterGate: vi.fn() }));
vi.mock("@playa-os/portal-data/gates/server", () => ({ fetchGateCheckInput: mockFetchGateCheckInput }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playaos/ui-kit", () => ({ Card: () => null }));
vi.mock("@/components/member-scope-unavailable", () => ({ MemberScopeUnavailable: mockScopeUnavailable }));
vi.mock("@/components/shelters/create-shelter-form", () => ({ CreateShelterForm: () => null }));
vi.mock("@/components/shelters/pending-invite-card", () => ({ PendingInviteCard: () => null }));
vi.mock("@/components/shelters/shelter-card", () => ({ ShelterCard: () => null }));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: mockRequireFeature }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: mockGetRequestEventScope }));
vi.mock("./actions", () => ({}));

const { default: MemberShelterPage } = await import("./page");

type Node = { type: unknown; props: { children?: unknown; [key: string]: unknown } };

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

describe("MemberShelterPage scope (playa-0i3qp.11.4.8)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireFeature.mockReset().mockResolvedValue(undefined);
  });

  it("404s an automatically resolved event with shelter management off, before reading shelters", async () => {
    // No selection: the year's only published event is resolved, and it has the feature disabled.
    mockGetRequestEventScope.mockResolvedValue({ kind: "event", event: { id: "event-1" }, year: 2030 });
    mockRequireFeature.mockRejectedValueOnce(new Error("NEXT_HTTP_ERROR_FALLBACK;404"));

    // dbAdmin is an empty mock: any shelter read after the guard would throw a different error.
    await expect(MemberShelterPage()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");

    expect(mockRequireFeature).toHaveBeenCalledWith("ShelterManagement", "org-1", "event-1");
    expect(mockFetchGateCheckInput).not.toHaveBeenCalled();
  });

  it.each([
    { kind: "annual", year: 2030 },
    { kind: "event_required", year: 2030, candidates: [] },
  ])("guards the organization's features on the $kind path", async (scope) => {
    mockGetRequestEventScope.mockResolvedValue(scope);

    await MemberShelterPage();

    expect(mockRequireFeature).toHaveBeenCalledWith("ShelterManagement", "org-1", null);
  });

  it("resolves a published event for the member", async () => {
    mockGetRequestEventScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    await MemberShelterPage();

    const [actor, operation, options] = mockGetRequestEventScope.mock.calls[0] as [
      unknown,
      string,
      { allowEvent: (event: { status: string }) => boolean },
    ];
    expect(actor).toMatchObject({ orgId: "org-1", profileId: "member-1" });
    expect(operation).toBe("read_member_event");
    expect(options.allowEvent({ status: "published" })).toBe(true);
    expect(options.allowEvent({ status: "archived" })).toBe(false);
  });

  it.each([
    { kind: "event_required", year: 2030, candidates: [{ id: "a" }, { id: "b" }] },
    { kind: "event_not_found" },
  ])("hands a $kind scope to MemberScopeUnavailable and reads no gate", async (scope) => {
    mockGetRequestEventScope.mockResolvedValue(scope);

    const tree = await MemberShelterPage();

    expect(propsOf(tree, mockScopeUnavailable)).toMatchObject({ scope, action: "/member/shelter" });
    expect(mockFetchGateCheckInput).not.toHaveBeenCalled();
  });

  it.each([
    { kind: "annual", year: 2030 },
    { kind: "year_required", reason: "no_active_year" },
  ])("asks for an event on the $kind path, since shelters are event-only", async (scope) => {
    mockGetRequestEventScope.mockResolvedValue(scope);

    const tree = (await MemberShelterPage()) as Node;

    expect(tree.props.children).toBe("Select an event to manage shelters.");
    expect(mockScopeUnavailable).not.toHaveBeenCalled();
    expect(mockFetchGateCheckInput).not.toHaveBeenCalled();
  });
});
