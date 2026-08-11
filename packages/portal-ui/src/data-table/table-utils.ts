"use no memo";

import type { LegacyColumnDef } from "@tanstack/react-table/legacy";
import type { RowData } from "@tanstack/table-core";

import { dragColumn } from "./drag-column";

export function withDndColumn<T extends RowData>(columns: LegacyColumnDef<T>[]): LegacyColumnDef<T>[] {
  return [dragColumn as LegacyColumnDef<T>, ...columns];
}
