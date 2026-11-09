// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  scope: vi.fn(),
  profile: vi.fn(),
  rows: vi.fn(),
  condition: vi.fn(() => "scope-condition"),
}));

vi.mock("next/headers", () => ({ headers: vi.fn().mockResolvedValue(new Headers([["host", "camp.playaos.app"]])) }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: mocks.context }));
vi.mock("@playa-os/portal-data/applications/application-scope", () => ({
  applicationScopeCondition: mocks.condition,
}));
vi.mock("@playa-os/db/client", () => {
  const chain = {
    from: () => chain,
    leftJoin: () => chain,
    where: () => chain,
    orderBy: () => mocks.rows(),
  };
  return { dbAdmin: { query: { profiles: { findFirst: mocks.profile } }, select: () => chain } };
});
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: { publishedOnly: true } }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: mocks.scope }));
vi.mock("@/lib/request-origin", () => ({ buildPortalRequestUrl: (_h: Headers, path: string) => `https://x${path}` }));
vi.mock("@/components/member-scope-unavailable", () => ({
  MemberScopeUnavailable: ({ scope }: { scope: { kind: string } }) => <p>unavailable:{scope.kind}</p>,
}));
vi.mock("./copy-link-button", () => ({ CopyLinkButton: () => null }));

import MemberReferralsPage from "./page";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.context.mockResolvedValue({ orgId: "org-1", profileId: "member-1", role: "member" });
  mocks.scope.mockReset().mockResolvedValue({ kind: "event", event: { id: "evt-a", name: "Burn A" }, year: 2031 });
  mocks.profile.mockResolvedValue({ referralCode: "REF1" });
  mocks.rows.mockResolvedValue([]);
});

afterEach(() => cleanup());

describe("MemberReferralsPage (ADR-132, playa-0i3qp.11.2.21)", () => {
  it("lists referrals to the request event and names it", async () => {
    render(await MemberReferralsPage());

    expect(mocks.condition).toHaveBeenCalledWith("org-1", { year: 2031, eventId: "evt-a" });
    expect(screen.getByText(/Your Referrals \(Burn A\)/)).toBeInTheDocument();
  });

  it("lists the annual year's event-less referrals on the annual path", async () => {
    mocks.scope.mockResolvedValue({ kind: "annual", year: 2030 });

    render(await MemberReferralsPage());

    expect(mocks.condition).toHaveBeenCalledWith("org-1", { year: 2030, eventId: null });
    expect(screen.getByText(/Your Referrals \(2030\)/)).toBeInTheDocument();
  });

  it("asks for an event instead of listing referrals when the year is ambiguous", async () => {
    mocks.scope.mockResolvedValue({ kind: "event_required", year: 2031, candidates: [] });

    render(await MemberReferralsPage());

    expect(screen.getByText("unavailable:event_required")).toBeInTheDocument();
    expect(mocks.profile).not.toHaveBeenCalled();
    expect(mocks.rows).not.toHaveBeenCalled();
  });
});
