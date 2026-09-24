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
import type { LegacyColumnDef, LegacyRow, LegacyReactTable as TanStackTable } from "@tanstack/react-table/legacy";
import type { RowData } from "@tanstack/table-core";

import { DraggableRow } from "./draggable-row";
import { getMetaClassName } from "./table-utils";

export { getMetaClassName } from "./table-utils";

// Interactive descendants of a row must not toggle expansion when clicked.
const INTERACTIVE_TARGET =
  "a, button, input, select, textarea, [role='button'], [role='link'], [data-row-toggle='ignore']";

function isInteractiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(INTERACTIVE_TARGET) != null;
}

export interface DataTableProps<TData extends RowData, TValue> {
  table: TanStackTable<TData>;
  columns: LegacyColumnDef<TData, TValue>[];
  dndEnabled?: boolean;
  onReorder?: (newData: TData[]) => void;
  className?: string;
  emptyCell?: React.ReactNode;
  /**
   * Render into `overflow-visible` instead of `overflow-x-auto`. Needed when
   * cells contain dropdowns/selects that would otherwise be clipped.
   */
  overflowVisible?: boolean;
  /**
   * Expandable sub-rows. Rendered only in the non-DnD path; mutually
   * exclusive with `dndEnabled`.
   */
  renderSubComponent?: (props: { row: LegacyRow<TData> }) => React.ReactNode;
}

function renderTableBody<TData extends RowData, TValue>({
  table,
  columns,
  dndEnabled,
  dataIds,
  emptyCell,
  renderSubComponent,
}: {
  table: TanStackTable<TData>;
  columns: LegacyColumnDef<TData, TValue>[];
  dndEnabled: boolean;
  dataIds: UniqueIdentifier[];
  emptyCell: React.ReactNode;
  renderSubComponent?: (props: { row: LegacyRow<TData> }) => React.ReactNode;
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
    <React.Fragment key={row.id}>
      <tr
        data-state={row.getIsSelected() && "selected"}
        className={renderSubComponent ? "hover cursor-pointer" : undefined}
        aria-expanded={renderSubComponent ? row.getIsExpanded() : undefined}
        tabIndex={renderSubComponent ? 0 : undefined}
        onClick={
          renderSubComponent
            ? (event) => {
                if (!isInteractiveTarget(event.target)) row.toggleExpanded();
              }
            : undefined
        }
        onKeyDown={
          renderSubComponent
            ? (event) => {
                if ((event.key === "Enter" || event.key === " ") && !isInteractiveTarget(event.target)) {
                  event.preventDefault();
                  row.toggleExpanded();
                }
              }
            : undefined
        }
      >
        {row.getVisibleCells().map((cell) => (
          <td key={cell.id} className={getMetaClassName(cell.column.columnDef.meta)}>
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </td>
        ))}
      </tr>
      {renderSubComponent && row.getIsExpanded() && (
        <tr>
          <td colSpan={row.getVisibleCells().length} className="p-0">
            {renderSubComponent({ row })}
          </td>
        </tr>
      )}
    </React.Fragment>
  ));
}

export function DataTable<TData extends RowData, TValue>({
  table,
  columns,
  dndEnabled = false,
  onReorder,
  className,
  emptyCell,
  overflowVisible = false,
  renderSubComponent,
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
    <div className={[overflowVisible ? "overflow-visible" : "overflow-x-auto", className].filter(Boolean).join(" ")}>
      <table>
        <thead>
          {table.getHeaderGroups().map((headerGroup) => (
            <tr key={headerGroup.id}>
              {headerGroup.headers.map((header) => (
                <th key={header.id} colSpan={header.colSpan} className={getMetaClassName(header.column.columnDef.meta)}>
                  {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>{renderTableBody({ table, columns, dndEnabled, dataIds, emptyCell, renderSubComponent })}</tbody>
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
