import type { ReactNode } from "react";

import { ForbiddenError } from "@playa-os/portal-infra/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetScope, mockLoadReport } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockLoadReport: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: mockGetScope }));
vi.mock("./meal-rows", () => ({ BUILD_WEEK_DAYS: 5, STRIKE_DAYS: 7, loadMealReport: mockLoadReport }));
vi.mock("@/components/event-required-notice", () => ({
  EventRequiredNotice: (props: { year: number; action: string }) => ({
    props: { children: `EventRequiredNotice ${props.year} ${props.action}` },
  }),
}));
vi.mock("@playaos/ui-kit", () => ({ Card: ({ children }: { children?: ReactNode }) => children ?? null }));

const { default: MealsReportPage } = await import("./page");

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") return collectText((node as { props?: { children?: unknown } }).props?.children);
  return "";
}

async function render(node: unknown): Promise<unknown> {
  if (node == null || typeof node !== "object") return node;
  if (Array.isArray(node)) return Promise.all(node.map(render));
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (typeof el.type === "function") return render(await (el.type as (p: unknown) => unknown)(el.props ?? {}));
  if (!el.props) return node;
  return { ...el, props: { ...el.props, children: await render(el.props.children) } };
}

async function renderPage(): Promise<string> {
  return collectText(await render(await MealsReportPage()));
}

const admin = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const eventA = { id: "event-a", name: "Burn 2030", slug: "burn-2030", startDate: "2030-08-25", endDate: "2030-09-02" };
const eventScope = { kind: "event", event: eventA, year: 2030 };

function day(dateValue: string, totalPresent: number) {
  return { dateValue, totalPresent, vegans: 0, vegetarians: 0, glutenFree: 0 };
}

describe("admin meals report scope (ADR-132)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue(admin);
  });

  it("renders EventRequiredNotice for an ambiguous year without loading rows", async () => {
    mockGetScope.mockResolvedValue({ kind: "event_required", year: 2030, candidates: [] });
    expect(await renderPage()).toContain("EventRequiredNotice 2030 /admin/reports/meals");
    expect(mockGetScope).toHaveBeenCalledWith(admin, "manage");
    expect(mockLoadReport).not.toHaveBeenCalled();
  });

  it("404s an unknown ?eventId=", async () => {
    mockGetScope.mockResolvedValue({ kind: "event_not_found" });
    await expect(renderPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockLoadReport).not.toHaveBeenCalled();
  });

  it("says no active camp year instead of reading the clock", async () => {
    mockGetScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });
    expect(await renderPage()).toContain("No active camp year");
    expect(mockLoadReport).not.toHaveBeenCalled();
  });

  it("loads the selected event and buckets its days from the event dates (-5/+7)", async () => {
    mockGetScope.mockResolvedValue(eventScope);
    mockLoadReport.mockResolvedValue({
      status: "ready",
      burn: { start: eventA.startDate, end: eventA.endDate },
      // build 08-20..08-24, burn 08-25..09-02, strike 09-03..09-09; 08-19 and 09-10 fall outside.
      days: [
        day("2030-08-19", 99),
        day("2030-08-20", 3),
        day("2030-08-25", 10),
        day("2030-09-09", 4),
        day("2030-09-10", 99),
      ],
    });

    const text = await renderPage();

    expect(mockLoadReport).toHaveBeenCalledWith("org-1", eventScope);
    expect(text).toContain("Burn 2030");
    // Breakfasts: build 3 + burn 10 + strike 4. Lunches skip the burn: 3 + 4. Out-of-window days are dropped.
    expect(text).toContain("17");
    expect(text).not.toContain("99");
  });

  it("loads the annual path with the scope year", async () => {
    const annual = { kind: "annual", year: 2029 };
    mockGetScope.mockResolvedValue(annual);
    mockLoadReport.mockResolvedValue({ status: "ready", burn: { start: "2029-08-26", end: "2029-09-03" }, days: [] });

    const text = await renderPage();

    expect(mockLoadReport).toHaveBeenCalledWith("org-1", annual);
    expect(text).toContain("2029");
    expect(text).toContain("No attendance data for this phase");
  });

  it("asks for event dates when the event has no start date", async () => {
    mockGetScope.mockResolvedValue(eventScope);
    mockLoadReport.mockResolvedValue({ status: "undated_event" });
    expect(await renderPage()).toContain("set its dates");
  });

  it("scopes an admin delegate as an organizer once requireAdminContext admitted them", async () => {
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "delegate-1", role: "member" });
    mockGetScope.mockResolvedValue({ kind: "event_required", year: 2030, candidates: [] });

    await renderPage();

    expect(mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "delegate-1", role: "admin" }, "manage");
  });

  it("rejects a caller requireAdminContext refuses before resolving any scope", async () => {
    mockRequireAdminContext.mockRejectedValue(new ForbiddenError("Admin access required"));
    await expect(MealsReportPage()).rejects.toBeInstanceOf(ForbiddenError);
    expect(mockGetScope).not.toHaveBeenCalled();
    expect(mockLoadReport).not.toHaveBeenCalled();
  });
});
