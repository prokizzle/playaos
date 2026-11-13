import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockBackend, requestHeaders } = vi.hoisted(() => ({
  mockBackend: vi.fn(() => "playaos"),
  requestHeaders: new Map<string, string>(),
}));

vi.mock("./flag", () => ({ globalBackend: mockBackend }));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => requestHeaders.get(name) ?? null }),
}));

import { EVENT_SELECTION_HEADER } from "./event-selection";
import { getEventSelection } from "./event-selection-server";

const EVENT_A = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  requestHeaders.clear();
  mockBackend.mockReturnValue("playaos");
});

describe("getEventSelection", () => {
  it("reads the selection the PlayaOS proxy forwarded", async () => {
    requestHeaders.set(EVENT_SELECTION_HEADER, `link:${EVENT_A}:2031`);
    await expect(getEventSelection()).resolves.toEqual({
      kind: "event",
      eventId: EVENT_A,
      source: "link",
      year: 2031,
    });
  });

  // Only the PlayaOS proxy writes (and first strips) this header. The legacy proxy forwards request
  // headers as sent, so there a value can only come from the client. The legacy backend has no events:
  // its shell, gates and writes stay on the calendar year (#2509 review round 3).
  it("has no selected event on the legacy backend, whatever header the client sent", async () => {
    mockBackend.mockReturnValue("legacy");
    requestHeaders.set(EVENT_SELECTION_HEADER, `link:${EVENT_A}`);
    await expect(getEventSelection()).resolves.toEqual({ kind: "none" });
    requestHeaders.set(EVENT_SELECTION_HEADER, "invalid");
    await expect(getEventSelection()).resolves.toEqual({ kind: "none" });
  });
});
