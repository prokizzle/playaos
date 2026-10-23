import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin/dashboard" }));

import { AdminNav } from "./admin-nav";

describe("AdminNav", () => {
  it("legacy: Calendar, Contacts and Integrations stay in-app", () => {
    render(<AdminNav adminRoles={[]} isFullAdmin />);

    expect(screen.getByRole("link", { name: "Calendar" })).toHaveAttribute("href", "/admin/calendar");
    expect(screen.getByRole("link", { name: "Contacts" })).toHaveAttribute("href", "/admin/contacts");
    expect(screen.getByRole("link", { name: "Integrations" })).toHaveAttribute("href", "/admin/settings/integrations");
  });

  it("playaos: Calendar, Contacts and Integrations link out to the portal (ADR-103)", () => {
    render(<AdminNav adminRoles={[]} isFullAdmin portalOrigin="https://wafflecamp.playaos.app" />);

    for (const [name, path] of [
      ["Calendar", "/admin/calendar"],
      ["Contacts", "/admin/contacts"],
      ["Integrations", "/admin/settings/integrations"],
    ]) {
      const link = screen.getByRole("link", { name });
      expect(link).toHaveAttribute("href", `https://wafflecamp.playaos.app${path}`);
      expect(link).toHaveAttribute("target", "_blank");
    }
    expect(screen.getByRole("link", { name: "Members" })).toHaveAttribute("href", "/admin/members");
  });
});
