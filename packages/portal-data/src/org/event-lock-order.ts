/**
 * Event ids in the order PostgreSQL locks them: lowercased, deduplicated, ascending.
 *
 * Writers that lock several events take them in ascending id order so no two can each hold an id
 * the other waits for (context/knowledge/patterns/event-row-lock-order.md). Callers accept
 * uppercase UUIDs, and a JavaScript sort of mixed-case strings disagrees with uuid order ("B…"
 * sorts before "a…"), so every id is lowercased before it is compared. Lowercase canonical UUIDs
 * sort lexically in the same order as the uuid type.
 */
export function eventIdsInLockOrder(ids: Iterable<string>): string[] {
  return [...new Set([...ids].map((id) => id.toLowerCase()))].sort();
}
