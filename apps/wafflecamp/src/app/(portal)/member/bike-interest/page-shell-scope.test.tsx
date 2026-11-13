import { ApiClientError } from "@playaos/api-client";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  refresh: vi.fn(),
  selection: vi.fn(),
  details: vi.fn(),
  profile: vi.fn(),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: h.refresh }),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos" }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: h.selection }));
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: async () => ({
    domains: {
      members: { getSelfProfileDetails: h.details, getSelfProfile: h.profile },
      importantDates: { getActiveYear: async () => 2027 },
      memberPortal: { listPublishedEvents: async () => [] },
    },
    member: { id: "member-1" },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("./actions", () => ({ submitBikeInterest: vi.fn() }));
vi.mock("./bike-interest-form", () => ({ BikeInterestForm: () => <p>bike form</p> }));

import { ShellScopeProvider } from "@/components/member/shell-scope";

const { default: MemberBikeInterestPage } = await import("./page");

const EVENT_A = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  h.refresh.mockReset();
  h.details.mockResolvedValue({ campYear: null });
});

// With no link scope this page saves under the request's selection, which another tab can change while
// the layout's gates stay (#2509 review, r4559518328): never show it under another scope's shell.
describe("bike interest under the member shell's scope", () => {
  it("does not show a form for another event than the shell's, and reloads", async () => {
    h.selection.mockResolvedValue({ kind: "event", eventId: EVENT_B, source: "cookie" });
    render(
      <ShellScopeProvider scope={{ eventId: EVENT_A, year: 2031 }}>
        {await MemberBikeInterestPage({ searchParams: Promise.resolve({}) })}
      </ShellScopeProvider>,
    );
    expect(screen.queryByText("bike form")).toBeNull();
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });

  it("shows the form for the shell's own event", async () => {
    h.selection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link", year: 2031 });
    render(
      <ShellScopeProvider scope={{ eventId: EVENT_A, year: 2031 }}>
        {await MemberBikeInterestPage({ searchParams: Promise.resolve({}) })}
      </ShellScopeProvider>,
    );
    expect(screen.getByText("bike form")).toBeInTheDocument();
    expect(h.refresh).not.toHaveBeenCalled();
  });

  // #2509 review, r4560472283: a remembered pair the API refuses with 400 falls back to the default
  // scope through the shell's loader, as the layout does, never to the error page.
  it("renders the configured year's form for a stale remembered pair", async () => {
    h.selection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "cookie", year: 2031 });
    h.details.mockRejectedValue(new ApiClientError(400, "VALIDATION_ERROR", "Event does not belong to year 2031"));
    h.profile.mockResolvedValue({ wants_bike_rental: true, bike_type_preference: null });
    render(
      <ShellScopeProvider scope={undefined}>
        {await MemberBikeInterestPage({ searchParams: Promise.resolve({}) })}
      </ShellScopeProvider>,
    );
    expect(screen.getByText("bike form")).toBeInTheDocument();
    expect(h.details).toHaveBeenCalledWith(2031, EVENT_A);
    expect(h.profile).toHaveBeenCalledWith("member-1", 2027);
    expect(h.refresh).not.toHaveBeenCalled();
  });
});
