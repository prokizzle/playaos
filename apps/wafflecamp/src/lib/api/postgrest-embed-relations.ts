/** PostgREST can return a single child row or an array for a one-to-many resource embed. */
export const asOneToManyRows = <T>(rel: T | T[] | null | undefined): T[] => {
  if (rel == null) {
    return [];
  }
  return Array.isArray(rel) ? rel : [rel];
};
