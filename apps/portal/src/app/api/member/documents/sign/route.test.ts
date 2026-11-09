import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  apiError: vi.fn(
    (msg: string, status: number) =>
      new Response(JSON.stringify({ error: msg }), { status, headers: { "content-type": "application/json" } }),
  ),
  apiSuccess: vi.fn(
    (body: unknown, status: number) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  ),
  getAuthenticatedUser: vi.fn(),
}));

const mocks = vi.hoisted(() => ({
  getMemberApiEventScope: vi.fn(),
  isRefusedForArchivedEvent: vi.fn(),
  signMemberDocument: vi.fn(),
}));

vi.mock("@/lib/member-api-scope", () => ({
  getMemberApiEventScope: (...a: unknown[]) => mocks.getMemberApiEventScope(...a),
  isRefusedForArchivedEvent: (...a: unknown[]) => mocks.isRefusedForArchivedEvent(...a),
}));
vi.mock("@playa-os/portal-data/documents/member-signing", () => ({
  signMemberDocument: (...a: unknown[]) => mocks.signMemberDocument(...a),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import type { NextRequest } from "next/server";

import { getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { POST } from "./route";

const EVENT_A = "00000000-0000-4000-8000-0000000000aa";

function makeRequest(body: unknown = { documentId: "doc-1" }) {
  return new Request("https://test.playaos.app/api/member/documents/sign", {
    method: "POST",
    headers: {
      authorization: "Bearer good",
      "content-type": "application/json",
      "x-forwarded-for": "1.2.3.4, 5.6.7.8",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function authAs(role = "member") {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: { id: "user-1", orgId: "org-1", email: "m@example.com", role },
    error: null,
  } as never);
}

describe("POST /api/member/documents/sign", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authAs();
    mocks.getMemberApiEventScope.mockReset().mockResolvedValue({ kind: "annual", year: 2026 });
    mocks.isRefusedForArchivedEvent.mockReset().mockResolvedValue(false);
    mocks.signMemberDocument.mockReset().mockResolvedValue({ ok: true, value: { id: "sig-1" } });
  });

  it("returns 401 without signing when unauthenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: null, error: "Unauthorized", status: 401 } as never);
    const res = await POST(makeRequest());
    expect(res.status).toBe(401);
    expect(mocks.signMemberDocument).not.toHaveBeenCalled();
  });

  it("returns 400 when documentId is missing", async () => {
    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
    expect(mocks.getMemberApiEventScope).not.toHaveBeenCalled();
    expect(mocks.signMemberDocument).not.toHaveBeenCalled();
  });

  it("returns 409 EVENT_REQUIRED when the configured year has several events, signing nothing", async () => {
    mocks.getMemberApiEventScope.mockResolvedValue({
      kind: "event_required",
      year: 2026,
      candidates: [{ id: EVENT_A }, { id: "evt-b" }],
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).toContain("EVENT_REQUIRED");
    expect(mocks.signMemberDocument).not.toHaveBeenCalled();
  });

  it("returns 404 when the requested event is not found", async () => {
    mocks.getMemberApiEventScope.mockResolvedValue({ kind: "event_not_found" });
    const res = await POST(makeRequest());
    expect(res.status).toBe(404);
    expect(mocks.signMemberDocument).not.toHaveBeenCalled();
  });

  it("returns 403 EVENT_READ_ONLY, not 404, when the scope was refused for an archived event (#2358 review)", async () => {
    const scope = { kind: "event_not_found" };
    mocks.getMemberApiEventScope.mockResolvedValue(scope);
    mocks.isRefusedForArchivedEvent.mockResolvedValue(true);
    const res = await POST(makeRequest());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: EventReadOnlyError.MESSAGE, code: "EVENT_READ_ONLY" });
    expect(mocks.isRefusedForArchivedEvent).toHaveBeenCalledWith(expect.objectContaining({ id: "user-1" }), scope);
    expect(mocks.signMemberDocument).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("does not ask about an archived event when the scope resolved", async () => {
    await POST(makeRequest());
    expect(mocks.isRefusedForArchivedEvent).not.toHaveBeenCalled();
  });

  it("signs for the request's event: renderedEventId is event A", async () => {
    mocks.getMemberApiEventScope.mockResolvedValue({ kind: "event", event: { id: EVENT_A, year: 2026 } });
    const res = await POST(makeRequest());
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, signatureId: "sig-1" });
    expect(mocks.signMemberDocument).toHaveBeenCalledWith({
      orgId: "org-1",
      profileId: "user-1",
      email: "m@example.com",
      documentId: "doc-1",
      ipAddress: "1.2.3.4",
      admin: false,
      renderedEventId: EVENT_A,
    });
  });

  it("signs on the annual path with renderedEventId null", async () => {
    await POST(makeRequest());
    expect(mocks.signMemberDocument).toHaveBeenCalledWith(expect.objectContaining({ renderedEventId: null }));
  });

  it("passes admin: true for an admin role", async () => {
    authAs("admin");
    await POST(makeRequest());
    expect(mocks.signMemberDocument).toHaveBeenCalledWith(expect.objectContaining({ admin: true }));
  });

  it.each([
    ["not_found", 404, "Document not found"],
    ["internal", 500, "Failed to sign document"],
  ])("maps a %s refusal to %i", async (code, status, error) => {
    mocks.signMemberDocument.mockResolvedValue({ ok: false, code, error: "x" });
    const res = await POST(makeRequest());
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error });
  });

  it.each(["Document is already signed", "The application changed while the document was being signed. Try again."])(
    "returns the helper's conflict message as 409: %s",
    async (error) => {
      mocks.signMemberDocument.mockResolvedValue({ ok: false, code: "conflict", error });
      const res = await POST(makeRequest());
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error });
    },
  );

  it("returns 400 with the message when the member has no application to the event", async () => {
    mocks.getMemberApiEventScope.mockResolvedValue({ kind: "event", event: { id: EVENT_A, year: 2026 } });
    mocks.signMemberDocument.mockResolvedValue({
      ok: false,
      code: "validation",
      error: "Apply to this event before signing its waiver",
    });
    const res = await POST(makeRequest());
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Apply to this event before signing its waiver" });
  });

  it("returns 403 EVENT_READ_ONLY when the event is archived, without logging an error", async () => {
    mocks.signMemberDocument.mockRejectedValue(new EventReadOnlyError());
    const res = await POST(makeRequest());
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns 500 and logs an unexpected error", async () => {
    mocks.signMemberDocument.mockRejectedValue(new Error("boom"));
    const res = await POST(makeRequest());
    expect(res.status).toBe(500);
    expect(logError).toHaveBeenCalled();
  });
});
