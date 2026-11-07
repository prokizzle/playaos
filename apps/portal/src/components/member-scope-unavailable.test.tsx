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
  EventRequiredNotice: ({
    year,
    action,
    candidates,
  }: {
    year: number;
    action: string;
    candidates: { id: string }[];
  }) => (
    <p>
      choose {year} at {action} from {candidates.map((candidate) => candidate.id).join(",")}
    </p>
  ),
}));

import { MemberScopeUnavailable } from "./member-scope-unavailable";

describe("MemberScopeUnavailable", () => {
  it("404s an explicit event the member cannot use", () => {
    expect(() => MemberScopeUnavailable({ scope: { kind: "event_not_found" }, action: "/member/bikes" })).toThrow(
      "NEXT_NOT_FOUND",
    );
  });

  it("asks the member to choose when the year has several events", () => {
    const html = renderToStaticMarkup(
      <MemberScopeUnavailable
        scope={{
          kind: "event_required",
          year: 2026,
          candidates: [{ id: "event-a", name: "A", slug: "a", startDate: null, endDate: null }],
        }}
        action="/member/bikes"
      />,
    );
    expect(html).toContain("choose 2026 at /member/bikes from event-a");
  });

  it.each(["no_active_year", "invalid_active_year", "undated_event"] as const)(
    "tells the member to check back when no year is set up (%s)",
    (reason) => {
      const html = renderToStaticMarkup(
        <MemberScopeUnavailable scope={{ kind: "year_required", reason }} action="/member/bikes" />,
      );
      expect(html).toContain("Your camp hasn&#x27;t set up this year yet. Check back soon.");
      expect(html).not.toContain("Bookkeeping");
    },
  );
});
