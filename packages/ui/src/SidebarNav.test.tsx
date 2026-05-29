import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SidebarNav, type SidebarNavSection } from "./SidebarNav";

const sections: SidebarNavSection[] = [
  { items: [{ href: "/", label: "Dashboard", exact: true }] },
  {
    title: "Finance",
    items: [
      { href: "/payments", label: "Payments", requiredRoles: ["finance"] },
      { href: "/dues", label: "Dues", requiredRoles: ["finance"] },
    ],
  },
  { title: "Camp", items: [{ href: "/shifts", label: "Shifts" }] },
];

describe("SidebarNav", () => {
  it("renders all items when no access policy is given", () => {
    render(<SidebarNav sections={sections} currentPath="/" />);
    expect(screen.getByRole("link", { name: "Dashboard" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Payments" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Shifts" })).toBeInTheDocument();
  });

  it("hides role-gated items and drops the now-empty section (userRoles fallback)", () => {
    render(<SidebarNav sections={sections} currentPath="/" userRoles={[]} />);
    expect(screen.queryByRole("link", { name: "Payments" })).not.toBeInTheDocument();
    expect(screen.queryByText("Finance")).not.toBeInTheDocument(); // empty section removed
    expect(screen.getByRole("link", { name: "Shifts" })).toBeInTheDocument(); // ungated stays
  });

  it("shows role-gated items when the user has the role", () => {
    render(<SidebarNav sections={sections} currentPath="/" userRoles={["finance"]} />);
    expect(screen.getByRole("link", { name: "Payments" })).toBeInTheDocument();
  });

  it("superuser sees everything regardless of roles", () => {
    render(<SidebarNav sections={sections} currentPath="/" userRoles={[]} isSuperuser />);
    expect(screen.getByRole("link", { name: "Payments" })).toBeInTheDocument();
  });

  it("uses a canAccess callback when provided (overrides userRoles)", () => {
    const canAccess = vi.fn((item) => item.label !== "Dues");
    render(<SidebarNav sections={sections} currentPath="/" canAccess={canAccess} />);
    expect(screen.getByRole("link", { name: "Payments" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Dues" })).not.toBeInTheDocument();
  });

  it("marks the active item by prefix; exact opts out on sub-paths", () => {
    render(<SidebarNav sections={sections} currentPath="/payments/123" userRoles={["finance"]} />);
    expect(screen.getByRole("link", { name: "Payments" })).toHaveClass("bg-primary");
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveClass("bg-primary");
  });

  it("fires onNavigate when an internal link is clicked", () => {
    const onNavigate = vi.fn();
    render(<SidebarNav sections={sections} currentPath="/" onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole("link", { name: "Shifts" }));
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it("renders a custom linkComponent", () => {
    const Custom = (props: Record<string, unknown>) => <a data-custom="yes" {...props} />;
    render(<SidebarNav sections={[{ items: [{ href: "/x", label: "X" }] }]} currentPath="/" linkComponent={Custom} />);
    expect(screen.getByRole("link", { name: "X" })).toHaveAttribute("data-custom", "yes");
  });

  it("uses a per-instance accordion radio name (no shared static group)", () => {
    const { container, unmount } = render(<SidebarNav sections={sections} currentPath="/" />);
    const firstName = container.querySelector<HTMLInputElement>('input[type="radio"]')?.name;
    expect(firstName).toBeDefined();
    expect(firstName).not.toBe("sidebar-nav-accordion");
    unmount();

    // A second instance must get a distinct radio name so the two accordions
    // don't share one exclusive radio group on the same page.
    const { container: second } = render(<SidebarNav sections={sections} currentPath="/" />);
    const secondName = second.querySelector<HTMLInputElement>('input[type="radio"]')?.name;
    expect(secondName).toBeDefined();
    expect(secondName).not.toBe(firstName);
  });

  it("applies the separated border to an untitled section", () => {
    const { container } = render(
      <SidebarNav
        sections={[{ items: [{ href: "/a", label: "A" }] }, { separated: true, items: [{ href: "/b", label: "B" }] }]}
        currentPath="/a"
      />,
    );
    const groups = container.querySelectorAll<HTMLDivElement>("nav > div");
    const separatedGroup = Array.from(groups).find((g) => g.querySelector('a[href="/b"]'));
    expect(separatedGroup?.classList.contains("border-t")).toBe(true);
    expect(separatedGroup?.classList.contains("pt-2")).toBe(true);
  });
});
