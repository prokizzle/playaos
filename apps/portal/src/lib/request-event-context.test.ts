import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockHeaders, mockNotFound, mockResolveEventContextSelection, mockResolveEventContextAccess } = vi.hoisted(
  () => ({
    mockHeaders: vi.fn(),
    mockNotFound: vi.fn(() => {
      throw new Error("not-found");
    }),
    mockResolveEventContextSelection: vi.fn(),
    mockResolveEventContextAccess: vi.fn(),
  }),
);

vi.mock("next/headers", () => ({ headers: mockHeaders }));
vi.mock("next/navigation", () => ({ notFound: mockNotFound }));
vi.mock("@playa-os/portal-auth", () => ({
  resolveEventContextSelection: mockResolveEventContextSelection,
  resolveEventContextAccess: mockResolveEventContextAccess,
}));

import {
  EventReadOnlyError as CentralEventReadOnlyError,
  ForbiddenError,
  NotFoundError,
} from "@playa-os/portal-infra/errors";

import {
  EVENT_READ_ONLY_MESSAGE,
  EventReadOnlyError,
  getRequestEventContext,
  readRequestEventSelection,
  readUrlEventSelectionValue,
  resolveRenderedAdminEvent,
  resolveRenderedEvent,
} from "./request-event-context";

const actor = { orgId: "org-1", profileId: "profile-1", role: "member" };

