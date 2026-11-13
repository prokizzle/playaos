// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ mockHeaders: vi.fn(), mockRequireOrgContext: vi.fn(), mockGetScope: vi.fn() }));

vi.mock("next/headers", () => ({ headers: h.mockHeaders }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/link", () => ({ default: () => null }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: h.mockRequireOrgContext }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/db/queries", () => ({ formatAdminTeamLabel: vi.fn() }));
vi.mock("@playa-os/db/schema", () => ({ profiles: {} }));
vi.mock("@playa-os/portal-data/members/directory", () => ({
  getDirectoryAttendance: vi.fn(),
  getDirectoryYearsAttended: vi.fn(),
}));
vi.mock("@playaos/ui-kit", () => ({ Button: () => null }));
vi.mock("@/components/member/directory-profile-card", () => ({ DirectoryProfileCard: () => null }));
vi.mock("@/components/member-scope-unavailable", () => ({ MemberScopeUnavailable: () => null }));
vi.mock("@/lib/gravatar", () => ({ getGravatarUrl: vi.fn() }));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: {} }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: h.mockGetScope }));
vi.mock("@/lib/scope-team-names", () => ({ getScopeTeamNamesByProfile: vi.fn() }));

const { default: MemberDetailPage } = await import("./page");

const EVENT_ID = "7b0c3f1e-2d4a-4c8b-9e6f-1a2b3c4d5e6f";

describe("member directory detail: own profile (Copilot r4558852227)", () => {
  it("sends the member to their profile with the link's event, before reading any scope", async () => {
    h.mockRequireOrgContext.mockResolvedValue({ profileId: "me", orgId: "org-1", role: "member" });
    h.mockHeaders.mockResolvedValue(
      new Headers({ "x-playaos-event-id": EVENT_ID, "x-playaos-event-context-source": "url" }),
    );

    await expect(MemberDetailPage({ params: Promise.resolve({ id: "me" }) })).rejects.toThrow(
      `REDIRECT:/member/profile?eventId=${EVENT_ID}`,
    );
    expect(h.mockGetScope).not.toHaveBeenCalled();
  });
});
