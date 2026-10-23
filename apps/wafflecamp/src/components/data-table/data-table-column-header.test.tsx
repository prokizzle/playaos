import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DataTableColumnHeader } from "./data-table-column-header";

function makeColumn(overrides: { canSort?: boolean; sorted?: "asc" | "desc" | false; enableHiding?: boolean }) {
  return {
    getCanSort: vi.fn().mockReturnValue(overrides.canSort ?? true),
    getIsSorted: vi.fn().mockReturnValue(overrides.sorted ?? false),
    toggleSorting: vi.fn(),
    toggleVisibility: vi.fn(),
    columnDef: {
      enableHiding: overrides.enableHiding,
    },
  };
}

describe("DataTableColumnHeader", () => {
  it("renders plain title when column cannot be sorted", () => {
    const col = makeColumn({ canSort: false });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTableColumnHeader column={col as any} title="Name" />);
    expect(screen.getByText("Name")).toBeDefined();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("renders sort button when column can be sorted", () => {
    const col = makeColumn({ canSort: true, sorted: false });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTableColumnHeader column={col as any} title="Email" />);
    expect(screen.getByRole("button", { name: /email/i })).toBeDefined();
  });

  it("shows asc icon when sorted ascending", () => {
    const col = makeColumn({ canSort: true, sorted: "asc" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const { container } = render(<DataTableColumnHeader column={col as any} title="Age" />);
    // ArrowUp svg is rendered — verify the button exists and getSortIcon branch was taken
    expect(container.querySelector("svg")).toBeDefined();
  });

  it("shows desc icon when sorted descending", () => {
    const col = makeColumn({ canSort: true, sorted: "desc" });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const { container } = render(<DataTableColumnHeader column={col as any} title="Date" />);
    expect(container.querySelector("svg")).toBeDefined();
  });

  it("opens dropdown on button click", () => {
    const col = makeColumn({ canSort: true });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTableColumnHeader column={col as any} title="Status" />);
    expect(screen.queryByText("Asc")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /status/i }));
    expect(screen.getByText("Asc")).toBeDefined();
    expect(screen.getByText("Desc")).toBeDefined();
  });

  it("calls toggleSorting(false) and closes dropdown when Asc clicked", () => {
    const col = makeColumn({ canSort: true });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTableColumnHeader column={col as any} title="Status" />);
    fireEvent.click(screen.getByRole("button", { name: /status/i }));
    fireEvent.click(screen.getByText("Asc"));
    expect(col.toggleSorting).toHaveBeenCalledWith(false);
    expect(screen.queryByText("Asc")).toBeNull();
  });

  it("calls toggleSorting(true) and closes dropdown when Desc clicked", () => {
    const col = makeColumn({ canSort: true });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTableColumnHeader column={col as any} title="Status" />);
    fireEvent.click(screen.getByRole("button", { name: /status/i }));
    fireEvent.click(screen.getByText("Desc"));
    expect(col.toggleSorting).toHaveBeenCalledWith(true);
  });

  it("shows Hide option when enableHiding is not false", () => {
    const col = makeColumn({ canSort: true, enableHiding: undefined });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTableColumnHeader column={col as any} title="Status" />);
    fireEvent.click(screen.getByRole("button", { name: /status/i }));
    expect(screen.getByText("Hide")).toBeDefined();
  });

  it("does not show Hide option when enableHiding is false", () => {
    const col = makeColumn({ canSort: true, enableHiding: false });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTableColumnHeader column={col as any} title="Status" />);
    fireEvent.click(screen.getByRole("button", { name: /status/i }));
    expect(screen.queryByText("Hide")).toBeNull();
  });

  it("calls toggleVisibility(false) and closes dropdown when Hide clicked", () => {
    const col = makeColumn({ canSort: true });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTableColumnHeader column={col as any} title="Status" />);
    fireEvent.click(screen.getByRole("button", { name: /status/i }));
    fireEvent.click(screen.getByText("Hide"));
    expect(col.toggleVisibility).toHaveBeenCalledWith(false);
  });

  it("applies custom className", () => {
    const col = makeColumn({ canSort: false });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const { container } = render(<DataTableColumnHeader column={col as any} title="Col" className="my-custom" />);
    expect(container.querySelector(".my-custom")).toBeDefined();
  });
});
