import { createElement, Fragment, type ReactNode } from "react";

import { getCoreRowModel, legacyCreateColumnHelper, useLegacyTable } from "@tanstack/react-table/legacy";
import { render, screen } from "@testing-library/react";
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
