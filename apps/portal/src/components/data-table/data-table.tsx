import { type ColumnDef, flexRender, type Table as TanStackTable } from "@tanstack/react-table";

interface DataTableProps<TData, TValue> {
  table: TanStackTable<TData>;
  columns: ColumnDef<TData, TValue>[];
}

function renderTableBody<TData>({ table }: { table: TanStackTable<TData> }) {
  if (!table.getRowModel().rows.length) {
    return (
      <tr>
        <td colSpan={table.getVisibleLeafColumns().length} className="h-24 text-center">
          No results.
        </td>
      </tr>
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

export function DataTable<TData, TValue>({ table, columns: _columns }: DataTableProps<TData, TValue>) {
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead className="sticky top-0 z-10 bg-base-200">
          {table.getHeaderGroups().map((headerGroup) => (
            <tr key={headerGroup.id}>
              {headerGroup.headers.map((header) => {
                return (
                  <th key={header.id} colSpan={header.colSpan}>
                    {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody className="**:data-[slot=table-cell]:first:w-8">{renderTableBody({ table })}</tbody>
      </table>
    </div>
  );
}
