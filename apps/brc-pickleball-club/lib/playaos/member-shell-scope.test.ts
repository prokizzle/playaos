import { ApiClientError, type EventSummary } from "@playaos/api-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  captureException: vi.fn(),
}));
vi.mock("next/navigation", () => ({ notFound: h.notFound }));
vi.mock("@sentry/nextjs", () => ({ captureException: h.captureException }));

const { loadForEventSelection } = await import("./member-shell-scope");

const EVENT_A = "55555555-5555-4555-8555-555555555555";

function eventRequired() {
  return new ApiClientError(409, "EVENT_REQUIRED", "Year 2031 matches more than one event", undefined, {
    year: 2031,
    candidates: [{ id: EVENT_A }],
  });
}

const refusedBootstrap = async (): Promise<never> => {
  throw eventRequired();
};

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  h.captureException.mockClear();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  consoleError.mockRestore();
});

// The picker's `events.list` needs `org:read` on the server API key. A refused list is a notice,
// logged with its status, never the error boundary and never an empty picker.
describe("loadForEventSelection when the published events cannot be read", () => {
  it("409 on the bootstrap and a 403 on events.list: an unavailable pick, logged with the status", async () => {
    const list = vi.fn(async (): Promise<never> => {
      throw new ApiClientError(403, "FORBIDDEN", "API key missing required scope: org:read");
    });

    const loaded = await loadForEventSelection({ kind: "none" }, refusedBootstrap, list);

    expect(loaded).toEqual({ kind: "pick", events: "unavailable", year: 2031 });
    expect(consoleError).toHaveBeenCalledWith("[brc][event-picker] events.list failed", { status: 403 });
    expect(h.captureException).toHaveBeenCalledWith(expect.any(ApiClientError), {
      tags: { kind: "playaos", op: "event-picker" },
      extra: { status: 403 },
    });
  });

  it("a remembered event that is gone and a 5xx on events.list: unavailable, no throw", async () => {
    const list = vi.fn(async (): Promise<never> => {
      throw new ApiClientError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
    });
    const gone = async (): Promise<never> => {
      throw new ApiClientError(404, "NOT_FOUND", "Event not found");
    };

    const loaded = await loadForEventSelection({ kind: "event", eventId: EVENT_A, source: "cookie" }, gone, list);

    expect(loaded).toEqual({ kind: "pick", events: "unavailable" });
    expect(consoleError).toHaveBeenCalledWith("[brc][event-picker] events.list failed", { status: 503 });
  });

  it("409 on the bootstrap and events.list 200: the picker, as before", async () => {
    const published = { id: EVENT_A, name: "Main burn" } as EventSummary;

    const loaded = await loadForEventSelection({ kind: "none" }, refusedBootstrap, async () => [published]);

    expect(loaded).toEqual({ kind: "pick", events: [published], year: 2031 });
    expect(consoleError).not.toHaveBeenCalled();
    expect(h.captureException).not.toHaveBeenCalled();
  });
});
