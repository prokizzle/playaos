import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/member/dashboard" }));

import { MemberNav } from "./member-nav";

describe("MemberNav", () => {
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
});
