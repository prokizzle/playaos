import * as Sentry from "@sentry/nextjs";
import { createClient } from "@playaos/api-client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("./session", () => ({ getSession: session }));
import { readAdminDashboard } from "./admin-dashboard";
const requests: { url: string; init?: RequestInit }[] = [];
let respond: (url: string) => Response;
beforeEach(() => {
  vi.mocked(Sentry.captureException).mockClear();
  requests.length = 0;
  respond = (url) => {
    if (url.endsWith("/org")) return Response.json({ id: "camp", configuredActiveCampYear: 2031 });
    if (url.includes("/members?")) return Response.json({ data: [], total: 7, nextCursor: null });
    if (url.includes("/shifts/admin")) return Response.json({ data: [], nextCursor: null });
    return Response.json({
      data: [{ id: "application", orgId: "camp", year: 2031, status: "pending" }],
      nextCursor: null,
    });
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      requests.push({ url, init });
      return respond(url);
    }),
  );
  session.mockReset().mockResolvedValue({
    claims: { profileId: "admin-profile", orgId: "camp" },
    client: createClient({ baseUrl: "https://api.test", apiKey: "pk_test" }).withMember("verified-admin"),
  });
});
afterEach(() => vi.unstubAllGlobals());
it("uses configured-year admin projections and a role-filtered authoritative member total", async () => {
  const dashboard = await readAdminDashboard();
  expect(dashboard).toMatchObject({
    year: 2031,
    memberCount: 7,
    applications: { pending: 1, total: 1 },
    shifts: { filled: 0, capacity: 0 },
  });
  const member = requests.find(({ url }) => url.includes("/members?"));
  expect(new URL(member?.url ?? "https://missing.test").searchParams.get("roles")).toBe("member,admin,super_admin");
  expect(new URL(member?.url ?? "https://missing.test").searchParams.get("limit")).toBe("1");
  expect(
    requests
      .filter(({ url }) => url.includes("/admin/applications") || url.includes("/shifts/admin"))
      .every(({ url }) => new URL(url).searchParams.get("year") === "2031"),
  ).toBe(true);
  expect(
    requests.every(({ init }) => new Headers(init?.headers).get("X-PlayaOS-Member-Token") === "verified-admin"),
  ).toBe(true);
});
it.each([403, 503])("keeps a failed section unavailable instead of showing zero (%s)", async (status) => {
  const normal = respond;
  respond = (url) =>
    url.includes("/admin/applications") ? Response.json({ error: "Unavailable" }, { status }) : normal(url);
  const result = await readAdminDashboard();
  expect(result.applications).toBeNull();
  expect(result.memberCount).toBe(7);
  expect(result.shifts).not.toBeNull();
});
it("rejects foreign-org/year rows for the affected sections without hiding other totals", async () => {
  const normal = respond;
  respond = (url) =>
    url.includes("/admin/applications")
      ? Response.json({ data: [{ orgId: "foreign", year: 2031 }], nextCursor: null })
      : url.includes("/shifts/admin")
        ? Response.json({ data: [{ orgId: "camp", year: 2030 }], nextCursor: null })
        : normal(url);
  const result = await readAdminDashboard();
  expect(result.applications).toBeNull();
  expect(result.shifts).toBeNull();
  expect(result.memberCount).toBe(7);
});
it("counts published occupied rows only and preserves unknown and zero capacities", async () => {
  const normal = respond;
  const row = {
    orgId: "camp",
    year: 2031,
    isPublished: true,
    maxSlots: null,
    shiftSignups: [
      { status: "signed_up" },
      { status: "signed_up", canceledAt: "2031-01-01" },
      { status: "signed_up", waitlistedAt: "2031-01-01" },
      { status: "waitlisted" },
    ],
  };
  respond = (url) =>
    url.includes("/shifts/admin")
      ? Response.json({ data: [row, { ...row, isPublished: false, maxSlots: 100 }], nextCursor: null })
      : normal(url);
  expect((await readAdminDashboard()).shifts).toEqual({ filled: 1, capacity: null });
  respond = (url) =>
    url.includes("/shifts/admin") ? Response.json({ data: [{ ...row, maxSlots: 0 }], nextCursor: null }) : normal(url);
  expect((await readAdminDashboard()).shifts).toEqual({ filled: 1, capacity: 0 });
});
it("exhausts list pages before counting and blocks missing configuration", async () => {
  const normal = respond;
  respond = (url) =>
    url.includes("/admin/applications")
      ? Response.json({
          data: [{ orgId: "camp", year: 2031, status: "pending" }],
          nextCursor: new URL(url).searchParams.has("cursor") ? null : "next",
        })
      : normal(url);
  expect((await readAdminDashboard()).applications?.total).toBe(2);
  requests.length = 0;
  respond = () => Response.json({ id: "camp", configuredActiveCampYear: null, activeCampYear: 2026 });
  await expect(readAdminDashboard()).rejects.toThrow("year");
  expect(requests).toHaveLength(1);
});

