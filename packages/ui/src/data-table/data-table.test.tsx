import { createColumnHelper, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DataTable } from "./data-table";

type Row = { id: number; name: string };

const columnHelper = createColumnHelper<Row>();
const columns = [columnHelper.accessor("id", { header: "ID" }), columnHelper.accessor("name", { header: "Name" })];

const DATA: Row[] = [
  { id: 1, name: "Alice" },
  { id: 2, name: "Bob" },
];

function Wrapper({ data }: { data: Row[] }) {
  const table = useReactTable({ data, columns, getCoreRowModel: getCoreRowModel() });
  return <DataTable table={table} columns={columns} />;
}

describe("DataTable", () => {
  it("renders column headers", () => {
    render(<Wrapper data={DATA} />);
    expect(screen.getByText("ID")).toBeInTheDocument();
    expect(screen.getByText("Name")).toBeInTheDocument();
  });

  it("renders a row for each data item", () => {
    render(<Wrapper data={DATA} />);
    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.getByText("Bob")).toBeInTheDocument();
  });

  it("renders empty state when data is empty", () => {
    render(<Wrapper data={[]} />);
    expect(screen.getByText("No results.")).toBeInTheDocument();
  });

  it("renders custom emptyCell when provided", () => {
    function WrapperWithEmpty() {
      const table = useReactTable({ data: [], columns, getCoreRowModel: getCoreRowModel() });
      return <DataTable table={table} columns={columns} emptyCell={<span>Nothing here</span>} />;
    }
    render(<WrapperWithEmpty />);
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
  });

  it("applies className to the wrapper div", () => {
    function WrapperWithClass() {
      const table = useReactTable({ data: DATA, columns, getCoreRowModel: getCoreRowModel() });
      return <DataTable table={table} columns={columns} className="overflow-x-auto" />;
    }
    const { container } = render(<WrapperWithClass />);
    expect(container.firstChild).toHaveClass("overflow-x-auto");
  });

  it("renders a table element", () => {
    render(<Wrapper data={DATA} />);
    expect(screen.getByRole("table")).toBeInTheDocument();
  });
});
