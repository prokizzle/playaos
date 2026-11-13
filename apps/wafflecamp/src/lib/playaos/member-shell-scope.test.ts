import { ApiClientError, type EventSummary } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockNotFound, mockLogError } = vi.hoisted(() => ({
  mockNotFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  mockLogError: vi.fn(),
}));
vi.mock("next/navigation", () => ({ notFound: mockNotFound }));
vi.mock("@/lib/errors/logger", () => ({ logError: mockLogError }));

import { loadForEventSelection } from "./member-shell-scope";

const EVENT_A = "11111111-1111-4111-8111-111111111111";
const badRequest = () => new ApiClientError(400, "VALIDATION_ERROR", "Event does not belong to year 2031");
const listPublished = vi.fn(async () => []);

beforeEach(() => {
  mockNotFound.mockClear();
  mockLogError.mockClear();
  listPublished.mockClear();
});

// A 400 on a selection means the pair no longer resolves: its event moved to another year, for
// example. It is never a permanent error page (#2509 review round 4).
describe("loadForEventSelection on a 400", () => {
  it("answers a linked selection the API refuses with 400 like a hidden one: 404", async () => {
    const load = vi.fn(async () => {
      throw badRequest();
    });
    await expect(
      loadForEventSelection({ kind: "event", eventId: EVENT_A, source: "link", year: 2031 }, load, listPublished),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(load).toHaveBeenCalledOnce();
  });

  it("drops a remembered selection the API refuses with 400 and reads the default scope instead", async () => {
    const load = vi.fn(async (scope: unknown) => {
      if (scope !== undefined) throw badRequest();
      return "configured year";
    });
    const loaded = await loadForEventSelection(
      { kind: "event", eventId: EVENT_A, source: "cookie", year: 2031 },
      load,
      listPublished,
    );
    expect(loaded).toEqual({ kind: "ready", value: "configured year", scope: undefined, forget: `${EVENT_A}:2031` });
    expect(load.mock.calls).toEqual([[{ eventId: EVENT_A, year: 2031 }], [undefined]]);
  });

  it("still asks for a pick when the default scope after a dropped remembered event has several events", async () => {
    const load = vi.fn(async (scope: unknown) => {
      if (scope !== undefined) throw badRequest();
      throw new ApiClientError(409, "EVENT_REQUIRED", "Year 2031 matches more than one event");
    });
    const loaded = await loadForEventSelection(
      { kind: "event", eventId: EVENT_A, source: "cookie" },
      load,
      listPublished,
    );
    expect(loaded).toEqual({ kind: "pick", events: [] });
  });

  it("rethrows a 400 on the default scope (no camp year configured): not a selection problem", async () => {
    const load = vi.fn(async () => {
      throw badRequest();
    });
    await expect(loadForEventSelection({ kind: "none" }, load, listPublished)).rejects.toBeInstanceOf(ApiClientError);
  });

  it("reports the scope it read for, so the shell and its pages compare what they rendered", async () => {
    const load = vi.fn(async () => "event");
    await expect(
      loadForEventSelection({ kind: "event", eventId: EVENT_A, source: "cookie" }, load, listPublished),
    ).resolves.toEqual({ kind: "ready", value: "event", scope: { eventId: EVENT_A } });
    await expect(loadForEventSelection({ kind: "none" }, load, listPublished)).resolves.toEqual({
      kind: "ready",
      value: "event",
      scope: undefined,
    });
  });
});

// #2509 review: the picker's `events.list` needs `org:read` on the server API key. A refused list is
// a notice, logged with its status, never the error boundary and never an empty picker.
describe("loadForEventSelection when the published events cannot be read", () => {
  const eventRequired = () =>
    new ApiClientError(409, "EVENT_REQUIRED", "Year 2027 matches more than one event", undefined, {
      year: 2027,
      candidates: [{ id: EVENT_A }],
    });
  const failing = () =>
    vi.fn(async (): Promise<never> => {
      throw new ApiClientError(403, "FORBIDDEN", "API key missing required scope: org:read");
    });

  it("409 on the bootstrap and a 403 on events.list: an unavailable pick, logged with the status", async () => {
    const list = failing();
    const loaded = await loadForEventSelection(
      { kind: "none" },
      async () => {
        throw eventRequired();
      },
      list,
    );
    expect(loaded).toEqual({ kind: "pick", events: "unavailable", year: 2027 });
    expect(mockLogError).toHaveBeenCalledWith(expect.any(ApiClientError), {
      action: "loadForEventSelection/listPublishedEvents",
      extra: { status: 403 },
    });
  });

  it("a remembered event that is gone and a 5xx on events.list: unavailable, no throw", async () => {
    const list = vi.fn(async (): Promise<never> => {
      throw new ApiClientError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
    });
    const loaded = await loadForEventSelection(
      { kind: "event", eventId: EVENT_A, source: "cookie" },
      async () => {
        throw new ApiClientError(404, "NOT_FOUND", "Event not found");
      },
      list,
    );
    expect(loaded).toEqual({ kind: "pick", events: "unavailable" });
    expect(mockLogError).toHaveBeenCalledWith(expect.any(ApiClientError), {
      action: "loadForEventSelection/listPublishedEvents",
      extra: { status: 503 },
    });
  });

  it("409 on the bootstrap and events.list 200: the picker, as before", async () => {
    const published = { id: EVENT_A, name: "Main burn" } as EventSummary;
    const loaded = await loadForEventSelection(
      { kind: "none" },
      async () => {
        throw eventRequired();
      },
      async () => [published],
    );
    expect(loaded).toEqual({ kind: "pick", events: [published], year: 2027 });
    expect(mockLogError).not.toHaveBeenCalled();
  });
});
