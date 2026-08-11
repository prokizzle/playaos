"use no memo";
"use client";

import * as React from "react";

import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  type UniqueIdentifier,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { arrayMove, SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { flexRender } from "@tanstack/react-table";
import type { LegacyColumnDef, LegacyReactTable as TanStackTable } from "@tanstack/react-table/legacy";
import type { RowData } from "@tanstack/table-core";

import { DraggableRow } from "./draggable-row";

export interface DataTableProps<TData extends RowData, TValue> {
  table: TanStackTable<TData>;
  columns: LegacyColumnDef<TData, TValue>[];
  dndEnabled?: boolean;
  onReorder?: (newData: TData[]) => void;
  className?: string;
  emptyCell?: React.ReactNode;
}

function renderTableBody<TData extends RowData, TValue>({
  table,
  columns,
  dndEnabled,
  dataIds,
  emptyCell,
}: {
  table: TanStackTable<TData>;
  columns: LegacyColumnDef<TData, TValue>[];
  dndEnabled: boolean;
  dataIds: UniqueIdentifier[];
  emptyCell: React.ReactNode;
}) {
  if (!table.getRowModel().rows.length) {
    return (
      <tr>
        <td colSpan={columns.length}>{emptyCell ?? "No results."}</td>
      </tr>
    );
  }
  if (dndEnabled) {
    return (
      <SortableContext items={dataIds} strategy={verticalListSortingStrategy}>
        {table.getRowModel().rows.map((row) => (
          <DraggableRow key={row.id} row={row} />
        ))}
      </SortableContext>
    );
  }
  return table.getRowModel().rows.map((row) => (
    <tr key={row.id} data-state={row.getIsSelected() && "selected"}>
      {row.getVisibleCells().map((cell) => (
        <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
      ))}
    </tr>
  ));
}

export function DataTable<TData extends RowData, TValue>({
  table,
  columns,
  dndEnabled = false,
  onReorder,
  className,
  emptyCell,
}: DataTableProps<TData, TValue>) {
  const dataIds: UniqueIdentifier[] = table.getRowModel().rows.map((row) => row.id);
  const sortableId = React.useId();
  const sensors = useSensors(useSensor(MouseSensor, {}), useSensor(TouchSensor, {}), useSensor(KeyboardSensor, {}));

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (active && over && active.id !== over.id && onReorder) {
      const oldIndex = dataIds.indexOf(active.id);
      const newIndex = dataIds.indexOf(over.id);
      onReorder(arrayMove([...table.options.data], oldIndex, newIndex));
    }
  }

  const tableContent = (
    <div className={className}>
      <table>
        <thead>
          {table.getHeaderGroups().map((headerGroup) => (
            <tr key={headerGroup.id}>
              {headerGroup.headers.map((header) => (
                <th key={header.id} colSpan={header.colSpan}>
                  {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>{renderTableBody({ table, columns, dndEnabled, dataIds, emptyCell })}</tbody>
      </table>
    </div>
  );

  if (dndEnabled) {
    return (
      <DndContext
        collisionDetection={closestCenter}
        modifiers={[restrictToVerticalAxis]}
        onDragEnd={handleDragEnd}
        sensors={sensors}
        id={sortableId}
      >
        {tableContent}
      </DndContext>
    );
  }

  return tableContent;
}
