import { createElement, Fragment, type ReactNode } from "react";

import {
  getCoreRowModel,
  getExpandedRowModel,
  legacyCreateColumnHelper,
  useLegacyTable,
} from "@tanstack/react-table/legacy";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DataTable } from "./data-table";

type Row = { id: number; name: string };
type StringRow = { id: string; name: string };

const dndEvents = vi.hoisted(() => ({
  dragEnd: null as { active: { id: string | number }; over: { id: string | number } } | null,
}));

vi.mock("@dnd-kit/core", async () => {
  const actual = await vi.importActual<typeof import("@dnd-kit/core")>("@dnd-kit/core");
  return {
    ...actual,
    DndContext: ({ children, onDragEnd }: { children: ReactNode; onDragEnd: (event: unknown) => void }) =>
      createElement(
        "div",
        {},
        children,
        createElement(
          "button",
          {
            type: "button",
            onClick: () => {
              if (dndEvents.dragEnd) onDragEnd(dndEvents.dragEnd);
            },
          },
          "trigger drag end",
        ),
      ),
    KeyboardSensor: vi.fn(),
    MouseSensor: vi.fn(),
    TouchSensor: vi.fn(),
    useSensor: vi.fn(() => ({})),
    useSensors: vi.fn(() => []),
  };
});

vi.mock("@dnd-kit/sortable", async () => {
  const actual = await vi.importActual<typeof import("@dnd-kit/sortable")>("@dnd-kit/sortable");
  return {
    ...actual,
    SortableContext: ({ children }: { children: ReactNode }) => createElement(Fragment, {}, children),
    useSortable: vi.fn(() => ({
      attributes: {},
      listeners: {},
      setNodeRef: vi.fn(),
      transform: null,
      transition: undefined,
      isDragging: false,
    })),
  };
});

const columnHelper = legacyCreateColumnHelper<Row>();
const columns = [columnHelper.accessor("id", { header: "ID" }), columnHelper.accessor("name", { header: "Name" })];
const stringColumnHelper = legacyCreateColumnHelper<StringRow>();
const stringColumns = [
  stringColumnHelper.accessor("id", { header: "ID" }),
  stringColumnHelper.accessor("name", { header: "Name" }),
];

const DATA: Row[] = [
  { id: 1, name: "Alice" },
  { id: 2, name: "Bob" },
];

function Wrapper({ data }: { data: Row[] }) {
  const table = useLegacyTable({ data, columns, getCoreRowModel: getCoreRowModel() });
  return <DataTable table={table} columns={columns} />;
}

