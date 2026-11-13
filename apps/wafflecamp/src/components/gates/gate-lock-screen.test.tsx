import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ShellScopeProvider } from "@/components/member/shell-scope";

import { GateLockScreen } from "./gate-lock-screen";

const EVENT = "11111111-1111-4111-8111-111111111111";

// Links from a shell rendered for an event carry that event (#2509 review, r4559518328).
describe("GateLockScreen links", () => {
  it("pins its member links to the shell's event", () => {
    render(
      <ShellScopeProvider scope={{ eventId: EVENT, year: 2031 }}>
        <GateLockScreen
          gate={
            {
              gate: "shifts",
              status: "locked",
              requirements: [
                {
                  id: "dues",
                  label: "Pay dues",
                  status: "incomplete",
                  actionUrl: "/member/pay-dues",
                  actionLabel: "Pay",
                },
              ],
            } as never
          }
        />
      </ShellScopeProvider>,
    );
    const query = `?eventId=${EVENT}&year=2031`;
    expect(screen.getByRole("link", { name: /Pay/ })).toHaveAttribute("href", `/member/pay-dues${query}`);
    const back = screen.getAllByRole("link").find((link) => link.getAttribute("href")?.startsWith("/member/dashboard"));
    expect(back).toHaveAttribute("href", `/member/dashboard${query}`);
  });
});
