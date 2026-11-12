// @vitest-environment jsdom
import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
  requireOrgContext: vi.fn(),
  resolveEventScope: vi.fn(),
  getEventCampYear: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: mocks.requireOrgContext }));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: mocks.resolveEventScope,
  getEventCampYear: mocks.getEventCampYear,
}));
vi.mock("@playaos/ui-kit", () => ({
  Card: ({ title, children }: { title?: string; children?: ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

import BikeInterestPage from "./page";

const EVENT_ID = "7b0c3f1e-2d4a-4c8b-9e6f-1a2b3c4d5e6f";
const YEAR_EVENT_ID = "0d9e8f7a-6b5c-4d3e-8f2a-1b0c9d8e7f6a";
const YEAR_EVENT = { id: YEAR_EVENT_ID, startDate: "2026-08-25" };

const page = (query: Record<string, string | string[]>) => BikeInterestPage({ searchParams: Promise.resolve(query) });

async function landing(query: Record<string, string | string[]>) {
  await expect(page(query)).rejects.toThrow(/^redirect:/);
  return mocks.redirect.mock.calls.at(-1)?.[0];
}

/** Renders the notice and checks it offers only the plain profile link: no form, no scope in the URL. */
async function notice(query: Record<string, string | string[]>) {
  const { container } = render(await page(query));
  expect(mocks.redirect).not.toHaveBeenCalled();
  expect(container.querySelector("form, input, select, textarea, button")).toBeNull();
  expect(screen.getByRole("link").getAttribute("href")).toBe("/member/profile");
  return container.textContent ?? "";
}

beforeEach(() => {
  mocks.redirect.mockClear();
  mocks.requireOrgContext.mockReset().mockResolvedValue({ orgId: "org-1" });
  mocks.resolveEventScope.mockReset().mockResolvedValue({ status: "annual", year: 2026 });
  mocks.getEventCampYear.mockReset().mockResolvedValue(2026);
});

/** The bike-interest nudge email links here on every camp origin (playa-0i3qp.11.108). */
describe("/member/bike-interest", () => {
  it("sends an event nudge to its event alone, without resolving the year", async () => {
    expect(await landing({ eventId: EVENT_ID, year: "2026" })).toBe(`/member/profile?eventId=${EVENT_ID}#bike-rental`);
    expect(mocks.resolveEventScope).not.toHaveBeenCalled();
  });

  it("sends a year-only nudge to the year's sole event when it belongs to that camp year", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event: YEAR_EVENT });
    expect(await landing({ year: "2026" })).toBe(`/member/profile?eventId=${YEAR_EVENT_ID}#bike-rental`);
    expect(mocks.resolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: 2026 });
    expect(mocks.getEventCampYear).toHaveBeenCalledWith("org-1", YEAR_EVENT);
  });

  it("shows the notice when the year's sole event belongs to another camp year", async () => {
    // An event starting in 2028 that belongs to camp year 2027 must not be selected for a 2028 nudge.
    mocks.resolveEventScope.mockResolvedValue({
      status: "event",
      event: { id: YEAR_EVENT_ID, startDate: "2028-01-05" },
    });
    mocks.getEventCampYear.mockResolvedValue(2027);
    expect(await notice({ year: "2028" })).toContain("This link is for 2028");
  });

  it.each([
    ["an event-less year", { status: "annual", year: 2026 }],
    ["a year with several events", { status: "event_required", year: 2026, candidates: [] }],
    ["an out-of-range year", { status: "invalid_year", year: 2026 }],
  ])("shows the notice for %s", async (_label, resolution) => {
    mocks.resolveEventScope.mockResolvedValue(resolution);
    expect(await notice({ year: "2026" })).toContain("This link is for 2026");
    expect(mocks.getEventCampYear).not.toHaveBeenCalled();
  });

  it("shows the notice, reading nothing, for a link with no valid eventId or year", async () => {
    expect(await notice({ eventId: "not-an-id", year: "26" })).toContain("does not name a camp year");
    expect(mocks.requireOrgContext).not.toHaveBeenCalled();
    expect(mocks.resolveEventScope).not.toHaveBeenCalled();
  });

  it("drops a repeated eventId and every other parameter", async () => {
    expect(await notice({ eventId: [EVENT_ID, EVENT_ID], next: "https://evil.example" })).toContain(
      "does not name a camp year",
    );
  });
});
