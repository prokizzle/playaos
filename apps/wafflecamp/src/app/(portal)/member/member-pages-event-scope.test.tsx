import type { ReactNode } from "react";

import { ApiClientError } from "@playaos/api-client";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// #2509 review round 5: each member page reads, and binds into its writes, the event the member shell
// renders. The shell is on event A, whose year (2031) is neither the configured camp year (2027) nor
// the clock year. Without a selection every page reads exactly what it read before.

const EVENT_A = "11111111-1111-4111-8111-111111111111";
const SHELL_A = { eventId: EVENT_A, year: 2031 };

const h = vi.hoisted(() => ({
  refresh: vi.fn(),
  selection: vi.fn(),
  props: {} as Record<string, Record<string, unknown>>,
  checklist: vi.fn(),
  packing: vi.fn(),
  overview: vi.fn(),
  documents: vi.fn(),
  shelters: vi.fn(),
  published: vi.fn(async () => []),
  actions: {
    toggleChecklistItem: vi.fn(),
    addCustomChecklistItem: vi.fn(),
    updateItemStatus: vi.fn(),
    loadMemberDocumentPage: vi.fn(),
    updateShelter: vi.fn(),
    createShelter: vi.fn(),
  },
}));

function capture(name: string) {
  return (props: Record<string, unknown>) => {
    h.props[name] = props;
    return <p>{name}</p>;
  };
}

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: h.refresh }),
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({ default: ({ children }: { children: ReactNode }) => <span>{children}</span> }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: () => h.selection() }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos" }));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: async () => "token" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => {
    throw new Error("LEGACY_PATH");
  },
}));

const domains = {
  session: { getCurrentMember: async () => ({ id: "member-1" }) },
  memberPortal: { listPublishedEvents: h.published },
  importantDates: { getActiveYear: async () => 2027 },
  members: { getById: async () => ({ burningManBefore: false }) },
  onboarding: { getChecklist: h.checklist },
  memberPacking: { getList: h.packing },
  memberPayments: { getOverviewData: h.overview },
  documents: { getMemberPage: h.documents },
  shelters: { getMemberPage: h.shelters },
};
vi.mock("@/lib/playaos", () => ({ getPlayaos: () => domains }));
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: async () => ({ domains, member: { id: "member-1" } }),
}));

vi.mock("./checklist/actions", () => ({
  toggleChecklistItem: h.actions.toggleChecklistItem,
  addCustomChecklistItem: h.actions.addCustomChecklistItem,
  toggleCustomChecklistItem: vi.fn(),
  deleteCustomChecklistItem: vi.fn(),
}));
vi.mock("./checklist/checklist", () => ({ Checklist: capture("Checklist") }));
vi.mock("./packing/actions", () => ({
  updateItemStatus: h.actions.updateItemStatus,
  addCustomItem: vi.fn(),
  deleteCustomItem: vi.fn(),
}));
vi.mock("./packing/packing-list", () => ({ PackingList: capture("PackingList") }));
vi.mock("@playaos/ui-kit", () => ({ MemberDuesSummary: capture("MemberDuesSummary") }));
vi.mock("@/components/payments/donation-button", () => ({ DonationButton: () => null }));
vi.mock("./documents/actions", () => ({ loadMemberDocumentPage: h.actions.loadMemberDocumentPage }));
vi.mock("./documents/document-hub", () => ({ DocumentHub: capture("DocumentHub") }));
vi.mock("./documents/document-page", () => ({ toMemberDocumentPage: (page: unknown) => page }));
vi.mock("./shelter/actions", () => ({
  createShelter: h.actions.createShelter,
  updateShelter: h.actions.updateShelter,
  deleteShelter: vi.fn(),
  inviteToShelter: vi.fn(),
  joinShelter: vi.fn(),
  leaveShelter: vi.fn(),
  listShelterInviteCandidates: vi.fn(),
  respondToInvite: vi.fn(),
}));
vi.mock("@/components/shelters/shelter-card", () => ({ ShelterCard: capture("ShelterCard") }));
vi.mock("@/components/shelters/create-shelter-form", () => ({ CreateShelterForm: capture("CreateShelterForm") }));
vi.mock("@/components/shelters/pending-invite-card", () => ({ PendingInviteCard: () => null }));

