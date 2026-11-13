import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  refresh: vi.fn(),
  selection: vi.fn(),
  getList: vi.fn(),
  updateItemStatus: vi.fn(),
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
      memberPacking: { getList: h.getList },
      memberPortal: { listPublishedEvents: async () => [] },
    },
    member: { id: "member-1" },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("../packing/actions", () => ({
  updateItemStatus: h.updateItemStatus,
  addCustomItem: vi.fn(),
  deleteCustomItem: vi.fn(),
}));

import { ShellScopeProvider } from "@/components/member/shell-scope";
import type { EventSelectionScope } from "@/lib/playaos/event-selection";

const { default: MemberShoppingPage } = await import("./page");

const EVENT_A = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";
const SHELL_A = { eventId: EVENT_A, year: 2031 };
const SHELL_B = { eventId: EVENT_B };

// The same base item (one slug, ADR-071) in both events, still needed in each.
const SOCKS = {
  id: "shelter/socks",
  category_id: "cat-1",
  name: "Socks",
  priority: "must",
  notes: null,
  sort_order: 1,
  status: "need",
  isCustom: false,
};

/** The page as the member layout renders it: under the shell's scope, read for the same selection. */
async function pageUnderShell(scope: EventSelectionScope) {
  h.selection.mockResolvedValue({ kind: "event", source: "cookie", ...scope });
  return <ShellScopeProvider scope={scope}>{await MemberShoppingPage()}</ShellScopeProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.updateItemStatus.mockResolvedValue({ success: true });
  h.getList.mockResolvedValue({ categories: [{ id: "cat-1", name: "Clothing", sort_order: 1 }], items: [SOCKS] });
});

// #2509 review, r4560678089: without the scope key a move from A to B kept the list mounted, so A's
// optimistic "acquired" stayed on B's row and the next toggle sent B the inverse of what it shows.
describe("shopping list across a scope change", () => {
  it("drops A's optimistic toggles when the shell moves to B, and writes B's toggle to B", async () => {
    const view = render(await pageUnderShell(SHELL_A));
    fireEvent.click(screen.getByLabelText("Mark Socks as acquired"));
    expect(screen.getByText("Socks")).toHaveClass("line-through");
    await waitFor(() => expect(h.updateItemStatus).toHaveBeenCalledWith(SHELL_A, SOCKS.id, "have", false));

    view.rerender(await pageUnderShell(SHELL_B));

    // B's initial state: still needed, nothing acquired.
    expect(screen.getByText("Socks")).not.toHaveClass("line-through");
    expect(screen.getByText("0 of 1 acquired")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Mark Socks as acquired"));
    await waitFor(() => expect(h.updateItemStatus).toHaveBeenCalledTimes(2));
    expect(h.updateItemStatus).toHaveBeenLastCalledWith(SHELL_B, SOCKS.id, "have", false);
    expect(h.getList).toHaveBeenLastCalledWith(SHELL_B);
    expect(h.refresh).not.toHaveBeenCalled();
  });
});
