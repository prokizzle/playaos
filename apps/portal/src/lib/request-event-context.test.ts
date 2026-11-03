import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockHeaders, mockNotFound, mockResolveEventContextSelection } = vi.hoisted(() => ({
  mockHeaders: vi.fn(),
  mockNotFound: vi.fn(() => {
    throw new Error("not-found");
  }),
  mockResolveEventContextSelection: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: mockHeaders }));
vi.mock("next/navigation", () => ({ notFound: mockNotFound }));
vi.mock("@playa-os/portal-auth", () => ({ resolveEventContextSelection: mockResolveEventContextSelection }));

import { getRequestEventContext, resolveRenderedEvent } from "./request-event-context";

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

describe("resolveRenderedEvent", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps a write without a rendered event as a no-event write, even when a preference exists", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({ "x-playaos-event-id": "other-tab-event", "x-playaos-event-context-source": "preference" }),
    );

    await expect(resolveRenderedEvent(actor, null, "mutate_own")).resolves.toBeUndefined();
    expect(mockResolveEventContextSelection).not.toHaveBeenCalled();
  });

  it("reauthorizes exactly the rendered event instead of the shared preference", async () => {
    mockResolveEventContextSelection.mockResolvedValueOnce({ id: "event-a", status: "published" });

    await expect(resolveRenderedEvent(actor, "event-a", "mutate_own")).resolves.toEqual({
      id: "event-a",
      status: "published",
    });
    expect(mockHeaders).not.toHaveBeenCalled();
    expect(mockResolveEventContextSelection).toHaveBeenCalledWith(
      actor,
      { eventId: "event-a", source: "url" },
      "mutate_own",
    );
  });

  it.each([undefined, { id: "event-a", status: "archived" }])(
    "rejects a rendered event that is not editable (%o)",
    async (event) => {
      mockResolveEventContextSelection.mockResolvedValueOnce(event);

      await expect(resolveRenderedEvent(actor, "event-a", "mutate_own")).rejects.toThrow("Event is not editable");
    },
  );
});
