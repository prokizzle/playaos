import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedAdminRequest: (...a: unknown[]) => auth.fn(...a),
}));

const tokens = vi.hoisted(() => ({ create: vi.fn(), get: vi.fn() }));
vi.mock("@playa-os/portal-data/scheduling/tokens", () => ({
  createBookingToken: (...a: unknown[]) => tokens.create(...a),
  getBookingToken: (...a: unknown[]) => tokens.get(...a),
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

// The archived-event check (ADR-132); writable unless a test says not.
const TX = vi.hoisted(() => ({ tx: "token-write" }));
const eventCheck = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("../../../../lib/application-event-writable", () => ({
  withWritableApplicationEvent: async (orgId: string, id: string, write: (tx: unknown) => Promise<unknown>) => {
    await eventCheck.fn(orgId, id);
    return write(TX);
  },
}));

import { embedAdminBookingTokens } from "../booking-tokens";

const APP = "11111111-1111-4111-8111-111111111111";
const LINK = "22222222-2222-4222-8222-222222222222";

function post(body: unknown) {
  return embedAdminBookingTokens.request("/", {
    method: "POST",
    headers: { "Content-Type": "application/json", authorization: "Bearer t" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.fn.mockResolvedValue({ error: null, orgId: "org-1" });
  eventCheck.fn.mockResolvedValue(undefined);
  tokens.create.mockResolvedValue({ id: "t-1", token: "abc" });
});

describe("POST /admin/booking-tokens (playa-0i3qp.11.2.39)", () => {
  it("creates the token inside the application's event-writable transaction", async () => {
    const res = await post({ applicationId: APP, bookingLinkId: LINK });
    expect(res.status).toBe(201);
    expect(eventCheck.fn).toHaveBeenCalledWith("org-1", APP);
    expect(tokens.create).toHaveBeenCalledWith(TX, "org-1", { applicationId: APP, bookingLinkId: LINK });
  });

  it("refuses an archived event with 403 event_read_only", async () => {
    eventCheck.fn.mockRejectedValueOnce(new EventReadOnlyError());
    const res = await post({ applicationId: APP, bookingLinkId: LINK });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "This event is archived and read-only", code: "event_read_only" });
    expect(tokens.create).not.toHaveBeenCalled();
  });

  it("still maps a missing link to 404", async () => {
    tokens.create.mockRejectedValueOnce(new Error("Booking link not found"));
    expect((await post({ applicationId: APP, bookingLinkId: LINK })).status).toBe(404);
  });
});
