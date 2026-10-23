import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DataTablePagination } from "./data-table-pagination";

function makeTable(overrides: {
  enableRowSelection?: boolean;
  selectedCount?: number;
  rowCount?: number;
  pageIndex?: number;
  pageCount?: number;
  canPrevious?: boolean;
  canNext?: boolean;
  pageSize?: number;
}) {
  const {
    enableRowSelection = false,
    selectedCount = 0,
    rowCount = 100,
    pageIndex = 0,
    pageCount = 5,
    canPrevious = false,
    canNext = true,
    pageSize = 10,
  } = overrides;

  return {
    options: { enableRowSelection },
    getFilteredSelectedRowModel: vi.fn().mockReturnValue({ rows: new Array(selectedCount) }),
    getRowCount: vi.fn().mockReturnValue(rowCount),
    getState: vi.fn().mockReturnValue({ pagination: { pageIndex, pageSize } }),
    getPageCount: vi.fn().mockReturnValue(pageCount),
    getCanPreviousPage: vi.fn().mockReturnValue(canPrevious),
    getCanNextPage: vi.fn().mockReturnValue(canNext),
    setPageSize: vi.fn(),
    setPageIndex: vi.fn(),
    previousPage: vi.fn(),
    nextPage: vi.fn(),
  };
}

describe("DataTablePagination", () => {
  it("shows row count when row selection is disabled", () => {
    const table = makeTable({ enableRowSelection: false, rowCount: 42 });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTablePagination table={table as any} />);
    expect(screen.getByText(/42 row\(s\)/)).toBeDefined();
  });

  it("shows selected vs total when row selection is enabled", () => {
    const table = makeTable({ enableRowSelection: true, selectedCount: 3, rowCount: 20 });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTablePagination table={table as any} />);
    expect(screen.getByText(/3 of 20 row\(s\) selected/)).toBeDefined();
  });

  it("shows correct page indicator", () => {
    const table = makeTable({ pageIndex: 2, pageCount: 10 });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTablePagination table={table as any} />);
    expect(screen.getByText("Page 3 of 10")).toBeDefined();
  });

  it("previous/first page buttons are disabled on first page", () => {
    const table = makeTable({ canPrevious: false, canNext: true });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTablePagination table={table as any} />);
    const prev = screen.getByRole("button", { name: /previous page/i });
    expect(prev).toHaveProperty("disabled", true);
  });

  it("next/last page buttons are disabled on last page", () => {
    const table = makeTable({ canPrevious: true, canNext: false });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTablePagination table={table as any} />);
    const next = screen.getByRole("button", { name: /next page/i });
    expect(next).toHaveProperty("disabled", true);
  });

  it("calls nextPage when next button clicked", () => {
    const table = makeTable({ canNext: true });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTablePagination table={table as any} />);
    fireEvent.click(screen.getByRole("button", { name: /next page/i }));
    expect(table.nextPage).toHaveBeenCalledOnce();
  });

  it("calls previousPage when previous button clicked", () => {
    const table = makeTable({ canPrevious: true });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTablePagination table={table as any} />);
    fireEvent.click(screen.getByRole("button", { name: /previous page/i }));
    expect(table.previousPage).toHaveBeenCalledOnce();
  });

  it("calls setPageIndex(0) when first-page button clicked", () => {
    const table = makeTable({ canPrevious: true });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTablePagination table={table as any} />);
    fireEvent.click(screen.getByRole("button", { name: /first page/i }));
    expect(table.setPageIndex).toHaveBeenCalledWith(0);
  });

  it("calls setPageIndex(pageCount-1) when last-page button clicked", () => {
    const table = makeTable({ canNext: true, pageCount: 7 });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTablePagination table={table as any} />);
    fireEvent.click(screen.getByRole("button", { name: /last page/i }));
    expect(table.setPageIndex).toHaveBeenCalledWith(6);
  });

  it("calls setPageSize when rows-per-page select changes", () => {
    const table = makeTable({});
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    render(<DataTablePagination table={table as any} />);
    const select = screen.getByRole("combobox");
    fireEvent.change(select, { target: { value: "20" } });
    expect(table.setPageSize).toHaveBeenCalledWith(20);
  });
});
