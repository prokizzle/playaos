// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GateShellLayout } from "./gate-shell-layout";

describe("GateShellLayout", () => {
  it("renders navbar logo and user menu", () => {
    render(
      <GateShellLayout
        navbarLogo={<div data-testid="navbar-logo">Logo</div>}
        userMenuSlot={<div data-testid="user-menu">Menu</div>}
      >
        <div>Gate Content</div>
      </GateShellLayout>,
    );

    expect(screen.getByTestId("navbar-logo")).toBeInTheDocument();
    expect(screen.getByTestId("user-menu")).toBeInTheDocument();
  });

  it("does not render a sidebar", () => {
    render(
      <GateShellLayout navbarLogo={<div>Logo</div>} userMenuSlot={<div>Menu</div>}>
        <div>Gate Content</div>
      </GateShellLayout>,
    );

    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("renders children inside main", () => {
    render(
      <GateShellLayout navbarLogo={<div>Logo</div>} userMenuSlot={<div>Menu</div>}>
        <div>Gate Content</div>
      </GateShellLayout>,
    );

    const main = screen.getByRole("main");
    expect(main).toContainElement(screen.getByText("Gate Content"));
  });
});
