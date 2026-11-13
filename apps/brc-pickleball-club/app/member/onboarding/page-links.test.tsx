// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { session, selection, readOnboarding } = vi.hoisted(() => ({
  session: vi.fn(),
  selection: vi.fn(),
  readOnboarding: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("@/lib/playaos/session", () => ({ getMemberSession: session }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: selection }));
vi.mock("@/lib/playaos/member-onboarding", () => ({
  readMemberOnboarding: readOnboarding,
  renderedScope: () => ({ kind: "event" }),
}));
vi.mock("../_components/RememberLinkSelection", () => ({ RememberLinkSelection: () => null }));
vi.mock("./_components/MemberPreparation", () => ({
  MemberPreparation: ({ homeHref }: { homeHref: string }) => <a href={homeHref}>home</a>,
}));

const { default: MemberOnboardingPage } = await import("./page");

const EVENT = "55555555-5555-4555-8555-555555555555";

afterEach(cleanup);

beforeEach(() => {
  session.mockResolvedValue({ claims: { orgId: "org-1", profileId: "p-1" }, client: {} });
  readOnboarding.mockResolvedValue({ year: 2031, eventId: EVENT });
});

// The "member home" links on this page keep a link selection, so they do not fall back to the
// remembered event before (or without) this page's remember write (#2510 review, r4559498533).
describe("camp preparation links to the member home", () => {
  it("keeps the link's event and year", async () => {
    selection.mockResolvedValue({ kind: "event", eventId: EVENT, source: "link", year: 2031 });
    render(await MemberOnboardingPage());
    expect(screen.getByRole("link", { name: "home" }).getAttribute("href")).toBe(
      `/member?eventId=${EVENT}&year=2031`,
    );
  });

  it("stays bare for a remembered event", async () => {
    selection.mockResolvedValue({ kind: "event", eventId: EVENT, source: "cookie" });
    render(await MemberOnboardingPage());
    expect(screen.getByRole("link", { name: "home" }).getAttribute("href")).toBe("/member");
  });
});
