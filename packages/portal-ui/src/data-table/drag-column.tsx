"use no memo";

import { useSortable } from "@dnd-kit/sortable";
import type { LegacyColumnDef } from "@tanstack/react-table/legacy";
import { GripVertical } from "lucide-react";

function DragHandle({ id }: { id: number }) {
  const { attributes, listeners } = useSortable({
    id,
  });

  return (
    <button
      type="button"
      {...attributes}
      {...listeners}
      className="btn btn-ghost btn-sm btn-square text-base-content/60 hover:bg-transparent"
    >
      <GripVertical className="size-3 text-base-content/60" />
      <span className="sr-only">Drag to reorder</span>
    </button>
  );
}

export const dragColumn: LegacyColumnDef<{ id: number }> = {
  id: "drag",
  header: () => null,
  cell: ({ row }) => <DragHandle id={row.original.id} />,
  enableSorting: false,
  enableHiding: false,
};
