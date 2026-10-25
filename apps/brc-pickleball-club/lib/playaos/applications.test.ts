import { afterEach, expect, it, vi } from "vitest";
import { createClient } from "@playaos/api-client";
import type { BrcAdminContext } from "./admin-context";
import { listApplications } from "./applications";
import { getApplication, getApplicationHistory } from "./application";
import { getAnnotations } from "./annotation";

afterEach(() => vi.unstubAllGlobals());
it("uses current member-bound v1 admin projections and annotations without legacy embed or private member reads", async () => {
  const app = {
    id: "application",
    userId: "applicant",
    orgId: "camp",
    year: 2031,
    status: "pending",
    createdAt: null,
    email: "ada@example.test",
    firstName: "Ada",
    lastName: "Lovelace",
  };
  const fetcher = vi.fn(async (url: string, _init?: RequestInit) => {
    void _init;
    const path = new URL(url).pathname;
    const data =
      path === "/api/v1/org"
        ? { id: "camp", configuredActiveCampYear: 2031 }
        : path === "/api/v1/admin/applications"
          ? { data: [app], nextCursor: null }
          : path === "/api/v1/admin/applications/application"
            ? app
            : path === "/api/v1/applications/application/annotations"
              ? { notes: [], tags: [], scores: [] }
              : null;
    if (!data) throw new Error(`Unexpected API route: ${path}`);
    return new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetcher);
  const client = createClient({ baseUrl: "https://api.example.test", apiKey: "camp-key" }).withMember("admin-token");
  const ctx = { claims: { orgId: "camp", profileId: "verified-admin" }, client } as unknown as BrcAdminContext;
  const rows = await listApplications(ctx);
  expect(rows[0].member).toEqual({
    id: "applicant",
    name: "Ada Lovelace",
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.test",
  });
  expect(await getApplication(ctx, "application")).toEqual(app);
  expect(await getAnnotations(ctx, "application")).toEqual({ notes: [], tags: [], scores: [] });
  for (const [url, init] of fetcher.mock.calls) {
    expect(url).toContain("/api/v1/");
    expect(url).not.toContain("/embed/");
    expect(new Headers(init?.headers).get("X-PlayaOS-Member-Token")).toBe("admin-token");
    expect(new URL(url).pathname).not.toMatch(/\/members\//);
  }
});

it("retains inbound/outbound message direction and sender evidence without changing audit events", async () => {
  const activity = vi.fn().mockResolvedValue({
    data: [
      {
        id: "reply",
        type: "message",
        direction: "inbound",
        timestamp: "2026-10-25T01:00:00Z",
        fromEmail: "applicant@example.test",
        subject: "Re: Interview",
        body: "My availability",
        details: { threadId: "thread" },
      },
      {
        id: "invite",
        type: "message",
        direction: "outbound",
        timestamp: "2026-10-24T23:00:00Z",
        fromEmail: "camp@example.test",
        actorName: "Camp Admin",
        subject: "Interview",
        body: "Please join us",
      },
      {
        id: "decision",
        type: "audit",
        action: "status_changed",
        timestamp: "2026-10-24T22:00:00Z",
        actorName: "Camp Admin",
        details: { status: "approved" },
      },
    ],
  });
  const ctx = { client: { admin: { applications: { activity } } } } as unknown as BrcAdminContext;
  const events = await getApplicationHistory(ctx, "application");
  expect(activity).toHaveBeenCalledWith("application");
  expect(events[0]).toMatchObject({
    applicationId: "application",
    type: "message_received",
    actorName: "applicant@example.test",
    metadata: {
      direction: "inbound",
      fromEmail: "applicant@example.test",
      subject: "Re: Interview",
      body: "My availability",
      threadId: "thread",
    },
  });
  expect(events[1]).toMatchObject({
    type: "message_sent",
    actorName: "Camp Admin",
    metadata: { direction: "outbound", fromEmail: "camp@example.test", subject: "Interview", body: "Please join us" },
  });
  expect(events[2]).toMatchObject({ type: "status_change", actorName: "Camp Admin", metadata: { status: "approved" } });
});
it("does not turn unavailable activity into empty history", async () => {
  const activity = vi.fn().mockRejectedValue(new Error("Activity unavailable"));
  const ctx = { client: { admin: { applications: { activity } } } } as unknown as BrcAdminContext;
  await expect(getApplicationHistory(ctx, "application")).rejects.toThrow("Activity unavailable");
});
