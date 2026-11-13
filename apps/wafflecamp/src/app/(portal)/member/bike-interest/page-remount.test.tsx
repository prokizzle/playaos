import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  refresh: vi.fn(),
  selection: vi.fn(),
  details: vi.fn(),
  submit: vi.fn(),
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
      members: { getSelfProfileDetails: h.details, getSelfProfile: vi.fn() },
      importantDates: { getActiveYear: async () => 2027 },
      memberPortal: { listPublishedEvents: async () => [] },
    },
    member: { id: "member-1" },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("./actions", () => ({ submitBikeInterest: h.submit }));

import { ShellScopeProvider } from "@/components/member/shell-scope";
import type { EventSelectionScope } from "@/lib/playaos/event-selection";

const { default: MemberBikeInterestPage } = await import("./page");

const EVENT_A = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";
const SHELL_A = { eventId: EVENT_A, year: 2031 };
const SHELL_B = { eventId: EVENT_B };

/** The page as the member layout renders it: under the shell's scope, read for the same selection. */
async function pageUnderShell(scope: EventSelectionScope) {
  h.selection.mockResolvedValue({ kind: "event", source: "cookie", ...scope });
  return (
    <ShellScopeProvider scope={scope}>
      {await MemberBikeInterestPage({ searchParams: Promise.resolve({}) })}
    </ShellScopeProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  h.submit.mockResolvedValue({ success: true, data: { year: null } });
  // A has a saved "yes, pedal"; B has no answer yet.
  h.details.mockImplementation(async (_year: number | undefined, eventId: string) => ({
    campYear: eventId === EVENT_A ? { wantsBikeRental: true, bikeTypePreference: "pedal" } : null,
  }));
});

// #2509 review, r4560677942: a refresh that moves shell and page from event A to B together matches
// again, so without the scope key React kept the form mounted with A's typed answer under B's save.
describe("bike interest form across a scope change", () => {
  it("remounts with B's answers when the shell moves from A to B, and saves B's values to B", async () => {
    const view = render(await pageUnderShell(SHELL_A));
    expect(screen.getByLabelText(/pedal/i)).toBeChecked();
    fireEvent.click(screen.getByLabelText(/no thanks/i));
    expect(screen.getByLabelText(/no thanks/i)).toBeChecked();

    view.rerender(await pageUnderShell(SHELL_B));

    // B's initial state, not A's typed "no".
    expect(screen.getByLabelText(/no thanks/i)).not.toBeChecked();
    expect(screen.getByLabelText(/yes, i.d like one/i)).not.toBeChecked();
    fireEvent.click(screen.getByLabelText(/yes, i.d like one/i));
    fireEvent.click(screen.getByLabelText(/ebike/i));
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(h.submit).toHaveBeenCalledTimes(1));
    expect(h.submit).toHaveBeenCalledWith({ wants_bike_rental: true, bike_type_preference: "ebike" }, SHELL_B);
    expect(h.refresh).not.toHaveBeenCalled();
  });
});