describe("getRequestEventContext", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns no context when the request has no selected event", async () => {
    mockHeaders.mockResolvedValueOnce(new Headers());

    await expect(getRequestEventContext(actor, "read_description")).resolves.toBeUndefined();
    expect(mockResolveEventContextSelection).not.toHaveBeenCalled();
  });

  it("rejects an invalid explicit event URL with not found", async () => {
    mockHeaders.mockResolvedValueOnce(
      new Headers({ "x-playaos-event-id": "wrong-tenant", "x-playaos-event-context-source": "url" }),
    );
    mockResolveEventContextSelection.mockResolvedValueOnce(undefined);

    await expect(getRequestEventContext(actor, "read_description")).rejects.toThrow("not-found");
    expect(mockResolveEventContextSelection).toHaveBeenCalledWith(
      actor,
      { eventId: "wrong-tenant", source: "url" },
      "read_description",
    );
  });

  it("ignores an inaccessible remembered preference without blocking unrelated pages", async () => {
    mockHeaders.mockResolvedValueOnce(
      new Headers({ "x-playaos-event-id": "archived-event", "x-playaos-event-context-source": "preference" }),
    );
    mockResolveEventContextSelection.mockResolvedValueOnce(undefined);

    await expect(getRequestEventContext(actor, "read_description")).resolves.toBeUndefined();
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("rejects an explicit event excluded by the caller's visibility policy", async () => {
    const archivedEvent = { id: "archived-event", orgId: "org-1", status: "archived" };
    mockHeaders.mockResolvedValueOnce(
      new Headers({ "x-playaos-event-id": "archived-event", "x-playaos-event-context-source": "url" }),
    );
    mockResolveEventContextSelection.mockResolvedValueOnce(archivedEvent);

    await expect(
      getRequestEventContext(actor, "read_description", { allowEvent: (event) => event.status === "published" }),
    ).rejects.toThrow("not-found");
    expect(mockNotFound).toHaveBeenCalledOnce();
  });

  it("ignores a remembered event excluded by the caller's visibility policy", async () => {
    const archivedEvent = { id: "archived-event", orgId: "org-1", status: "archived" };
    mockHeaders.mockResolvedValueOnce(
      new Headers({ "x-playaos-event-id": "archived-event", "x-playaos-event-context-source": "preference" }),
    );
    mockResolveEventContextSelection.mockResolvedValueOnce(archivedEvent);

    await expect(
      getRequestEventContext(actor, "read_description", { allowEvent: (event) => event.status === "published" }),
    ).resolves.toBeUndefined();
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("returns an accessible event after current actor validation", async () => {
    const event = { id: "event-1", orgId: "org-1", status: "published" };
    mockHeaders.mockResolvedValueOnce(
      new Headers({ "x-playaos-event-id": "event-1", "x-playaos-event-context-source": "url" }),
    );
    mockResolveEventContextSelection.mockResolvedValueOnce(event);

    await expect(getRequestEventContext(actor, "read_description")).resolves.toEqual(event);
  });

  it("revalidates a changed eventId on each page request after soft navigation", async () => {
    const firstEvent = { id: "event-1", orgId: "org-1", status: "published" };
    const secondEvent = { id: "event-2", orgId: "org-1", status: "published" };
    mockHeaders
      .mockResolvedValueOnce(
        new Headers({ "x-playaos-event-id": firstEvent.id, "x-playaos-event-context-source": "url" }),
      )
      .mockResolvedValueOnce(
        new Headers({ "x-playaos-event-id": secondEvent.id, "x-playaos-event-context-source": "url" }),
      );
    mockResolveEventContextSelection.mockResolvedValueOnce(firstEvent).mockResolvedValueOnce(secondEvent);

    await expect(getRequestEventContext(actor, "read_description")).resolves.toEqual(firstEvent);
    await expect(getRequestEventContext(actor, "read_description")).resolves.toEqual(secondEvent);

    expect(mockResolveEventContextSelection).toHaveBeenNthCalledWith(
      2,
      actor,
      { eventId: secondEvent.id, source: "url" },
      "read_description",
    );
  });
});

describe("year selection (playa-0i3qp.11.124)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reads a forwarded year with its source, resolving no event", async () => {
    mockHeaders.mockResolvedValueOnce(
      new Headers({ "x-playaos-selected-year": "2026", "x-playaos-event-context-source": "url" }),
    );

    await expect(readRequestEventSelection(actor, "read_member_event")).resolves.toEqual({
      status: "year",
      year: 2026,
      source: "url",
    });
    expect(mockResolveEventContextSelection).not.toHaveBeenCalled();
  });

  it("reads a malformed forwarded year as no selection", async () => {
    mockHeaders.mockResolvedValueOnce(
      new Headers({ "x-playaos-selected-year": "1999", "x-playaos-event-context-source": "url" }),
    );

    await expect(readRequestEventSelection(actor, "read_member_event")).resolves.toEqual({ status: "none" });
  });

  it("treats a year selection as no event for getRequestEventContext", async () => {
    mockHeaders.mockResolvedValueOnce(
      new Headers({ "x-playaos-selected-year": "2026", "x-playaos-event-context-source": "url" }),
    );

    await expect(getRequestEventContext(actor, "read_member_event")).resolves.toBeUndefined();
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, string>, string | null]>([
    ["a URL event", { "x-playaos-event-id": "event-1", "x-playaos-event-context-source": "url" }, "event-1"],
    ["a URL year", { "x-playaos-selected-year": "2026", "x-playaos-event-context-source": "url" }, "year:2026"],
    ["an explicit clear", { "x-playaos-event-context-source": "url" }, ""],
    ["a remembered event", { "x-playaos-event-id": "event-1", "x-playaos-event-context-source": "preference" }, null],
    ["a remembered year", { "x-playaos-selected-year": "2026", "x-playaos-event-context-source": "preference" }, null],
    ["no selection", {}, null],
  ])("gives %s's remembered-cookie value", async (_label, forwarded, expected) => {
    mockHeaders.mockResolvedValueOnce(new Headers(forwarded));

    await expect(readUrlEventSelectionValue()).resolves.toBe(expected);
  });
});

describe("resolveRenderedEvent", () => {
  beforeEach(() => vi.clearAllMocks());

  const admin = { ...actor, role: "admin" };
  const allowed = (status: string) => ({ status: "allowed", event: { id: "event-a", status } });
  const denied = (eventStatus: string) => ({ status: "denied", eventStatus });

  it("keeps a write without a rendered event as a no-event write, even when a preference exists", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({ "x-playaos-event-id": "other-tab-event", "x-playaos-event-context-source": "preference" }),
    );

    await expect(resolveRenderedEvent(actor, null, "mutate_own")).resolves.toBeUndefined();
    expect(mockResolveEventContextAccess).not.toHaveBeenCalled();
  });

  it("reauthorizes exactly the rendered event instead of the shared preference", async () => {
    mockResolveEventContextAccess.mockResolvedValueOnce(allowed("published"));

    await expect(resolveRenderedEvent(actor, "event-a", "mutate_own")).resolves.toEqual({
      id: "event-a",
      status: "published",
    });
    expect(mockHeaders).not.toHaveBeenCalled();
    expect(mockResolveEventContextAccess).toHaveBeenCalledWith(
      actor,
      { eventId: "event-a", source: "url" },
      "mutate_own",
    );
  });

  it.each(["mutate_own", "mutate_confirmed_own", "read_member_event"] as const)(
    "hides a member's draft event as not found (%s)",
    async (operation) => {
      mockResolveEventContextAccess.mockResolvedValueOnce(denied("draft"));

      await expect(resolveRenderedEvent(actor, "event-a", operation)).rejects.toBeInstanceOf(NotFoundError);
    },
  );

  it("treats an unknown or foreign event as not found", async () => {
    mockResolveEventContextAccess.mockResolvedValueOnce({ status: "missing" });

    await expect(resolveRenderedEvent(actor, "event-a", "mutate_own")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("still refuses an admin's draft as not editable, without hiding it", async () => {
    mockResolveEventContextAccess.mockResolvedValueOnce(denied("draft"));

    const error = await resolveRenderedEvent(admin, "event-a", "mutate_own").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenError);
    expect(error).not.toBeInstanceOf(NotFoundError);
    expect((error as Error).message).toBe("Event is not editable");
  });

  it.each(["mutate_own", "mutate_confirmed_own"] as const)(
    "refuses a write to an archived event as the one 403 EventReadOnlyError (%s)",
    async (operation) => {
      mockResolveEventContextAccess.mockResolvedValueOnce(denied("archived"));

      const error = await resolveRenderedEvent(actor, "event-a", operation).catch((e: unknown) => e);
      // Member and admin share one class (playa-0i3qp.11.2.33): code EVENT_READ_ONLY, one message.
      expect(EventReadOnlyError).toBe(CentralEventReadOnlyError);
      expect(error).toBeInstanceOf(CentralEventReadOnlyError);
      expect(error).toBeInstanceOf(ForbiddenError);
      expect((error as ForbiddenError).code).toBe("EVENT_READ_ONLY");
      expect((error as Error).message).toBe(EVENT_READ_ONLY_MESSAGE);
      expect(EVENT_READ_ONLY_MESSAGE).toBe("This event is archived and read-only");
    },
  );

  it.each(["mutate_own", "mutate_confirmed_own"] as const)(
    "refuses a write the access matrix allows on an archived event as read-only, not 'not editable' (%s)",
    async (operation) => {
      mockResolveEventContextAccess.mockResolvedValueOnce(allowed("archived"));

      const error = await resolveRenderedEvent(admin, "event-a", operation).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CentralEventReadOnlyError);
    },
  );

  it("allows a read of an archived event the access matrix permits", async () => {
    mockResolveEventContextAccess.mockResolvedValueOnce(allowed("archived"));

    await expect(resolveRenderedEvent(actor, "event-a", "read_own")).resolves.toEqual({
      id: "event-a",
      status: "archived",
    });
  });

  it("refuses a read the access matrix denies on an archived event as forbidden, not read-only", async () => {
    mockResolveEventContextAccess.mockResolvedValueOnce(denied("archived"));

    const error = await resolveRenderedEvent(actor, "event-a", "read_member_event").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenError);
    expect(error).not.toBeInstanceOf(EventReadOnlyError);
  });
});

