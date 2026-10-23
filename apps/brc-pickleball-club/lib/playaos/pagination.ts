// Collect every page from a PlayaOS cursor-paginated list endpoint.
// Keeping pagination here prevents individual pages from silently truncating
// at the API's default page size.
type Page<T> = {
  data: T[];
  nextCursor: string | null;
};

export async function listAll<T>(
  fetchPage: (cursor?: string) => Promise<Page<T>>,
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;

  do {
    const page = await fetchPage(cursor);
    items.push(...page.data);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);

  return items;
}

export async function findInPages<T>(
  fetchPage: (cursor?: string) => Promise<Page<T>>,
  predicate: (item: T) => boolean,
): Promise<T | undefined> {
  let cursor: string | undefined;

  do {
    const page = await fetchPage(cursor);
    const match = page.data.find(predicate);
    if (match) return match;
    cursor = page.nextCursor ?? undefined;
  } while (cursor);

  return undefined;
}
