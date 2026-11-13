// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { search } = vi.hoisted(() => ({ search: { value: "" } }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/member",
  useSearchParams: () => new URLSearchParams(search.value),
}));

import { MemberNav } from "./MemberNav";

const EVENT = "44444444-4444-4444-8444-444444444444";
const hrefOf = (name: string) => screen.getAllByRole("link", { name })[0]?.getAttribute("href");

// Home and Camp preparation read the event selection; under a link selection they keep it, so leaving
// the page cannot switch to the remembered event (#2510 review, r4559498533).
describe("MemberNav under a link selection", () => {
  beforeEach(() => {
    search.value = "";
  });
  afterEach(cleanup);

  it("keeps the link's event and year on the links whose pages read the selection", () => {
    search.value = `eventId=${EVENT}&year=2031`;
    render(<MemberNav />);
    expect(hrefOf("Home")).toBe(`/member?eventId=${EVENT}&year=2031`);
    expect(hrefOf("Camp preparation")).toBe(`/member/onboarding?eventId=${EVENT}&year=2031`);
    expect(hrefOf("Dues")).toBe("/member/dues");
  });

  it("leaves every link bare with no link selection or a malformed one", () => {
    for (const query of ["", "eventId=not-a-uuid", `eventId=${EVENT}&year=27`]) {
      search.value = query;
      const { unmount } = render(<MemberNav />);
      expect(hrefOf("Home")).toBe("/member");
      expect(hrefOf("Camp preparation")).toBe("/member/onboarding");
      unmount();
    }
  });
});
