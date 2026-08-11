import { getCoreRowModel, legacyCreateColumnHelper, useLegacyTable } from "@tanstack/react-table/legacy";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DataTableViewOptions } from "./data-table-view-options";

type Row = { id: number; name: string; email: string };

const columnHelper = legacyCreateColumnHelper<Row>();
const columns = [
  columnHelper.accessor("name", { header: "Name" }),
  columnHelper.accessor("email", { header: "Email" }),
];

const DATA: Row[] = [{ id: 1, name: "Alice", email: "alice@example.com" }];

function Wrapper() {
  const table = useLegacyTable({ data: DATA, columns, getCoreRowModel: getCoreRowModel() });
  return <DataTableViewOptions table={table} />;
}

describe("DataTableViewOptions", () => {
  it("renders a View toggle button", () => {
    render(<Wrapper />);
    expect(screen.getByText("View")).toBeInTheDocument();
    expect(screen.getByRole("button")).toBeInTheDocument();
  });

  it("dropdown is hidden by default", () => {
    render(<Wrapper />);
    expect(screen.queryByText("Toggle columns")).toBeNull();
  });

  it("opens dropdown on button click", () => {
    render(<Wrapper />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText("Toggle columns")).toBeInTheDocument();
  });

  it("shows a checkbox for each hideable column", () => {
    render(<Wrapper />);
    fireEvent.click(screen.getByRole("button"));
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes).toHaveLength(2);
  });

  it("all column checkboxes are checked by default (all visible)", () => {
    render(<Wrapper />);
    fireEvent.click(screen.getByRole("button"));
    const checkboxes = screen.getAllByRole("checkbox");
    checkboxes.forEach((cb) => {
      expect(cb).toBeChecked();
    });
  });

  it("applies className to the container", () => {
    function WrapperWithClass() {
      const table = useLegacyTable({ data: DATA, columns, getCoreRowModel: getCoreRowModel() });
      return <DataTableViewOptions table={table} className="ml-auto" />;
    }
    const { container } = render(<WrapperWithClass />);
    expect(container.firstChild).toHaveClass("ml-auto");
  });
});