describe("resolveRenderedAdminEvent access (archived events are read-only, ADR-132)", () => {
  beforeEach(() => {
    mockResolveEventContextSelection.mockReset();
    mockHeaders.mockReset();
  });

  const admin = { ...actor, role: "admin" };
  const eventWith = (status: string) => ({ id: "event-a", orgId: "org-1", status });

  it.each([
    ["by default", {}],
    ["with access write", { access: "write" as const }],
  ])("refuses an archived event the admin can manage as EventReadOnlyError %s", async (_label, options) => {
    mockResolveEventContextSelection.mockResolvedValue(eventWith("archived"));

    const error = await resolveRenderedAdminEvent(admin, "event-a", "manage", options).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CentralEventReadOnlyError);
    expect(error).toBeInstanceOf(ForbiddenError);
    expect((error as CentralEventReadOnlyError).code).toBe("EVENT_READ_ONLY");
    expect((error as Error).message).toBe("This event is archived and read-only");
  });

  it("returns an archived event with access read", async () => {
    mockResolveEventContextSelection.mockResolvedValue(eventWith("archived"));

    await expect(resolveRenderedAdminEvent(admin, "event-a", "manage", { access: "read" })).resolves.toEqual(
      eventWith("archived"),
    );
  });

  it.each(["published", "draft"])("still returns a %s event for a write", async (status) => {
    mockResolveEventContextSelection.mockResolvedValue(eventWith(status));

    await expect(resolveRenderedAdminEvent(admin, "event-a", "manage")).resolves.toEqual(eventWith(status));
    expect(mockResolveEventContextSelection).toHaveBeenCalledWith(
      admin,
      { eventId: "event-a", source: "url" },
      "manage",
    );
  });

  it("keeps an event the admin cannot reach as not available, not read-only", async () => {
    mockResolveEventContextSelection.mockResolvedValue(undefined);

    const error = await resolveRenderedAdminEvent(admin, "event-a", "manage").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenError);
    expect(error).not.toBeInstanceOf(CentralEventReadOnlyError);
    expect((error as Error).message).toBe("Event is not available");
  });

  it.each([null, undefined, ""])("keeps a no-event (annual) action unaffected (%s)", async (renderedEventId) => {
    await expect(resolveRenderedAdminEvent(admin, renderedEventId, "manage")).resolves.toBeUndefined();
    expect(mockResolveEventContextSelection).not.toHaveBeenCalled();
  });
});