it.each(["applications", "members", "shifts"] as const)(
  "reports the original rejected %s reason while preserving other section values",
  async (section) => {
    const failure = new Error(`${section} upstream unavailable`);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const failed =
          section === "applications"
            ? url.includes("/admin/applications")
            : section === "members"
              ? url.includes("/members?")
              : url.includes("/shifts/admin");
        if (failed) throw failure;
        return respond(url);
      }),
    );
    const result = await readAdminDashboard();
    expect(Sentry.captureException).toHaveBeenCalledExactlyOnceWith(failure, {
      tags: { kind: "playaos", op: "admin-dashboard", section },
    });
    expect(result.applications).toEqual(section === "applications" ? null : expect.objectContaining({ total: 1 }));
    expect(result.memberCount).toBe(section === "members" ? null : 7);
    expect(result.shifts).toEqual(section === "shifts" ? null : { filled: 0, capacity: 0 });
  },
);
it("reports each rejected section once when all dashboard reads fail", async () => {
  const errors = {
    applications: new Error("applications"),
    members: new Error("members"),
    shifts: new Error("shifts"),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/org")) return respond(url);
      throw url.includes("/members?")
        ? errors.members
        : url.includes("/shifts/admin")
          ? errors.shifts
          : errors.applications;
    }),
  );
  expect(await readAdminDashboard()).toEqual({ year: 2031, applications: null, memberCount: null, shifts: null });
  expect(Sentry.captureException).toHaveBeenCalledTimes(3);
  for (const section of ["applications", "members", "shifts"] as const)
    expect(Sentry.captureException).toHaveBeenCalledWith(errors[section], {
      tags: { kind: "playaos", op: "admin-dashboard", section },
    });
});
it("does not report valid empty sections as failures", async () => {
  const normal = respond;
  respond = (url) =>
    url.includes("/admin/applications") ? Response.json({ data: [], nextCursor: null }) : normal(url);
  expect((await readAdminDashboard()).applications?.total).toBe(0);
  expect(Sentry.captureException).not.toHaveBeenCalled();
});

it("counts a draft camp-year event's rows the API resolved the year to, and rejects mixed events", async () => {
  const normal = respond;
  const row = { orgId: "camp", year: 2031, eventId: "draft-2031", isPublished: true, maxSlots: 2, shiftSignups: [] };
  respond = (url) => (url.includes("/shifts/admin") ? Response.json({ data: [row], nextCursor: null }) : normal(url));
  expect((await readAdminDashboard()).shifts).toEqual({ filled: 0, capacity: 2 });
  const list = new URL(requests.find(({ url }) => url.includes("/shifts/admin"))?.url ?? "https://missing.test");
  expect(list.searchParams.get("eventId")).toBeNull();
  expect(list.searchParams.get("year")).toBe("2031");
  expect(requests.some(({ url }) => url.includes("/events"))).toBe(false);
  respond = (url) =>
    url.includes("/shifts/admin")
      ? Response.json({ data: [row, { ...row, eventId: "event-other" }], nextCursor: null })
      : normal(url);
  expect((await readAdminDashboard()).shifts).toBeNull();
});
it("keeps only the shifts section unavailable when the API reports an ambiguous year", async () => {
  const normal = respond;
  respond = (url) =>
    url.includes("/shifts/admin")
      ? Response.json({ error: "Event required", code: "EVENT_REQUIRED" }, { status: 409 })
      : normal(url);
  const result = await readAdminDashboard();
  expect(result.shifts).toBeNull();
  expect(result.memberCount).toBe(7);
});
