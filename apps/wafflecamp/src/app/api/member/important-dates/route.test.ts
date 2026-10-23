import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  backend: "legacy",
  auth: vi.fn(),
  canonical: vi.fn(),
  year: vi.fn(),
  list: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  order: vi.fn(),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => m.backend }));
vi.mock("@/lib/playaos/api-request", () => ({ authenticatePlayaosApi: m.canonical }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: m.auth,
  apiSuccess: (body: unknown) => Response.json(body),
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
}));

import { GET } from "./route";

const request = () => new Request("https://test/api/member/important-dates?year=1999") as NextRequest;
beforeEach(() => {
  vi.resetAllMocks();
  m.backend = "legacy";
  m.from.mockReturnValue({ select: m.select });
  m.select.mockReturnValue({ eq: m.eq });
  m.eq.mockReturnValue({ eq: m.eq, order: m.order });
  m.order.mockResolvedValue({ data: [], error: null });
  m.auth.mockResolvedValue({ user: { id: "member" }, supabase: { from: m.from }, error: null });
  m.year.mockResolvedValue(2027);
  m.list.mockResolvedValue([]);
  m.canonical.mockResolvedValue({ domains: { mobileImportantDates: { getActiveYear: m.year, list: m.list } } });
});
it("uses authenticated visible legacy rows and ignores caller year", async () => {
  m.order.mockResolvedValueOnce({
    data: [{ id: "d", title: "Open", description: null, date: "2026-08-20", end_date: null, category: "camp" }],
    error: null,
  });
  const body = await (await GET(request())).json();
  expect(body.year).toBe(new Date().getFullYear());
  expect(body.dates[0]).toMatchObject({ description: null, endDate: null, category: "camp" });
  expect(m.eq).toHaveBeenCalledWith("is_visible", true);
  expect(m.eq).toHaveBeenCalledWith("year", body.year);
  expect(m.order).toHaveBeenCalledWith("date");
});
it("returns empty successful legacy reads, but propagates lookup errors", async () => {
  expect(await (await GET(request())).json()).toMatchObject({ dates: [] });
  m.order.mockResolvedValueOnce({ data: null, error: new Error("read") });
  expect((await GET(request())).status).toBe(500);
});
it("requires legacy authentication", async () => {
  m.auth.mockResolvedValueOnce({ user: null, error: "Unauthorized" });
  expect((await GET(request())).status).toBe(401);
  expect(m.from).not.toHaveBeenCalled();
});
it("pins canonical dates to server active year without legacy reads", async () => {
  m.backend = "playaos";
  const dates = [{ id: "d", title: "Open", date: "2027-08-20", description: null }];
  m.list.mockResolvedValueOnce(dates);
  expect(await (await GET(request())).json()).toEqual({ year: 2027, dates });
  expect(m.list).toHaveBeenCalledWith({ year: 2027 });
  expect(m.canonical).toHaveBeenCalledWith(expect.any(Request), false, false);
  expect(m.auth).not.toHaveBeenCalled();
  expect(m.from).not.toHaveBeenCalled();
});
it.each([401, 403, 429, 500])("preserves canonical rejection %s without fallback", async (status) => {
  m.backend = "playaos";
  m.list.mockRejectedValueOnce(new ApiClientError(status, "ERROR", "Rejected"));
  expect((await GET(request())).status).toBe(status);
  expect(m.auth).not.toHaveBeenCalled();
});
it("returns canonical auth errors and active-year failures", async () => {
  m.backend = "playaos";
  m.canonical.mockResolvedValueOnce(Response.json({ error: "Unauthorized" }, { status: 401 }));
  expect((await GET(request())).status).toBe(401);
  expect(m.year).not.toHaveBeenCalled();
  m.year.mockRejectedValueOnce(new Error("year lookup failed"));
  expect((await GET(request())).status).toBe(500);
  expect(m.list).not.toHaveBeenCalled();
});
