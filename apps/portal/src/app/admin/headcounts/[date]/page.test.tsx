import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockSelect: vi.fn(),
  mockGetScope: vi.fn(),
  mockRoster: vi.fn(),
  mockDaily: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ title, children }: { title?: string; children?: ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: h.mockGetScope }));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: ({ scope, action }: { scope: { kind: string }; action: string }) => (
    <p>{`unavailable ${scope.kind} ${action}`}</p>
  ),
}));
vi.mock("@playa-os/db", () => ({ getEventDailyHeadcount: h.mockDaily }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.mockSelect } }));
vi.mock("@playa-os/portal-data/queries/event-logistics", () => ({ listHeadcountEventRoster: h.mockRoster }));

const { default: HeadcountDetailPage } = await import("./page");

const EVENT_SCOPE = { kind: "event", year: 2026, event: { id: "event-a", name: "Main Burn" } };

function rosterRow(
  id: string,
  arrivalDate: string | null,
  departureDate: string | null,
  extra: { dietaryRestrictions?: string[] | null; isBuildCrew?: boolean | null } = {},
) {
  return {
    id,
    name: id,
    arrivalDate,
    departureDate,
    buildArrivalDate: null,
    isBuildCrew: extra.isBuildCrew ?? null,
    isStrikeCrew: null,
    dietaryRestrictions: extra.dietaryRestrictions ?? null,
  };
}

function load(date: string) {
  return HeadcountDetailPage({ params: Promise.resolve({ date }) });
}

describe("HeadcountDetailPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "admin" });
    h.mockGetScope.mockResolvedValue(EVENT_SCOPE);
    h.mockDaily.mockResolvedValue([]);
    h.mockRoster.mockResolvedValue([]);
  });

  it("lists the selected event's attendees present on the date, with the event's meal count", async () => {
    h.mockRoster.mockResolvedValue([
      rosterRow("ada", "2026-08-30", "2026-09-02", { dietaryRestrictions: ["vegan"], isBuildCrew: true }),
      rosterRow("bo", "2026-09-01", "2026-09-03"),
      rosterRow("cy", null, "2026-09-03"),
    ]);
    h.mockDaily.mockResolvedValue([
      { dateValue: "2026-08-30", totalPresent: 40 },
      { dateValue: "2026-08-31", totalPresent: 41 },
    ]);

    render(await load("2026-08-31"));

    expect(h.mockRoster).toHaveBeenCalledWith("org-1", "event-a");
    expect(h.mockDaily).toHaveBeenCalledWith("org-1", "event-a");
    expect(h.mockSelect).not.toHaveBeenCalled();
    const present = screen.getByRole("region", { name: "Confirmed present (1)" }).textContent;
    expect(present).toContain("ada");
    expect(present).toContain("Build");
    expect(present).not.toContain("bo");
    expect(screen.getByRole("region", { name: "Travel dates unknown (1)" }).textContent).toContain("cy");
    expect(screen.getByRole("region", { name: "Meals" }).textContent).toContain("41");
    expect(screen.getByRole("region", { name: "Dietary Restrictions" }).textContent).toContain("1 vegan");
    expect(screen.getByRole("link", { name: /Back to Headcounts/ }).getAttribute("href")).toBe(
      "/admin/headcounts?eventId=event-a",
    );
  });

  it("shows the event-required notice for this date and reads nothing", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [] });

    render(await load("2026-08-31"));

    expect(screen.getByText("unavailable event_required /admin/headcounts/2026-08-31")).toBeTruthy();
    expect(h.mockRoster).not.toHaveBeenCalled();
    expect(h.mockSelect).not.toHaveBeenCalled();
  });

  it("404s an annual-path date outside the scope's year", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });

    await expect(load("2025-08-28")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.mockSelect).not.toHaveBeenCalled();
  });

  it("404s a malformed date before resolving any scope", async () => {
    await expect(load("not-a-date")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.mockGetScope).not.toHaveBeenCalled();
  });
});
