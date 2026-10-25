import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MemberShellLayout } from "./MemberShellLayout";

// biome-ignore lint/performance/noImgElement: unit test fixture — kit doesn't depend on next/image
const NAVBAR_LOGO = <img src="/logo-sm.png" alt="Camp Logo" data-testid="navbar-logo" />;
// biome-ignore lint/performance/noImgElement: unit test fixture — kit doesn't depend on next/image
const SIDEBAR_LOGO = <img src="/logo-lg.png" alt="Camp Logo" data-testid="sidebar-logo" />;
const USER_MENU = <div data-testid="user-menu">UserMenu</div>;
const NAV = <nav data-testid="nav">Member Nav</nav>;

describe("MemberShellLayout", () => {
  it("renders navbarLogo in the navbar and sidebarLogo in the sidebar (separate slots)", () => {
    // Splitting the logo prop into navbar/sidebar variants lets consumers
    // size each independently — the navbar is fixed-height (~64px) while
    // the sidebar header has more vertical room.
    render(
      <MemberShellLayout navbarLogo={NAVBAR_LOGO} sidebarLogo={SIDEBAR_LOGO} userMenuSlot={USER_MENU} nav={NAV}>
        <div>page</div>
      </MemberShellLayout>,
    );

    expect(screen.getByTestId("navbar-logo")).toBeInTheDocument();
    expect(screen.getByTestId("sidebar-logo")).toBeInTheDocument();
  });

  it("renders the user menu slot in the navbar", () => {
    render(
      <MemberShellLayout navbarLogo={NAVBAR_LOGO} sidebarLogo={SIDEBAR_LOGO} userMenuSlot={USER_MENU} nav={NAV}>
        <div>page</div>
      </MemberShellLayout>,
    );

    expect(screen.getByTestId("user-menu")).toBeInTheDocument();
  });

  it("renders the nav slot in the sidebar", () => {
    render(
      <MemberShellLayout navbarLogo={NAVBAR_LOGO} sidebarLogo={SIDEBAR_LOGO} userMenuSlot={USER_MENU} nav={NAV}>
        <div>page</div>
      </MemberShellLayout>,
    );

    expect(screen.getByTestId("nav")).toBeInTheDocument();
  });

  it("renders profileName in the sidebar header when provided", () => {
    render(
      <MemberShellLayout
        navbarLogo={NAVBAR_LOGO}
        sidebarLogo={SIDEBAR_LOGO}
        profileName="Alice"
        userMenuSlot={USER_MENU}
        nav={NAV}
      >
        <div>page</div>
      </MemberShellLayout>,
    );

    expect(screen.getByText("Alice")).toBeInTheDocument();
  });

  it("omits the profileName line when not provided", () => {
    const { container } = render(
      <MemberShellLayout navbarLogo={NAVBAR_LOGO} sidebarLogo={SIDEBAR_LOGO} userMenuSlot={USER_MENU} nav={NAV}>
        <div>page</div>
      </MemberShellLayout>,
    );

    // The sidebar header has no `<p>` for the profile name.
    expect(container.querySelector("aside p")).toBeNull();
  });

  it("renders sidebarFooter below the nav when provided", () => {
    render(
      <MemberShellLayout
        navbarLogo={NAVBAR_LOGO}
        sidebarLogo={SIDEBAR_LOGO}
        userMenuSlot={USER_MENU}
        nav={NAV}
        sidebarFooter={<a href="/admin/dashboard">Admin Panel</a>}
      >
        <div>page</div>
      </MemberShellLayout>,
    );

    const adminLink = screen.getByRole("link", { name: /admin panel/i });
    const nav = screen.getByTestId("nav");
    // Admin Panel link sits AFTER the nav in document order.
    expect(nav.compareDocumentPosition(adminLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("omits the sidebarFooter wrapper when no footer is provided", () => {
    const { container } = render(
      <MemberShellLayout navbarLogo={NAVBAR_LOGO} sidebarLogo={SIDEBAR_LOGO} userMenuSlot={USER_MENU} nav={NAV}>
        <div>page</div>
      </MemberShellLayout>,
    );

    // No `border-t pt-4` separator div in the sidebar — keeps the
    // sidebar tight when the footer slot is unused.
    expect(container.querySelector("aside .border-t")).toBeNull();
  });

  it("hamburger's aria-controls matches the sidebar <aside> id (disclosure pattern wired correctly)", () => {
    const { container } = render(
      <MemberShellLayout navbarLogo={NAVBAR_LOGO} sidebarLogo={SIDEBAR_LOGO} userMenuSlot={USER_MENU} nav={NAV}>
        <div>page</div>
      </MemberShellLayout>,
    );
    // The shell generates a useId-derived sidebar id and assigns it to
    // <aside>; DrawerHamburger should reference the same id via aria-controls.
    const trigger = screen.getByRole("button", { name: "open sidebar" });
    const ariaControls = trigger.getAttribute("aria-controls");
    expect(ariaControls).toBeTruthy();
    const referencedRegion = container.querySelector(`#${CSS.escape(ariaControls!)}`);
    expect(referencedRegion?.tagName).toBe("ASIDE");
  });

  it("renders a mobile hamburger trigger via the shared DrawerHamburger subcomponent", () => {
    // Hamburger mechanics (button semantics, Enter/Space activation) are
    // covered by `DrawerHamburger.test.tsx`. Here we just confirm the
    // shell wires the trigger up.
    render(
      <MemberShellLayout navbarLogo={NAVBAR_LOGO} sidebarLogo={SIDEBAR_LOGO} userMenuSlot={USER_MENU} nav={NAV}>
        <div>page</div>
      </MemberShellLayout>,
    );

    expect(screen.getByRole("button", { name: "open sidebar" })).toBeInTheDocument();
  });

  it("renders children inside `<main>`", () => {
    render(
      <MemberShellLayout navbarLogo={NAVBAR_LOGO} sidebarLogo={SIDEBAR_LOGO} userMenuSlot={USER_MENU} nav={NAV}>
        <p>Hello member</p>
      </MemberShellLayout>,
    );

    const main = screen.getByRole("main");
    expect(main).toContainElement(screen.getByText("Hello member"));
  });
});

it("preserves a surrounding main landmark when the host selects div content", () => {
  render(
    <main>
      <MemberShellLayout
        contentAs="div"
        navbarLogo={NAVBAR_LOGO}
        sidebarLogo={SIDEBAR_LOGO}
        userMenuSlot={USER_MENU}
        nav={NAV}
      >
        <p>Embedded member page</p>
      </MemberShellLayout>
    </main>,
  );
  expect(screen.getAllByRole("main")).toHaveLength(1);
  expect(screen.getByText("Embedded member page").parentElement?.tagName).toBe("DIV");
  expect(screen.getByText("Embedded member page").parentElement).toHaveClass("flex-1", "p-4", "md:p-8");
});
