// @vitest-environment node
/**
 * The shared source reader never treats a short or shifted read as the whole table
 * (playa-0i3qp.11.5.13, rounds ten to twelve). A keyed table is read by keyset paging between two
 * exact counts; verification adds a keys-only second pass.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SourceRow } from "./migration-runner";
import { readSourceRows, type SourceConnection, type SourceKeys, sourceKeysFromSpec } from "./migration-source-read";

const BASE = "https://abcd.supabase.co";
const KEY = "svc-key";
const ID_KEY: SourceKeys = async () => ["id"];
const NO_KEY: SourceKeys = async () => [];
const conn = (keys: SourceKeys = ID_KEY): SourceConnection => ({ baseUrl: BASE, serviceRoleKey: KEY, keys });

const id = (n: number) => `r${String(n).padStart(4, "0")}`;
const idsOf = (rows: SourceRow[]) => rows.map((row) => row.id);

function response(body: unknown, contentRange: string | null): Response {
  const headers = new Headers();
  if (contentRange !== null) headers.set("content-range", contentRange);
  return { status: 206, ok: true, type: "default", headers, json: async () => body } as unknown as Response;
}

/** The `id` after which a keyset page starts, from its `or=(id.gt."…")` filter. */
function cursorOf(url: string): string | null {
  const filter = new URL(url).searchParams.get("or");
  const match = filter?.match(/^\(id\.gt\."((?:[^"\\]|\\.)*)"\)$/);
  return match?.[1] ?? null;
}

interface SourceHooks {
  /** After the `n`th page (0-based) of any pass is served. */
  afterPage?: (n: number, rows: SourceRow[]) => void;
  /** After the `n`th count (0-based) is served. */
  afterCount?: (n: number, rows: SourceRow[]) => void;
}

/** A PostgREST table keyed by `id` whose `max-rows` caps each page at `cap`, written to by `hooks`. */
function keyedSource(initial: number, cap: number, hooks: SourceHooks = {}) {
  const rows: SourceRow[] = Array.from({ length: initial }, (_, i) => ({ id: id(i), n: i }));
  const served: string[] = [];
  let pages = 0;
  let counts = 0;
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    if (init.method === "HEAD") {
      const reply = response(null, `*/${rows.length}`);
      hooks.afterCount?.(counts++, rows);
      return reply;
    }
    const after = cursorOf(url);
    const keysOnly = new URL(url).searchParams.get("select") === "id";
    const page = rows
      .filter((row) => after === null || String(row.id) > after)
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))
      .slice(0, cap)
      .map((row) => (keysOnly ? { id: row.id } : { ...row }));
    served.push(...page.map((row) => String(row.id)));
    const reply = response(page, null);
    hooks.afterPage?.(pages++, rows);
    return reply;
  });
  return { fetchMock, served, rows };
}

