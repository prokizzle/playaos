/**
 * Per-column class hook. Column defs may set `meta.className` to control the
 * `<th>` / `<td>` directly — the established pattern for responsive column
 * hiding (e.g. `meta: { className: "hidden lg:table-cell" }`).
 */
export function getMetaClassName(meta: unknown): string | undefined {
  return (meta as { className?: string } | undefined)?.className;
}