import { ShellScopeProvider } from "@/components/member/shell-scope";

const { default: ChecklistPage } = await import("./checklist/page");
const { default: PackingPage } = await import("./packing/page");
const { default: PaymentsPage } = await import("./payments/page");
const { default: DocumentsPage } = await import("./documents/page");
const { default: ShelterPage } = await import("./shelter/page");

const eventRequired = () => new ApiClientError(409, "EVENT_REQUIRED", "Year 2027 matches more than one event");

function shellOn(scope: { eventId: string; year?: number } | undefined, page: ReactNode) {
  return render(<ShellScopeProvider scope={scope}>{page}</ShellScopeProvider>);
}

function bound(name: string, key: string): (...args: unknown[]) => unknown {
  const actions = h.props[name]?.actions as Record<string, (...args: unknown[]) => unknown>;
  return actions[key];
}

beforeEach(() => {
  vi.clearAllMocks();
  h.props = {};
  h.selection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link", year: 2031 });
  h.checklist.mockResolvedValue({ categories: [], items: [] });
  h.packing.mockResolvedValue({ categories: [], items: [], year: 2031 });
  h.overview.mockResolvedValue({
    year: 2031,
    eventId: EVENT_A,
    duesStatus: { hasPaidBaseDues: false, hasPaidRvDues: false, ownsRvShelter: true, rvAmperage: 30, totalPaid: 0 },
    payments: [],
    donationWidgetId: null,
  });
  h.documents.mockResolvedValue({ eventId: EVENT_A, documents: [] });
  h.shelters.mockResolvedValue({
    currentShelter: { id: "shelter-1" },
    availableShelters: [],
    pendingInvites: [],
    shelterGate: { status: "open", requirements: [] },
  });
});

describe("checklist in the shell's event", () => {
  it("reads A and writes A, not the configured or clock year", async () => {
    shellOn(SHELL_A, await ChecklistPage());
    expect(h.checklist).toHaveBeenCalledWith({ isFirstTimer: true, year: 2031, eventId: EVENT_A });
    await bound("Checklist", "toggleChecklistItem")("item", true);
    expect(h.actions.toggleChecklistItem).toHaveBeenCalledWith({ year: 2031, eventId: EVENT_A }, "item", true);
  });

  it("a selected event without a year reads and writes that event alone, never the configured year added (r4560678056)", async () => {
    h.selection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link" });
    shellOn({ eventId: EVENT_A }, await ChecklistPage());
    expect(h.checklist).toHaveBeenCalledWith({ isFirstTimer: true, eventId: EVENT_A });
    await bound("Checklist", "toggleChecklistItem")("item", true);
    expect(h.actions.toggleChecklistItem).toHaveBeenCalledWith({ eventId: EVENT_A }, "item", true);
  });

  it("without a selection reads and writes the configured camp year, as main reads it", async () => {
    h.selection.mockResolvedValue({ kind: "none" });
    shellOn(undefined, await ChecklistPage());
    expect(h.checklist).toHaveBeenCalledWith({ isFirstTimer: true, year: 2027 });
    await bound("Checklist", "toggleChecklistItem")("item", true);
    expect(h.actions.toggleChecklistItem).toHaveBeenCalledWith({ year: 2027 }, "item", true);
  });

  it("shows the reload notice on a 409, not the error boundary", async () => {
    h.selection.mockResolvedValue({ kind: "none" });
    h.checklist.mockRejectedValue(eventRequired());
    shellOn(undefined, await ChecklistPage());
    expect(screen.getByRole("status")).toHaveTextContent("Loading the selected event");
  });
});

