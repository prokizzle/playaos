import { vi } from "vitest";

export interface SupabaseQueryResult<T> {
  data: T | null;
  error: Error | null;
  count?: number | null;
}

type SupabaseChain<T> = {
  select: ReturnType<typeof vi.fn>;
  insert: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  upsert: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
  eq: ReturnType<typeof vi.fn>;
  neq: ReturnType<typeof vi.fn>;
  in: ReturnType<typeof vi.fn>;
  is: ReturnType<typeof vi.fn>;
  gte: ReturnType<typeof vi.fn>;
  lte: ReturnType<typeof vi.fn>;
  order: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
  range: ReturnType<typeof vi.fn>;
  single: ReturnType<typeof vi.fn>;
  maybeSingle: ReturnType<typeof vi.fn>;
  then: Promise<SupabaseQueryResult<T>>["then"];
  catch: Promise<SupabaseQueryResult<T>>["catch"];
  finally: Promise<SupabaseQueryResult<T>>["finally"];
};

export function result<T>(data: T, count?: number): SupabaseQueryResult<T> {
  return { data, error: null, count };
}

export function failure(message: string): SupabaseQueryResult<never> {
  return { data: null, error: new Error(message), count: null };
}

export function createChain<T>(finalResult: SupabaseQueryResult<T>): SupabaseChain<T> {
  const promise = Promise.resolve(finalResult);
  const chain = {} as SupabaseChain<T>;
  const chainMethods = [
    "select",
    "insert",
    "update",
    "upsert",
    "delete",
    "eq",
    "neq",
    "in",
    "is",
    "gte",
    "lte",
    "order",
    "limit",
    "range",
  ] as const;

  for (const method of chainMethods) {
    chain[method] = vi.fn(() => chain);
  }

  chain.single = vi.fn(() => promise);
  chain.maybeSingle = vi.fn(() => promise);
  const thenKey = "then";
  Object.defineProperties(chain, {
    [thenKey]: { value: promise.then.bind(promise) },
    catch: { value: promise.catch.bind(promise) },
    finally: { value: promise.finally.bind(promise) },
  });

  return chain;
}

export function createSupabaseMock(tableResults: Record<string, SupabaseQueryResult<unknown>>) {
  const from = vi.fn((table: string) => createChain(tableResults[table] ?? result(null)));
  const rpc = vi.fn((name: string) => Promise.resolve(tableResults[name] ?? result(null)));
  const storageFrom = vi.fn(() => ({
    download: vi.fn(() => Promise.resolve(result(null))),
    getPublicUrl: vi.fn(() => ({ data: { publicUrl: "" } })),
    list: vi.fn(() => Promise.resolve(result([]))),
    remove: vi.fn(() => Promise.resolve(result([]))),
    upload: vi.fn(() => Promise.resolve(result(null))),
  }));
  const client = {
    from,
    rpc,
    storage: {
      from: storageFrom,
    },
  };

  return { client, from, rpc, storageFrom };
}
