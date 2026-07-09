import { resolveCalendarFeedToken } from "@playa-os/portal-data/calendar/feed-token";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ name: "Camp Foo" }) },
      importantDates: { findMany: vi.fn().mockResolvedValue([]) },
    },
  },
}));
vi.mock("@playa-os/db/schema", () => ({
  importantDates: { orgId: "org_id", isVisible: "is_visible", year: "year", date: "date" },
  organizations: { id: "id" },
}));
vi.mock("@playa-os/portal-data/calendar", () => ({
  buildImportantDatesFeed: vi.fn(() => "BEGIN:VCALENDAR\r\nEND:VCALENDAR"),
}));
vi.mock("@playa-os/portal-data/calendar/feed-token", () => ({ resolveCalendarFeedToken: vi.fn() }));
vi.mock("drizzle-orm", () => ({
  and: vi.fn(),
  asc: vi.fn(),
  eq: vi.fn(),
  gte: vi.fn(),
  isNull: vi.fn(),
  or: vi.fn(),
}));

import { GET } from "./route";

function req(token: string) {
  return GET(new Request(`https://demo.playaos.app/api/calendar/${token}`), {
    params: Promise.resolve({ token }),
  });
}

beforeEach(() => vi.clearAllMocks());

describe("GET /api/calendar/[token]", () => {
  it("returns 404 for an unknown token", async () => {
    vi.mocked(resolveCalendarFeedToken).mockResolvedValueOnce(null);
    const res = await req("cal_bad.ics");
    expect(res.status).toBe(404);
  });

  it("strips the .ics suffix and serves text/calendar for a valid token", async () => {
    vi.mocked(resolveCalendarFeedToken).mockResolvedValueOnce("org-1");
    const res = await req("cal_good.ics");
    expect(resolveCalendarFeedToken).toHaveBeenCalledWith("cal_good");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/calendar; charset=utf-8");
    expect(await res.text()).toContain("BEGIN:VCALENDAR");
  });
});