describe("packing in the shell's event", () => {
  it("reads A and writes A", async () => {
    shellOn(SHELL_A, await PackingPage());
    expect(h.packing).toHaveBeenCalledWith(SHELL_A);
    await bound("PackingList", "updateItemStatus")("item", "packed", false);
    expect(h.actions.updateItemStatus).toHaveBeenCalledWith(SHELL_A, "item", "packed", false);
  });

  it("without a selection reads the active year and binds no scope, as on main", async () => {
    h.selection.mockResolvedValue({ kind: "none" });
    shellOn(undefined, await PackingPage());
    expect(h.packing).toHaveBeenCalledWith(undefined);
    await bound("PackingList", "updateItemStatus")("item", "packed", false);
    expect(h.actions.updateItemStatus).toHaveBeenCalledWith(undefined, "item", "packed", false);
  });

  it("shows the reload notice on a 409", async () => {
    h.selection.mockResolvedValue({ kind: "none" });
    h.packing.mockRejectedValue(eventRequired());
    shellOn(undefined, await PackingPage());
    expect(screen.getByRole("status")).toHaveTextContent("Loading the selected event");
  });
});

describe("payments in the shell's event", () => {
  it("reads A and links its pay pages to A", async () => {
    shellOn(SHELL_A, await PaymentsPage());
    expect(h.overview).toHaveBeenCalledWith(SHELL_A);
    const items = (h.props.MemberDuesSummary.data as { items: { href?: string }[] }).items;
    expect(items.map((item) => item.href)).toEqual([
      `/member/pay-dues?eventId=${EVENT_A}&year=2031`,
      `/member/pay-rv-fees?eventId=${EVENT_A}&year=2031`,
    ]);
  });

  it("without a selection reads the active year with bare links, as on main", async () => {
    h.selection.mockResolvedValue({ kind: "none" });
    shellOn(undefined, await PaymentsPage());
    expect(h.overview).toHaveBeenCalledWith(undefined);
    const items = (h.props.MemberDuesSummary.data as { items: { href?: string }[] }).items;
    expect(items.map((item) => item.href)).toEqual(["/member/pay-dues", "/member/pay-rv-fees"]);
  });

  it("shows the reload notice on a 409", async () => {
    h.selection.mockResolvedValue({ kind: "none" });
    h.overview.mockRejectedValue(eventRequired());
    shellOn(undefined, await PaymentsPage());
    expect(screen.getByRole("status")).toHaveTextContent("Loading the selected event");
  });
});

describe("documents in the shell's event", () => {
  it("reads A and reloads A", async () => {
    shellOn(SHELL_A, await DocumentsPage());
    expect(h.documents).toHaveBeenCalledWith(expect.any(Number), "member-1", SHELL_A);
    await (h.props.DocumentHub.loadPage as () => unknown)();
    expect(h.actions.loadMemberDocumentPage).toHaveBeenCalledWith(SHELL_A);
  });

  it("without a selection reads the API default, as on main", async () => {
    h.selection.mockResolvedValue({ kind: "none" });
    shellOn(undefined, await DocumentsPage());
    expect(h.documents).toHaveBeenCalledWith(new Date().getFullYear(), "member-1", undefined);
    await (h.props.DocumentHub.loadPage as () => unknown)();
    expect(h.actions.loadMemberDocumentPage).toHaveBeenCalledWith(undefined);
  });

  it("shows the reload notice on a 409", async () => {
    h.selection.mockResolvedValue({ kind: "none" });
    h.documents.mockRejectedValue(eventRequired());
    shellOn(undefined, await DocumentsPage());
    expect(screen.getByRole("status")).toHaveTextContent("Loading the selected event");
  });

  // Trace C: the shell shows a linked event the member is not in; the documents route 404s it.
  it("says a non-participant's linked event has no documents, inside the shell, not a not-found page", async () => {
    h.documents.mockRejectedValue(new ApiClientError(404, "NOT_FOUND", "Event not found"));
    shellOn(SHELL_A, await DocumentsPage());
    expect(screen.getByRole("status")).toHaveTextContent("Documents are not available for this event.");
    expect(h.props.DocumentHub).toBeUndefined();
  });

  it("keeps a 404 without a selection an error, as on main", async () => {
    h.selection.mockResolvedValue({ kind: "none" });
    h.documents.mockRejectedValue(new ApiClientError(404, "NOT_FOUND", "Not found"));
    await expect(DocumentsPage()).rejects.toMatchObject({ status: 404 });
  });
});

