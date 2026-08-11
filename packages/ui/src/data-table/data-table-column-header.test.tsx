import {
  getCoreRowModel,
  getSortedRowModel,
  legacyCreateColumnHelper,
  useLegacyTable,
} from "@tanstack/react-table/legacy";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DataTableColumnHeader } from "./data-table-column-header";

type Row = { id: number; name: string };

const columnHelper = legacyCreateColumnHelper<Row>();
const columns = [
  columnHelper.accessor("name", { header: "Name", enableSorting: true }),
  columnHelper.accessor("id", { header: "ID", enableSorting: false }),
];

const DATA: Row[] = [{ id: 1, name: "Alice" }];

function SortableHeader({ columnId }: { columnId: "name" | "id" }) {
  const table = useLegacyTable({
    data: DATA,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });
  const col = table.getColumn(columnId)!;
  return <DataTableColumnHeader column={col} title={col.id} />;
}

describe("DataTableColumnHeader", () => {
  it("renders title text for non-sortable column without a button", () => {
    render(<SortableHeader columnId="id" />);
    expect(screen.getByText("id")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("renders a toggle button for sortable column", () => {
    render(<SortableHeader columnId="name" />);
    expect(screen.getByRole("button")).toBeInTheDocument();
    expect(screen.getByText("name")).toBeInTheDocument();
  });

  it("shows sort menu on button click", () => {
    render(<SortableHeader columnId="name" />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText("Asc")).toBeInTheDocument();
    expect(screen.getByText("Desc")).toBeInTheDocument();
  });

  it("shows Hide option when enableHiding is not false", () => {
    render(<SortableHeader columnId="name" />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText("Hide")).toBeInTheDocument();
  });

  it("closes menu after clicking a sort option", () => {
    render(<SortableHeader columnId="name" />);
    fireEvent.click(screen.getByRole("button"));
    fireEvent.click(screen.getByText("Asc"));
    expect(screen.queryByText("Desc")).toBeNull();
  });

  it("applies className to the container", () => {
    function WithClass() {
      const table = useLegacyTable({
        data: DATA,
        columns,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
      });
      return <DataTableColumnHeader column={table.getColumn("name")!} title="Name" className="custom-header" />;
    }
    const { container } = render(<WithClass />);
    expect(container.firstChild).toHaveClass("custom-header");
  });
});
