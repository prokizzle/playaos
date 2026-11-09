// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const headersMock = vi.hoisted(() => vi.fn());
const requireOrgContextMock = vi.hoisted(() => vi.fn());
const getOrCreateCalendarFeedTokenMock = vi.hoisted(() => vi.fn());
const orderByMock = vi.hoisted(() => vi.fn());
const whereMock = vi.hoisted(() => vi.fn(() => ({ orderBy: orderByMock })));
const fromMock = vi.hoisted(() => vi.fn(() => ({ where: whereMock })));
const selectMock = vi.hoisted(() => vi.fn(() => ({ from: fromMock })));
const getRequestEventScopeMock = vi.hoisted(() => vi.fn());
const dateScopeConditionMock = vi.hoisted(() => vi.fn(() => "scope-condition"));

vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: { publishedOnly: true } }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: getRequestEventScopeMock }));
vi.mock("@/app/admin/settings/dates/dates-scope", () => ({ dateScopeCondition: dateScopeConditionMock }));
vi.mock("@/components/member-scope-unavailable", () => ({
  MemberScopeUnavailable: ({ scope }: { scope: { kind: string } }) => <p>unavailable:{scope.kind}</p>,
}));

const EVENT_SCOPE = { kind: "event", event: { id: "evt-a", name: "Burn 2026" }, year: 2026 };

vi.mock("next/headers", () => ({
  headers: headersMock,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: selectMock,
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  importantDates: {
    id: "id",
    title: "title",
    description: "description",
    date: "date",
    endDate: "end_date",
    category: "category",
    year: "year",
    orgId: "org_id",
    isVisible: "is_visible",
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: requireOrgContextMock,
}));

vi.mock("@playa-os/portal-data/calendar/feed-token", () => ({
  getOrCreateCalendarFeedToken: getOrCreateCalendarFeedTokenMock,
}));

vi.mock("@playaos/ui-kit", () => ({
  Card: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
}));

vi.mock("drizzle-orm", () => ({
  and: vi.fn(),
  asc: vi.fn(),
  eq: vi.fn(),
  isNull: vi.fn(),
  or: vi.fn(),
}));

import MemberImportantDatesPage from "./page";

beforeEach(() => {
  vi.clearAllMocks();
  requireOrgContextMock.mockResolvedValue({ orgId: "org-1", profileId: "member-1", role: "member" });
  getRequestEventScopeMock.mockReset().mockResolvedValue(EVENT_SCOPE);
  getOrCreateCalendarFeedTokenMock.mockResolvedValue("cal_feedtoken");
  orderByMock.mockReturnValue([]);
});

describe("MemberImportantDatesPage scope", () => {
  beforeEach(() => {
    headersMock.mockResolvedValue(new Headers([["host", "camp.playaos.app"]]));
  });

  it("reads the request event's dates and names the event", async () => {
    render(await MemberImportantDatesPage());

    expect(getRequestEventScopeMock).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "member-1", role: "member" },
      "read_member_event",
      { publishedOnly: true },
    );
    expect(dateScopeConditionMock).toHaveBeenCalledWith("org-1", EVENT_SCOPE);
    expect(screen.getByText(/Key dates and deadlines for Burn 2026/)).toBeInTheDocument();
  });

  it("names the year on the annual path", async () => {
    getRequestEventScopeMock.mockResolvedValue({ kind: "annual", year: 2025 });

    render(await MemberImportantDatesPage());

    expect(dateScopeConditionMock).toHaveBeenCalledWith("org-1", { kind: "annual", year: 2025 });
    expect(screen.getByText(/Key dates and deadlines for 2025/)).toBeInTheDocument();
  });

  it("asks for an event instead of reading dates when the year is ambiguous", async () => {
    getRequestEventScopeMock.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [] });

    render(await MemberImportantDatesPage());

    expect(screen.getByText("unavailable:event_required")).toBeInTheDocument();
    expect(selectMock).not.toHaveBeenCalled();
    expect(getOrCreateCalendarFeedTokenMock).not.toHaveBeenCalled();
  });
});

describe("MemberImportantDatesPage", () => {
  it("builds subscription links from x-forwarded-host and the org calendar token", async () => {
    headersMock.mockResolvedValue(
      new Headers([
        ["host", "internal.vercel.app"],
        ["x-forwarded-host", "camp.playaos.app"],
      ]),
    );

    render(await MemberImportantDatesPage());

    expect(getOrCreateCalendarFeedTokenMock).toHaveBeenCalledWith("org-1");
    expect(screen.getByRole("link", { name: /subscribe/i })).toHaveAttribute(
      "href",
      "webcal://camp.playaos.app/api/calendar/cal_feedtoken.ics",
    );
    const downloadLink = screen.getByRole("link", { name: /download \.ics/i });
    expect(downloadLink).toHaveAttribute("href", "https://camp.playaos.app/api/calendar/cal_feedtoken.ics");
    expect(downloadLink).toHaveAttribute("download");
  });

  it("falls back to the host header when x-forwarded-host is absent", async () => {
    headersMock.mockResolvedValue(new Headers([["host", "camp.playaos.app"]]));

    render(await MemberImportantDatesPage());

    expect(screen.getByRole("link", { name: /subscribe/i })).toHaveAttribute(
      "href",
      "webcal://camp.playaos.app/api/calendar/cal_feedtoken.ics",
    );
  });

  it("does not render calendar controls when the request host is unavailable", async () => {
    headersMock.mockResolvedValue(new Headers());

    render(await MemberImportantDatesPage());

    expect(screen.queryByRole("link", { name: /subscribe/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /download \.ics/i })).not.toBeInTheDocument();
  });
});
