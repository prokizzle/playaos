"use no memo";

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
import { getMetaClassName } from "./get-meta-class-name";

export { getMetaClassName } from "./get-meta-class-name";

interface DataTableProps<TData extends RowData, TValue> {
  table: TanStackTable<TData>;
  columns: LegacyColumnDef<TData, TValue>[];
  dndEnabled?: boolean;
  onReorder?: (newData: TData[]) => void;
  /** Prefer dropdown escape over x-scroll: true uses overflow-visible (menus aren't clipped).
   * Wide tables that need both scroll and menus should hide columns via meta.className instead. */
  overflowVisible?: boolean;
}

function renderTableBody<TData extends RowData>({
  table,
  dndEnabled,
  dataIds,
}: {
  table: TanStackTable<TData>;
  dndEnabled: boolean;
  dataIds: UniqueIdentifier[];
}) {
  if (!table.getRowModel().rows.length) {
    return (
      <tr>
        <td colSpan={table.getVisibleLeafColumns().length} className="h-24 text-center">
          No results.
        </td>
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
      {row.getVisibleCells().map((cell) => {
        const metaClassName = getMetaClassName(cell.column.columnDef.meta);
        return (
          <td key={cell.id} className={metaClassName}>
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </td>
        );
      })}
    </tr>
  ));
}

export function DataTable<TData extends RowData, TValue>({
  table,
  dndEnabled = false,
  onReorder,
  overflowVisible = false,
}: DataTableProps<TData, TValue>) {
  const dataIds: UniqueIdentifier[] = table.getRowModel().rows.map((row) => Number(row.id) as UniqueIdentifier);
  const sortableId = React.useId();
  const sensors = useSensors(useSensor(MouseSensor, {}), useSensor(TouchSensor, {}), useSensor(KeyboardSensor, {}));

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (active && over && active.id !== over.id && onReorder) {
      const oldIndex = dataIds.indexOf(active.id);
      const newIndex = dataIds.indexOf(over.id);

      // Call parent with new data order (parent manages state)
      const newData = arrayMove([...table.options.data], oldIndex, newIndex);
      onReorder(newData);
    }
  }

  const tableContent = (
    <div className={overflowVisible ? "overflow-visible" : "overflow-x-auto"}>
      <table className="table">
        <thead className="sticky top-0 z-10 bg-base-200">
          {table.getHeaderGroups().map((headerGroup) => (
            <tr key={headerGroup.id}>
              {headerGroup.headers.map((header) => {
                const metaClassName = getMetaClassName(header.column.columnDef.meta);
                return (
                  <th key={header.id} colSpan={header.colSpan} className={metaClassName}>
                    {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody className="**:data-[slot=table-cell]:first:w-8">{renderTableBody({ table, dndEnabled, dataIds })}</tbody>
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