function StringWrapper({ data, onReorder }: { data: StringRow[]; onReorder: (newData: StringRow[]) => void }) {
  const table = useLegacyTable({
    data,
    columns: stringColumns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
  });
  return <DataTable table={table} columns={stringColumns} dndEnabled onReorder={onReorder} />;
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
      const table = useLegacyTable({ data: [], columns, getCoreRowModel: getCoreRowModel() });
      return <DataTable table={table} columns={columns} emptyCell={<span>Nothing here</span>} />;
    }
    render(<WrapperWithEmpty />);
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
  });

  it("applies className to the wrapper div", () => {
    function WrapperWithClass() {
      const table = useLegacyTable({ data: DATA, columns, getCoreRowModel: getCoreRowModel() });
      return <DataTable table={table} columns={columns} className="overflow-x-auto" />;
    }
    const { container } = render(<WrapperWithClass />);
    expect(container.firstChild).toHaveClass("overflow-x-auto");
  });

  it("renders a table element", () => {
    render(<Wrapper data={DATA} />);
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("applies column meta.className to header and body cells", () => {
    const metaColumns = [
      columnHelper.accessor("id", { header: "ID", meta: { className: "hidden lg:table-cell" } }),
      columnHelper.accessor("name", { header: "Name" }),
    ];
    function MetaWrapper() {
      const table = useLegacyTable({ data: DATA, columns: metaColumns, getCoreRowModel: getCoreRowModel() });
      return <DataTable table={table} columns={metaColumns} />;
    }
    render(<MetaWrapper />);

    expect(screen.getByText("ID").closest("th")).toHaveClass("hidden", "lg:table-cell");
    expect(screen.getByText("1").closest("td")).toHaveClass("hidden", "lg:table-cell");
    expect(screen.getByText("Alice").closest("td")).not.toHaveClass("hidden");
  });

  it("uses overflow-visible when overflowVisible is set", () => {
    function OverflowWrapper() {
      const table = useLegacyTable({ data: DATA, columns, getCoreRowModel: getCoreRowModel() });
      return <DataTable table={table} columns={columns} overflowVisible />;
    }
    const { container } = render(<OverflowWrapper />);
    expect(container.firstChild).toHaveClass("overflow-visible");
  });

  it("renders an expandable sub-row via renderSubComponent", () => {
    function ExpandableWrapper() {
      const table = useLegacyTable({
        data: DATA,
        columns,
        getCoreRowModel: getCoreRowModel(),
        getRowCanExpand: () => true,
        getExpandedRowModel: getExpandedRowModel(),
      });
      return (
        <DataTable table={table} columns={columns} renderSubComponent={({ row }) => <span>detail-{row.id}</span>} />
      );
    }
    render(<ExpandableWrapper />);

    expect(screen.queryByText("detail-0")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Alice").closest("tr") as HTMLTableRowElement);
    expect(screen.getByText("detail-0")).toBeInTheDocument();
  });

  it("expands with the keyboard (Enter) on a row", () => {
    function ExpandableWrapper() {
      const table = useLegacyTable({
        data: DATA,
        columns,
        getCoreRowModel: getCoreRowModel(),
        getRowCanExpand: () => true,
        getExpandedRowModel: getExpandedRowModel(),
      });
      return (
        <DataTable table={table} columns={columns} renderSubComponent={({ row }) => <span>detail-{row.id}</span>} />
      );
    }
    render(<ExpandableWrapper />);

    fireEvent.keyDown(screen.getByText("Alice").closest("tr") as HTMLTableRowElement, { key: "Enter" });
    expect(screen.getByText("detail-0")).toBeInTheDocument();
  });

  it("does not expand when an interactive cell control is clicked", () => {
    const interactiveColumns = [
      columnHelper.accessor("id", { header: "ID" }),
      columnHelper.accessor("name", { header: "Name", cell: () => <button type="button">Edit</button> }),
    ];
    function InteractiveWrapper() {
      const table = useLegacyTable({
        data: DATA,
        columns: interactiveColumns,
        getCoreRowModel: getCoreRowModel(),
        getRowCanExpand: () => true,
        getExpandedRowModel: getExpandedRowModel(),
      });
      return (
        <DataTable
          table={table}
          columns={interactiveColumns}
          renderSubComponent={({ row }) => <span>detail-{row.id}</span>}
        />
      );
    }
    render(<InteractiveWrapper />);

    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    expect(screen.queryByText("detail-0")).not.toBeInTheDocument();

    fireEvent.keyDown(screen.getAllByRole("button", { name: "Edit" })[0], { key: "Enter" });
    expect(screen.queryByText("detail-0")).not.toBeInTheDocument();
  });

  it("applies meta.className in the draggable (DnD) path", () => {
    const metaColumns = [
      columnHelper.accessor("id", { header: "ID", meta: { className: "hidden lg:table-cell" } }),
      columnHelper.accessor("name", { header: "Name" }),
    ];
    function DndWrapper() {
      const table = useLegacyTable({ data: DATA, columns: metaColumns, getCoreRowModel: getCoreRowModel() });
      return <DataTable table={table} columns={metaColumns} dndEnabled />;
    }
    render(<DndWrapper />);
    expect(screen.getByText("1").closest("td")).toHaveClass("hidden", "lg:table-cell");
  });

  it("reorders rows with UUID row ids", async () => {
    const onReorder = vi.fn();
    const data: StringRow[] = [
      { id: "550e8400-e29b-41d4-a716-446655440000", name: "Alice" },
      { id: "550e8400-e29b-41d4-a716-446655440001", name: "Bob" },
      { id: "550e8400-e29b-41d4-a716-446655440002", name: "Carol" },
    ];
    dndEvents.dragEnd = { active: { id: data[0].id }, over: { id: data[2].id } };

    render(<StringWrapper data={data} onReorder={onReorder} />);
    screen.getByRole("button", { name: "trigger drag end" }).click();

    expect(onReorder).toHaveBeenCalledWith([data[1], data[2], data[0]]);
  });

  it("reorders rows with numeric string row ids", async () => {
    const onReorder = vi.fn();
    const data: StringRow[] = [
      { id: "1", name: "Alice" },
      { id: "2", name: "Bob" },
      { id: "3", name: "Carol" },
    ];
    dndEvents.dragEnd = { active: { id: data[0].id }, over: { id: data[2].id } };

    render(<StringWrapper data={data} onReorder={onReorder} />);
    screen.getByRole("button", { name: "trigger drag end" }).click();

    expect(onReorder).toHaveBeenCalledWith([data[1], data[2], data[0]]);
  });
});
