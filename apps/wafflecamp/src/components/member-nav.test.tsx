import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/member/dashboard", useRouter: () => ({ refresh: vi.fn() }) }));

import { ShellScopeProvider } from "./member/shell-scope";
import { MemberNav } from "./member-nav";

describe("MemberNav", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("legacy: links Payments and Pack Organizer in-app", () => {
    render(<MemberNav />);

    expect(screen.getByRole("link", { name: "Payments" })).toHaveAttribute("href", "/member/payments");
    expect(screen.getByRole("link", { name: "Pack Organizer" })).toHaveAttribute("href", "/member/pack-organizer");
  });

  it("playaos: keeps Payments on this host and hides Pack Organizer", () => {
    render(<MemberNav portalOrigin="https://wafflecamp.playaos.app" />);

    const payments = screen.getByRole("link", { name: "Payments" });
    expect(payments).toHaveAttribute("href", "/member/payments");
    expect(payments).not.toHaveAttribute("target");
    expect(screen.queryByRole("link", { name: "Pack Organizer" })).toBeNull();
    expect(screen.getByRole("link", { name: "Packing List" })).toHaveAttribute("href", "/member/packing");
  });

  // Links from a shell rendered for an event carry that event (#2509 review, r4559518328).
  it("pins in-app links to the shell's event and leaves external ones alone", () => {
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", "https://camp-list.example.com");
    const eventId = "11111111-1111-4111-8111-111111111111";
    render(
      <ShellScopeProvider scope={{ eventId, year: 2031 }}>
        <MemberNav portalOrigin="https://wafflecamp.playaos.app" />
      </ShellScopeProvider>,
    );
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
      "href",
      `/member/dashboard?eventId=${eventId}&year=2031`,
    );
    expect(screen.getByRole("link", { name: "Shelter" })).toHaveAttribute(
      "href",
      `/member/shelter?eventId=${eventId}&year=2031`,
    );
    expect(screen.getByRole("link", { name: /Camp List/ })).toHaveAttribute("href", "https://camp-list.example.com");
  });

  it("hides the Camp List link when NEXT_PUBLIC_CAMP_LIST_URL is unset", () => {
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", undefined);
    render(<MemberNav />);

    expect(screen.queryByRole("link", { name: /Camp List/ })).toBeNull();
  });
});