describe("shelter in the shell's event", () => {
  it("reads A and writes A", async () => {
    shellOn(SHELL_A, await ShelterPage());
    // The pair goes as the shell selected it (r4560678056); the clock year argument is only the
    // no-selection fallback, unused here.
    expect(h.shelters).toHaveBeenCalledWith("member-1", new Date().getFullYear(), SHELL_A);
    const actions = h.props.ShelterCard.actions as Record<string, (...args: unknown[]) => unknown>;
    await actions.update("shelter-1", { name: "Dome" });
    expect(h.actions.updateShelter).toHaveBeenCalledWith(SHELL_A, "shelter-1", { name: "Dome" });
  });

  it("without a selection reads the clock year and binds no scope, as on main", async () => {
    h.selection.mockResolvedValue({ kind: "none" });
    shellOn(undefined, await ShelterPage());
    expect(h.shelters).toHaveBeenCalledWith("member-1", new Date().getFullYear(), undefined);
    const actions = h.props.ShelterCard.actions as Record<string, (...args: unknown[]) => unknown>;
    await actions.update("shelter-1", { name: "Dome" });
    expect(h.actions.updateShelter).toHaveBeenCalledWith(undefined, "shelter-1", { name: "Dome" });
  });

  it("shows the reload notice on a 409", async () => {
    h.selection.mockResolvedValue({ kind: "none" });
    h.shelters.mockRejectedValue(eventRequired());
    shellOn(undefined, await ShelterPage());
    expect(screen.getByRole("status")).toHaveTextContent("Loading the selected event");
  });
});

// #2509 review, r4560472283: a remembered event/year pair the API refuses with 400 falls back to the
// default scope through the shell's own loader, as the layout does (which then clears the cookie).
// The page renders the default scope, never the error page, and the next visit reads once, cleanly.
describe("a stale remembered pair under every page family", () => {
  const families = [
    { name: "checklist", read: h.checklist, page: () => ChecklistPage(), shows: "Checklist" },
    { name: "packing", read: h.packing, page: () => PackingPage(), shows: "PackingList" },
    { name: "payments", read: h.overview, page: () => PaymentsPage(), shows: "MemberDuesSummary" },
    { name: "documents", read: h.documents, page: () => DocumentsPage(), shows: "DocumentHub" },
    { name: "shelter", read: h.shelters, page: () => ShelterPage(), shows: "ShelterCard" },
  ];

  it.each(families)("$name renders the default scope", async ({ read, page, shows }) => {
    const ok = await read.getMockImplementation()?.();
    read.mockImplementation(async (...args: unknown[]) => {
      if (args.some((arg) => JSON.stringify(arg ?? null).includes(EVENT_A))) {
        throw new ApiClientError(400, "VALIDATION_ERROR", "Event does not belong to year 2031");
      }
      return ok;
    });
    h.selection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "cookie", year: 2031 });
    shellOn(undefined, await page());
    expect(screen.getByText(shows)).toBeInTheDocument();
    expect(h.refresh).not.toHaveBeenCalled();
    const calls = read.mock.calls.length;

    // The layout cleared the cookie; the next visit has no selection and reads once.
    h.selection.mockResolvedValue({ kind: "none" });
    await page();
    expect(read.mock.calls.length).toBe(calls + 1);
  });
});
