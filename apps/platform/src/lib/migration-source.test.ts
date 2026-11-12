// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  extractSourceSchema,
  extractTableNames,
  migrationSourceFetch,
  parseTableColumns,
  primaryKeyOf,
  verifyServiceRoleKey,
} from "./migration-source";

const SPEC = {
  definitions: {
    members: {
      required: ["id", "email"],
      properties: {
        id: { type: "string", format: "uuid" },
        email: { type: "string", format: "citext" },
        nickname: { type: "string" },
      },
    },
    applications: {
      required: ["id"],
      properties: { id: { type: "string", format: "uuid" }, year: { type: "integer" } },
    },
  },
};

describe("extractTableNames", () => {
  it("returns table names sorted", () => {
    expect(extractTableNames(SPEC)).toEqual(["applications", "members"]);
  });
  it("returns [] when the spec has no (or a malformed) definitions object", () => {
    expect(extractTableNames({})).toEqual([]);
    expect(extractTableNames(null)).toEqual([]);
    expect(extractTableNames("not a spec")).toEqual([]);
    expect(extractTableNames({ definitions: [] })).toEqual([]); // array, not an object map
  });
});

describe("parseTableColumns", () => {
  it("parses name/type/format, infers nullability from required, and sorts columns by name", () => {
    expect(parseTableColumns(SPEC.definitions.members)).toEqual([
      { name: "email", type: "string", format: "citext", nullable: false },
      { name: "id", type: "string", format: "uuid", nullable: false },
      { name: "nickname", type: "string", format: undefined, nullable: true },
    ]);
  });
  it("defaults a missing type to 'unknown' and treats absent required as all-nullable", () => {
    expect(parseTableColumns({ properties: { x: {} } })).toEqual([
      { name: "x", type: "unknown", format: undefined, nullable: true },
    ]);
  });
  it("returns [] for missing, array, or non-object properties", () => {
    expect(parseTableColumns({})).toEqual([]);
    expect(parseTableColumns(null)).toEqual([]);
    expect(parseTableColumns([])).toEqual([]); // array definition
    expect(parseTableColumns({ properties: ["x"] })).toEqual([]); // array properties
  });
});

describe("extractSourceSchema", () => {
  it("returns sorted tables, each with its parsed columns", () => {
    const schema = extractSourceSchema(SPEC);
    expect(schema.map((t) => t.name)).toEqual(["applications", "members"]);
    expect(schema[0].columns.map((c) => c.name)).toEqual(["id", "year"]);
    expect(schema[1].columns.find((c) => c.name === "email")?.nullable).toBe(false);
    expect(schema[1].columns.find((c) => c.name === "nickname")?.nullable).toBe(true);
  });
  it("returns [] for a spec with no definitions", () => {
    expect(extractSourceSchema(null)).toEqual([]);
  });
});

describe("primaryKeyOf", () => {
  const PK = "Note:\nThis is a Primary Key.<pk/>";
  const spec = {
    definitions: {
      member_camp_years: {
        properties: { year: { description: PK }, member_id: { description: PK }, status: { description: "x" } },
      },
      a_view: { properties: { id: { type: "string" } } },
    },
  };

  it("reads every key column PostgREST marks, sorted", () => {
    expect(primaryKeyOf(spec, "member_camp_years")).toEqual(["member_id", "year"]);
  });

  it("is empty for a table without a key, an absent table, or no spec", () => {
    expect(primaryKeyOf(spec, "a_view")).toEqual([]);
    expect(primaryKeyOf(spec, "absent")).toEqual([]);
    expect(primaryKeyOf(null, "members")).toEqual([]);
  });
});

function resp(init: { status?: number; type?: string }): Response {
  const status = init.status ?? 200;
  return { status, ok: status >= 200 && status < 300, type: init.type ?? "default" } as unknown as Response;
}

