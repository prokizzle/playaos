import {
  getCoreRowModel,
  getPaginationRowModel,
  legacyCreateColumnHelper,
  useLegacyTable,
} from "@tanstack/react-table/legacy";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DataTablePagination } from "./data-table-pagination";

type Row = { id: number; name: string };

const columnHelper = legacyCreateColumnHelper<Row>();
const columns = [columnHelper.accessor("name", { header: "Name" })];

const DATA: Row[] = Array.from({ length: 25 }, (_, i) => ({ id: i + 1, name: `Item ${i + 1}` }));

function Wrapper({ data = DATA, pageSize = 10 }: { data?: Row[]; pageSize?: number }) {
  const table = useLegacyTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
  });
  return <DataTablePagination table={table} />;
}

describe("DataTablePagination", () => {
  it("shows page count", () => {
    render(<Wrapper />);
    expect(screen.getByText(/Page 1 of/)).toBeInTheDocument();
  });

  it("shows row count", () => {
    render(<Wrapper />);
    expect(screen.getByText(/25 row\(s\)/)).toBeInTheDocument();
  });

  it("disables previous-page buttons on the first page", () => {
    render(<Wrapper />);
    expect(screen.getByLabelText("Go to first page")).toBeDisabled();
    expect(screen.getByLabelText("Go to previous page")).toBeDisabled();
  });

  it("enables next-page buttons when more pages exist", () => {
    render(<Wrapper />);
    expect(screen.getByLabelText("Go to next page")).not.toBeDisabled();
    expect(screen.getByLabelText("Go to last page")).not.toBeDisabled();
  });

  it("disables next-page buttons on single-page result", () => {
    render(<Wrapper data={DATA.slice(0, 5)} />);
    expect(screen.getByLabelText("Go to next page")).toBeDisabled();
    expect(screen.getByLabelText("Go to last page")).toBeDisabled();
  });

  it("renders the rows-per-page select with default options", () => {
    render(<Wrapper />);
    const select = screen.getByLabelText("Rows per page");
    expect(select).toBeInTheDocument();
    expect(select).toHaveValue("10");
  });

  it("accepts custom pageSizeOptions", () => {
    function WrapperCustom() {
      const table = useLegacyTable({
        data: DATA,
        columns,
        getCoreRowModel: getCoreRowModel(),
        getPaginationRowModel: getPaginationRowModel(),
        initialState: { pagination: { pageSize: 5 } },
      });
      return <DataTablePagination table={table} pageSizeOptions={[5, 15]} />;
    }
    render(<WrapperCustom />);
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveValue("5");
    expect(options[1]).toHaveValue("15");
  });
});
