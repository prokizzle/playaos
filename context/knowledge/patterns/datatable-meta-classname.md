# Pattern: DataTable column `meta.className`

## When

Hiding or restyling table columns at breakpoints without removing them from the
column definition (so sorting/API mapping stay intact).

## How

Set `meta: { className: "hidden sm:table-cell" }` (or similar Tailwind display
utilities) on a TanStack `ColumnDef`. `DataTable` / `DraggableRow` apply that
class to both `<th>` and `<td>` via `getMetaClassName`.

```ts
{
  accessorKey: "email",
  header: ({ column }) => <DataTableColumnHeader column={column} title="Email" />,
  meta: { className: "hidden lg:table-cell" },
}
```

Pass `overflowVisible` on `DataTable` when per-row dropdown menus would otherwise
be clipped by `overflow-x-auto`.

## Canonical

- Helper: `packages/portal-ui/src/data-table/get-meta-class-name.ts`
- Consumer: `apps/portal/src/app/admin/members/members-columns.tsx`