const pageCalls = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.filter(([, init]) => (init as RequestInit).method !== "HEAD").map(([url]) => String(url));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("readSourceRows, keyed", () => {
  it("reads all 1,500 rows from a source capped at 500 per page, by key", async () => {
    const { fetchMock } = keyedSource(1500, 500);
    vi.stubGlobal("fetch", fetchMock);

    const rows = await readSourceRows(conn(), "members");

    expect(idsOf(rows)).toEqual(Array.from({ length: 1500 }, (_, i) => id(i)));
    const pages = pageCalls(fetchMock);
    expect(pages).toHaveLength(4);
    expect(pages[0]).toBe(`${BASE}/rest/v1/members?select=*&order=id.asc&limit=1000`);
    expect(cursorOf(pages[1] ?? "")).toBe(id(499));
    // A count before the first page and after the last.
    expect(fetchMock.mock.calls.map(([, init]) => (init as RequestInit).method ?? "GET")).toEqual([
      "HEAD",
      "GET",
      "GET",
      "GET",
      "GET",
      "HEAD",
    ]);
  });

  it("reads an empty table", async () => {
    const { fetchMock } = keyedSource(0, 500);
    vi.stubGlobal("fetch", fetchMock);

    await expect(readSourceRows(conn(), "members")).resolves.toEqual([]);
  });

  // Copilot round twelve: read A–C of A–F, then A is deleted and G appended. Offset paging would
  // return E, F, G and never D; keyset paging still reads D, and the counts refuse the moved set.
  it("still reads D when A is deleted and G appended mid-read, and refuses the read", async () => {
    const { fetchMock, served } = keyedSource(6, 3, {
      afterPage: (n, rows) => {
        if (n !== 0) return;
        rows.splice(0, 1);
        rows.push({ id: id(6), n: 6 });
      },
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(readSourceRows(conn(), "members")).rejects.toMatchObject({
      reason: "source_read_unstable",
      table: "members",
    });
    expect(served).toContain(id(3));
  });

  it("refuses a read when a row is inserted before the cursor", async () => {
    const { fetchMock } = keyedSource(6, 3, {
      afterPage: (n, rows) => {
        if (n === 0) rows.unshift({ id: `${id(0)}a`, n: -1 });
      },
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(readSourceRows(conn(), "members")).rejects.toMatchObject({
      reason: "source_read_unstable",
      message: expect.stringContaining("moved from 6 to 7"),
    });
  });

  it("refuses a read that returns the same key twice", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) =>
        init.method === "HEAD" ? response(null, "*/2") : response([{ id: id(0) }, { id: id(0) }], null),
      ),
    );

    await expect(readSourceRows(conn(), "members")).rejects.toMatchObject({
      reason: "source_read_unstable",
      message: expect.stringContaining("repeated a row"),
    });
  });

  it("fails when the source reports no row count", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => response([], null)),
    );

    await expect(readSourceRows(conn(), "members")).rejects.toMatchObject({ reason: "source_read_truncated" });
  });

  it("pages a composite key by row-value comparison", async () => {
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (init.method === "HEAD") return response(null, "*/1");
      return response(new URL(url).searchParams.has("or") ? [] : [{ member_id: 'm"1', year: 2024 }], null);
    });
    vi.stubGlobal("fetch", fetchMock);

    await readSourceRows(
      conn(async () => ["member_id", "year"]),
      "member_camp_years",
    );

    const [first, second] = pageCalls(fetchMock);
    expect(first).toContain("order=member_id.asc,year.asc");
    expect(new URL(second ?? "").searchParams.get("or")).toBe(
      '(member_id.gt."m\\"1",and(member_id.eq."m\\"1",year.gt."2024"))',
    );
  });

  it("refuses a key value the page filter cannot carry", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) =>
        init.method === "HEAD" ? response(null, "*/1") : response([{ id: null }], null),
      ),
    );

    await expect(readSourceRows(conn(), "members")).rejects.toMatchObject({ reason: "source_no_primary_key" });
  });

  // Copilot round thirteen: an int8 past 2^53 decodes rounded; mid-page it would still build a cursor
  // from the page's last key and pass both counts, recording a wrong source id.
  it("refuses an unsafe integer key in the middle of a page, naming the table", async () => {
    const page = [{ id: 1 }, { id: 2 ** 53 + 2 }, { id: 3 }];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        if (init.method === "HEAD") return response(null, "*/3");
        return response(new URL(url).searchParams.has("or") ? [] : page, null);
      }),
    );

    await expect(readSourceRows(conn(), "members")).rejects.toMatchObject({
      reason: "source_no_primary_key",
      table: "members",
      message: expect.stringContaining('"members"'),
    });
  });
});

