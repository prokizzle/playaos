import { createClient } from "@playaos/api-client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("./session", () => ({ getSession: session }));
vi.mock("@/lib/playaos/session", () => ({ getSession: session }));
vi.mock("@/lib/cache", () => ({
  invalidate: { adminSettings: vi.fn(), adminAnnouncements: vi.fn(), adminAudit: vi.fn() },
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
import { readAdminApplicationAudit, readAdminSettings, readAdminShifts } from "./admin-operations";
import { updateOrg } from "@/app/admin/settings/actions";
import { sendAnnouncement } from "@/app/admin/announcements/actions";
const requests: { url: string; init?: RequestInit }[] = [];
let reply: (url: string, init?: RequestInit) => Response;
beforeEach(() => {
  requests.length = 0;
  reply = (url) =>
    url.endsWith("/org")
      ? Response.json({ id: "camp", configuredActiveCampYear: 2027 })
      : Response.json({ data: [], nextCursor: null });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, init });
      return reply(url, init);
    }),
  );
  session.mockReset().mockResolvedValue({
    claims: { orgId: "camp", profileId: "admin-profile" },
    client: createClient({ baseUrl: "https://api.test", apiKey: "pk_test" }).withMember("admin-token"),
  });
});
afterEach(() => vi.unstubAllGlobals());
function settings() {
  const form = new FormData();
  form.set("name", "Camp");
  form.set("tagline", "");
  form.set("description", "");
  form.set("logoUrl", "");
  return form;
}
function announcement(dry = false) {
  const form = new FormData();
  form.set("subject", "News");
  form.set("body", "Message");
  if (dry) form.set("dryRun", "on");
  return form;
}
it("uses admin-bound configured-year shift projection without private roster reads", async () => {
  await readAdminShifts();
  expect(requests.map(({ url }) => url)).toEqual([
    "https://api.test/api/v1/org",
    "https://api.test/api/v1/shifts/admin?year=2027",
  ]);
  expect(requests.every(({ init }) => new Headers(init?.headers).get("X-PlayaOS-Member-Token") === "admin-token")).toBe(
    true,
  );
});
it("binds settings to v1 and preserves explicit nullable clears", async () => {
  reply = (url) =>
    Response.json(
      url.endsWith("/org") && requests.at(-1)?.init?.method !== "PATCH" ? { id: "camp" } : { orgId: "camp" },
    );
  expect(await updateOrg({ ok: false, reason: "" }, settings())).toEqual({ ok: true });
  const write = requests.find(({ init }) => init?.method === "PATCH");
  expect(write?.url).toBe("https://api.test/api/v1/org");
  expect(JSON.parse(String(write?.init?.body))).toEqual({
    name: "Camp",
    tagline: null,
    description: null,
    logoUrl: null,
  });
  expect(new Headers(write?.init?.headers).get("X-PlayaOS-Member-Token")).toBe("admin-token");
});
it("guards every mutation independently and reports denied reads honestly", async () => {
  session.mockResolvedValue(null);
  expect((await updateOrg({ ok: false, reason: "" }, settings())).ok).toBe(false);
  expect((await sendAnnouncement({ status: "idle" }, announcement())).status).toBe("error");
  await expect(readAdminSettings()).rejects.toThrow("administrator");
  expect(requests).toHaveLength(0);
  expect(session).toHaveBeenCalledTimes(3);
});
it("keeps announcement dry-run and failed delivery distinct on the bound v1 endpoint", async () => {
  reply = (url) =>
    Response.json(
      url.endsWith("/org")
        ? { id: "camp" }
        : { sent: 0, recipients: [{ name: "Member", email: "member@example.test" }] },
    );
  const dry = await sendAnnouncement({ status: "idle" }, announcement(true));
  expect(dry).toMatchObject({ status: "success", dryRun: true, sent: 0 });
  const failed = await sendAnnouncement({ status: "idle" }, announcement());
  expect(failed).toEqual({ status: "partial", sent: 0, total: 1 });
  const writes = requests.filter(({ init }) => init?.method === "POST");
  expect(writes.every(({ url }) => url === "https://api.test/api/v1/announcements/send")).toBe(true);
  expect(writes.every(({ init }) => new Headers(init?.headers).get("X-PlayaOS-Member-Token") === "admin-token")).toBe(
    true,
  );
});
it("never converts upstream or partial audit failures into an empty success", async () => {
  reply = (url) =>
    url.endsWith("/org")
      ? Response.json({ id: "camp", configuredActiveCampYear: 2027 })
      : Response.json({ error: "Outage" }, { status: 503 });
  await expect(readAdminShifts()).rejects.toThrow();
  await expect(readAdminApplicationAudit()).rejects.toThrow();
  await expect(readAdminSettings()).resolves.toMatchObject({ id: "camp" });
});
it("fails closed before year-wide listing when active configuration is unavailable", async () => {
  reply = () => Response.json({ id: "camp", activeCampYear: 2026, configuredActiveCampYear: null });
  await expect(readAdminShifts()).rejects.toThrow("year");
  expect(requests.every(({ url }) => url.endsWith("/org"))).toBe(true);
});

it("propagates a history outage after a successful current-year application list", async () => {
  reply = (url) => {
    if (url.endsWith("/org")) return Response.json({ id: "camp", configuredActiveCampYear: 2027 });
    if (url.includes("/activity")) return Response.json({ error: "Audit unavailable" }, { status: 503 });
    return Response.json({
      data: [{ id: "application", orgId: "camp", year: 2027, userId: "member", firstName: "Member", lastName: null }],
      nextCursor: null,
    });
  };
  await expect(readAdminApplicationAudit()).rejects.toThrow();
  expect(requests.some(({ url }) => url.endsWith("/admin/applications/application/activity"))).toBe(true);
});

it("does not offer a blind retry after an ambiguous announcement dispatch failure", async () => {
  reply = (url) =>
    url.endsWith("/org")
      ? Response.json({ id: "camp" })
      : Response.json({ error: "Timeout after dispatch" }, { status: 503 });
  expect(await sendAnnouncement({ status: "idle" }, announcement())).toEqual({ status: "unconfirmed" });
  expect((await sendAnnouncement({ status: "idle" }, announcement(true))).status).toBe("error");
});
it("returns a draft camp-year event's rows the API resolved the year to, and rejects mixed events", async () => {
  const shiftRow = { id: "s", orgId: "camp", year: 2027, eventId: "draft-2027" };
  const rows = (data: unknown[]) => (url: string) =>
    url.endsWith("/org")
      ? Response.json({ id: "camp", configuredActiveCampYear: 2027 })
      : Response.json({ data, nextCursor: null });
  reply = rows([shiftRow]);
  expect(await readAdminShifts()).toEqual([shiftRow]);
  expect(requests.at(-1)?.url).toBe("https://api.test/api/v1/shifts/admin?year=2027");
  expect(requests.some(({ url }) => url.includes("/events"))).toBe(false);
  reply = rows([shiftRow, { ...shiftRow, id: "t", eventId: "other" }]);
  await expect(readAdminShifts()).rejects.toThrow("more than one camp event");
});
