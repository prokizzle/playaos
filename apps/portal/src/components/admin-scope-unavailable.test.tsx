import type { ReactNode } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const { notFound } = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next/navigation", () => ({ notFound }));
vi.mock("@playaos/ui-kit", () => ({ Card: ({ children }: { children?: ReactNode }) => <div>{children}</div> }));
vi.mock("./event-required-notice", () => ({
  EventRequiredNotice: ({ year, action }: { year: number; action: string }) => (
    <p>
      choose {year} at {action}
    </p>
  ),
}));

import { AdminScopeUnavailable } from "./admin-scope-unavailable";

describe("AdminScopeUnavailable", () => {
  it("404s an explicit event the admin cannot use", () => {
    expect(() =>
      AdminScopeUnavailable({ scope: { kind: "event_not_found" }, action: "/admin/tasks", feature: "tasks" }),
    ).toThrow("NEXT_NOT_FOUND");
  });

  it("asks the admin to choose when the year has several events", () => {
    const html = renderToStaticMarkup(
      <AdminScopeUnavailable
        scope={{ kind: "event_required", year: 2026, candidates: [] }}
        action="/admin/tasks"
        feature="tasks"
      />,
    );
    expect(html).toContain("choose 2026 at /admin/tasks");
  });

  it.each([
    ["no_active_year", "No active camp year — set one in Bookkeeping to enable tasks."],
    ["invalid_active_year", "No active camp year — set one in Bookkeeping to enable tasks."],
    ["undated_event", "This event has no dates or camp year — set its dates to enable tasks."],
  ] as const)("explains a missing year (%s)", (reason, text) => {
    const html = renderToStaticMarkup(
      <AdminScopeUnavailable scope={{ kind: "year_required", reason }} action="/admin/tasks" feature="tasks" />,
    );
    expect(html).toContain(text);
  });
});