describe("readSourceRows, verified", () => {
  it("accepts a stable source after a keys-only second pass", async () => {
    const { fetchMock } = keyedSource(1200, 500);
    vi.stubGlobal("fetch", fetchMock);

    await expect(readSourceRows(conn(), "members", { verify: true })).resolves.toHaveLength(1200);
    const keysOnly = pageCalls(fetchMock).filter((url) => new URL(url).searchParams.get("select") === "id");
    expect(keysOnly).toHaveLength(4);
  });

  it("refuses when the second pass finds a different key set", async () => {
    const { fetchMock } = keyedSource(6, 3, {
      afterCount: (n, rows) => {
        if (n !== 1) return;
        rows.splice(1, 1);
        rows.push({ id: id(9), n: 9 });
      },
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(readSourceRows(conn(), "members", { verify: true })).rejects.toMatchObject({
      reason: "source_read_unstable",
      message: expect.stringContaining("second pass"),
    });
  });

  it("refuses an unsafe integer key in the middle of a keys-only page", async () => {
    const page = [{ id: 1 }, { id: 2 }, { id: 3 }];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        if (init.method === "HEAD") return response(null, "*/3");
        if (new URL(url).searchParams.has("or")) return response([], null);
        const keysOnly = new URL(url).searchParams.get("select") === "id";
        return response(keysOnly ? [{ id: 1 }, { id: 2 ** 53 + 2 }, { id: 3 }] : page, null);
      }),
    );

    await expect(readSourceRows(conn(), "members", { verify: true })).rejects.toMatchObject({
      reason: "source_no_primary_key",
      table: "members",
    });
  });

  it("does not make the second pass for an import read", async () => {
    const { fetchMock } = keyedSource(3, 500);
    vi.stubGlobal("fetch", fetchMock);

    await readSourceRows(conn(), "members");
    expect(pageCalls(fetchMock).some((url) => new URL(url).searchParams.get("select") === "id")).toBe(false);
  });
});

describe("readSourceRows, keyless", () => {
  const keyless = (rows: number, contentRange: string | null) =>
    vi.fn(async (_url: string) =>
      response(
        Array.from({ length: rows }, (_, i) => ({ n: i })),
        contentRange,
      ),
    );

  it("reads a keyless table that fits in one page, in one request", async () => {
    const fetchMock = keyless(3, "0-2/3");
    vi.stubGlobal("fetch", fetchMock);

    await expect(readSourceRows(conn(NO_KEY), "givebutter_active_tier")).resolves.toHaveLength(3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${BASE}/rest/v1/givebutter_active_tier?select=*`);
  });

  it("refuses a keyless table that needs a second page, naming it", async () => {
    vi.stubGlobal("fetch", keyless(500, "0-499/1500"));

    await expect(readSourceRows(conn(NO_KEY), "a_view")).rejects.toMatchObject({
      reason: "source_no_primary_key",
      table: "a_view",
      message: expect.stringContaining('"a_view"'),
    });
  });

  it("fails a keyless read with no row count", async () => {
    vi.stubGlobal("fetch", keyless(3, null));

    await expect(readSourceRows(conn(NO_KEY), "a_view")).rejects.toMatchObject({ reason: "source_read_truncated" });
  });
});

describe("sourceKeysFromSpec", () => {
  const spec = {
    definitions: {
      members: {
        properties: {
          id: { type: "string", description: "Note:\nThis is a Primary Key.<pk/>" },
          email: { type: "string" },
        },
      },
      a_view: { properties: { id: { type: "string" } } },
    },
  };
  const specResponse = (body: unknown, ok = true) =>
    ({ status: ok ? 200 : 500, ok, type: "default", headers: new Headers(), json: async () => body }) as Response;

  it("reads each table's key from one spec fetch", async () => {
    const fetchMock = vi.fn().mockResolvedValue(specResponse(spec));
    vi.stubGlobal("fetch", fetchMock);
    const keys = sourceKeysFromSpec(BASE, KEY);

    await expect(keys("members")).resolves.toEqual(["id"]);
    await expect(keys("a_view")).resolves.toEqual([]);
    await expect(keys("absent")).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fails the read when the spec cannot be fetched, and retries on the next read", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(specResponse({}, false)).mockResolvedValueOnce(specResponse(spec));
    vi.stubGlobal("fetch", fetchMock);
    const keys = sourceKeysFromSpec(BASE, KEY);

    await expect(keys("members")).rejects.toThrow(/500/);
    await expect(keys("members")).resolves.toEqual(["id"]);
  });
});