describe("migrationSourceFetch", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("builds the rest/v1 URL, adds auth headers + manual redirect, and returns the response on success", async () => {
    const fetchMock = vi.fn().mockResolvedValue(resp({ status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await migrationSourceFetch("https://abcd.supabase.co", "svc", "members?select=*", {
      method: "HEAD",
      headers: { prefer: "count=exact" },
    });

    expect(result).toMatchObject({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://abcd.supabase.co/rest/v1/members?select=*");
    expect(init.method).toBe("HEAD");
    expect(init.redirect).toBe("manual");
    expect(init.headers).toMatchObject({
      apikey: "svc",
      authorization: "Bearer svc",
      prefer: "count=exact",
    });
  });

  it("does not let a caller override the service-role auth headers", async () => {
    const fetchMock = vi.fn().mockResolvedValue(resp({ status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await migrationSourceFetch("https://x.supabase.co", "real-key", "", {
      headers: { apikey: "attacker", authorization: "Bearer attacker" },
    });

    const headers = fetchMock.mock.calls[0][1].headers;
    expect(headers.apikey).toBe("real-key");
    expect(headers.authorization).toBe("Bearer real-key");
  });

  it("reports a redirect (opaqueredirect or 3xx) without following it", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resp({ status: 0, type: "opaqueredirect" })));
    expect(await migrationSourceFetch("https://x.supabase.co", "k", "")).toEqual({ ok: false, reason: "redirected" });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resp({ status: 307 })));
    expect(await migrationSourceFetch("https://x.supabase.co", "k", "")).toEqual({ ok: false, reason: "redirected" });
  });

  it("reports a rejected key on 401/403", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resp({ status: 401 })));
    expect(await migrationSourceFetch("https://x.supabase.co", "k", "")).toEqual({ ok: false, reason: "unauthorized" });
  });

  it("reports unreachable on a network error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")));
    expect(await migrationSourceFetch("https://x.supabase.co", "k", "")).toEqual({ ok: false, reason: "unreachable" });
  });

  it("rethrows an AbortError as-is instead of masking it as unreachable", async () => {
    const abortError = new DOMException("aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abortError));

    await expect(migrationSourceFetch("https://x.supabase.co", "k", "")).rejects.toBe(abortError);
  });

  it("reports a network error as unreachable even when the signal is aborted (no abort/network race)", async () => {
    const controller = new AbortController();
    controller.abort();
    // A real network failure (TypeError) coincident with an aborted signal must not be rethrown.
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));

    expect(await migrationSourceFetch("https://x.supabase.co", "k", "", { signal: controller.signal })).toEqual({
      ok: false,
      reason: "unreachable",
    });
  });
});

// Copilot 4550242101: only a key that bypasses RLS may list auth users.
describe("verifyServiceRoleKey", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("passes a key GoTrue's admin API answers with 200, and asks for one user", async () => {
    const fetchMock = vi.fn().mockResolvedValue(resp({ status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(verifyServiceRoleKey("https://x.supabase.co", "svc")).resolves.toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x.supabase.co/auth/v1/admin/users?page=1&per_page=1");
    expect(init).toMatchObject({ method: "GET", redirect: "manual", headers: { apikey: "svc" } });
  });

  it.each([
    ["a rejected key (401)", () => resp({ status: 401 }), "not a service role key"],
    ["a rejected key (403)", () => resp({ status: 403 }), "not a service role key"],
    ["a server error", () => resp({ status: 500 }), "could not be verified"],
    ["a missing endpoint", () => resp({ status: 404 }), "could not be verified"],
    ["a redirect", () => resp({ status: 0, type: "opaqueredirect" }), "could not be verified"],
  ])("refuses %s with source_key_not_service_role", async (_label, response, message) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response()));
    await expect(verifyServiceRoleKey("https://x.supabase.co", "svc")).resolves.toEqual({
      ok: false,
      reason: "source_key_not_service_role",
      error: expect.stringContaining(message),
    });
  });

  it("refuses, not passes, on a transport error, and logs neither the key nor a body", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNRESET")));
    const result = await verifyServiceRoleKey("https://x.supabase.co", "secret-svc-key");
    expect(result).toMatchObject({ ok: false, reason: "source_key_not_service_role" });
    expect(JSON.stringify(result)).not.toContain("secret-svc-key");
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
