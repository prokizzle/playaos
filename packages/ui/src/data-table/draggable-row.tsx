"use no memo";
"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { flexRender } from "@tanstack/react-table";
import type { LegacyRow } from "@tanstack/react-table/legacy";
import type { RowData } from "@tanstack/table-core";

import { getMetaClassName } from "./table-utils";

export function DraggableRow<TData extends RowData>({ row }: { row: LegacyRow<TData> }) {
  const { transform, transition, setNodeRef, isDragging, attributes, listeners } = useSortable({
    id: row.id,
  });
  return (
    <tr
      data-state={row.getIsSelected() && "selected"}
      data-dragging={isDragging}
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition: transition,
      }}
      {...attributes}
      {...listeners}
    >
      {row.getVisibleCells().map((cell) => (
        <td key={cell.id} className={getMetaClassName(cell.column.columnDef.meta)}>
          {flexRender(cell.column.columnDef.cell, cell.getContext())}
        </td>
      ))}
    </tr>
  );
}
