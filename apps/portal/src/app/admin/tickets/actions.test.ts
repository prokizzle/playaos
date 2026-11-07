import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockWrite, mockHasAdminRole, mockInvalidateAdminTickets } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockWrite: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockInvalidateAdminTickets: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminTickets: mockInvalidateAdminTickets },
}));

vi.mock("@/lib/write-rendered-scope", () => ({ writeRenderedScopeFields: mockWrite }));

// Only reached when a test routes mockWrite through the real writeRenderedScopeFields.
const { mockResolveRenderedEventScope, mockWriteParticipation } = vi.hoisted(() => ({
  mockResolveRenderedEventScope: vi.fn(),
  mockWriteParticipation: vi.fn(),
}));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: mockResolveRenderedEventScope }));
vi.mock("@playa-os/portal-data/participation/write", () => ({ writeParticipation: mockWriteParticipation }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: (fn: (tx: unknown) => unknown) => fn({}) },
}));

const { updateTicketStatus } = await import("./actions");

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ACTOR = { orgId: "org-1", profileId: "admin-1", role: "admin" };

function ticketForm(overrides?: Record<string, string>) {
  const formData = new FormData();
  formData.set("userId", USER_ID);
  formData.set("status", "have_ticket");
  formData.set("confirmationNumber", "BM2026-12345");
  formData.set("scope", "event-a");
  for (const [key, value] of Object.entries(overrides ?? {})) formData.set(key, value);
  return formData;
}

describe("ticket actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue(ACTOR);
    mockHasAdminRole.mockReset().mockResolvedValue(true);
    mockWrite.mockReset().mockResolvedValue(undefined);
  });

  it("requires admin context and writes the scope the page rendered", async () => {
    const result = await updateTicketStatus(ticketForm());

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockWrite).toHaveBeenCalledWith(ACTOR, "event-a", USER_ID, {
      ticketStatus: "have_ticket",
      ticketConfirmationNumber: "BM2026-12345",
    });
    expect(mockInvalidateAdminTickets).toHaveBeenCalledTimes(1);
  });

  it("passes an annual token through unchanged", async () => {
    await updateTicketStatus(ticketForm({ scope: "annual:2026" }));
    expect(mockWrite).toHaveBeenCalledWith(ACTOR, "annual:2026", USER_ID, expect.any(Object));
  });

  it("returns VALIDATION when userId is missing", async () => {
    const result = await updateTicketStatus(ticketForm({ userId: "" }));

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockWrite).not.toHaveBeenCalled();
    expect(mockInvalidateAdminTickets).not.toHaveBeenCalled();
  });

  it("returns VALIDATION when ticket status is unknown", async () => {
    const result = await updateTicketStatus(ticketForm({ status: "nope" }));

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockWrite).not.toHaveBeenCalled();
  });

  it("allows empty status (Not Set) and empty confirmation to clear the fields", async () => {
    const result = await updateTicketStatus(ticketForm({ status: "", confirmationNumber: "" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockWrite).toHaveBeenCalledWith(ACTOR, "event-a", USER_ID, {
      ticketStatus: null,
      ticketConfirmationNumber: null,
    });
  });

  it("returns FORBIDDEN without invalidating when the rendered scope is rejected", async () => {
    const { ForbiddenError } = await import("@playa-os/portal-infra/errors/errors");
    mockWrite.mockRejectedValue(new ForbiddenError("Choose an event for this year"));

    const result = await updateTicketStatus(ticketForm({ scope: "annual:2026" }));

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(mockInvalidateAdminTickets).not.toHaveBeenCalled();
  });

  it("scopes a verified operations delegate as an organizer for the write", async () => {
    mockRequireAdminContext.mockResolvedValue({ ...ACTOR, profileId: "delegate-1", role: "member" });

    const result = await updateTicketStatus(ticketForm());

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockHasAdminRole).toHaveBeenCalledWith("operations");
    expect(mockWrite).toHaveBeenCalledWith(
      { ...ACTOR, profileId: "delegate-1", role: "admin" },
      "event-a",
      USER_ID,
      expect.any(Object),
    );
  });

  it("returns FORBIDDEN without writing when the caller lacks the operations role", async () => {
    mockRequireAdminContext.mockResolvedValue({ ...ACTOR, profileId: "delegate-1", role: "member" });
    mockHasAdminRole.mockResolvedValue(false);

    const result = await updateTicketStatus(ticketForm());

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(mockWrite).not.toHaveBeenCalled();
    expect(mockInvalidateAdminTickets).not.toHaveBeenCalled();
  });
});

describe("ticket writes on an archived event (ADR-132 read-only)", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockReset().mockResolvedValue(ACTOR);
    mockHasAdminRole.mockReset().mockResolvedValue(true);
    mockWriteParticipation.mockReset();
    // The rendered event was archived after the page rendered: the scope resolver refuses the write.
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
    mockResolveRenderedEventScope.mockReset().mockRejectedValue(new EventReadOnlyError());
    // Route the action through the real writeRenderedScopeFields so its resolver call is exercised.
    const actual = await vi.importActual<typeof import("@/lib/write-rendered-scope")>("@/lib/write-rendered-scope");
    mockWrite.mockReset().mockImplementation(actual.writeRenderedScopeFields);
  });

  it("returns EVENT_READ_ONLY without writing a participation or invalidating", async () => {
    const result = await updateTicketStatus(ticketForm());

    expect(result).toEqual({ success: false, error: "This event is archived and read-only", code: "EVENT_READ_ONLY" });
    expect(mockWriteParticipation).not.toHaveBeenCalled();
    expect(mockInvalidateAdminTickets).not.toHaveBeenCalled();
  });

  it("re-authorizes the rendered scope for a write (default access)", async () => {
    await updateTicketStatus(ticketForm());

    // Exactly (actor, token, operation): writeRenderedScopeFields passes no options, so access is "write".
    expect(mockResolveRenderedEventScope).toHaveBeenCalledTimes(1);
    expect(mockResolveRenderedEventScope.mock.calls[0]).toEqual([ACTOR, "event-a", "manage"]);
  });
});
