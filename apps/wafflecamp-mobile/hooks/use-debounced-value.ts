import { useEffect, useState } from 'react';

/**
 * Returns a debounced copy of `value` that only updates after `delayMs` of no
 * changes. Use to keep an input responsive while deferring expensive work
 * (e.g. a full-text SQL query) until the user stops typing.
 */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  // Wrap in `() => value` so React stores the value as-is even when T is a
  // function type (a bare function would be treated as an initializer/updater).
  const [debounced, setDebounced] = useState<T>(() => value);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(() => value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);

  return debounced;
}
