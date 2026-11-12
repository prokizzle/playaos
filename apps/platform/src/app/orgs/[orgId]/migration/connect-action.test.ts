// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/platform-auth", () => ({
  requirePlatformUser: vi.fn().mockResolvedValue({ id: "user-1", email: "a@b.co", firstName: "A", lastName: "B" }),
  requireOrgAccess: vi.fn().mockResolvedValue({ id: "org-1", name: "Camp", slug: "camp" }),
}));

vi.mock("@/lib/migration-session", () => ({
  createMigrationSession: vi.fn().mockResolvedValue("sealed-handle"),
  openMigrationSession: vi.fn(),
}));

import { createMigrationSession, openMigrationSession } from "@/lib/migration-session";
import { normalizeSourceUrl, parseContentRangeCount } from "@/lib/migration-source";
import { requireOrgAccess } from "@/lib/platform-auth";

import { connectMigrationSource, getSourceSchema } from "./connect-action";

/** Build a HEAD Response stub with a count Content-Range header. */
function countResponse(count: number, status = 206): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers({ "content-range": `0-0/${count}` }),
  } as unknown as Response;
}

function statusResponse(status: number): Response {
  return { status, ok: status >= 200 && status < 300, headers: new Headers() } as unknown as Response;
}

/** Build a GET Response stub for the PostgREST OpenAPI root listing the given tables. */
function openApiResponse(tableNames: string[]): Response {
  const definitions = Object.fromEntries(tableNames.map((name) => [name, {}]));
  return {
    status: 200,
    ok: true,
    type: "default",
    headers: new Headers(),
    json: () => Promise.resolve({ definitions }),
  } as unknown as Response;
}

/** Route a mocked fetch: OpenAPI root for the GET /rest/v1/ introspection, count for HEAD probes. */
function routeFetch(tableNames: string[], counts: Record<string, number> = {}) {
  return vi.fn().mockImplementation((url: string, init?: { method?: string }) => {
    if (init?.method === "HEAD") {
      const table = tableNames.find((name) => url.includes(`/rest/v1/${name}?`));
      return Promise.resolve(countResponse(table ? (counts[table] ?? 0) : 0));
    }
    return Promise.resolve(openApiResponse(tableNames));
  });
}

const ORG_ID = "org-1";
const VALID_INPUT = {
  projectUrl: "https://source.supabase.co",
  serviceRoleKey: "service-role-key",
};

describe("parseContentRangeCount", () => {
  it("reads the total after the slash", () => {
    expect(parseContentRangeCount("0-0/42")).toBe(42);
    expect(parseContentRangeCount("0-24/1000")).toBe(1000);
  });
  it("returns null for unknown or missing totals", () => {
    expect(parseContentRangeCount("*/*")).toBeNull();
    expect(parseContentRangeCount("0-0/*")).toBeNull();
    expect(parseContentRangeCount(null)).toBeNull();
    expect(parseContentRangeCount("garbage")).toBeNull();
  });
});

describe("normalizeSourceUrl", () => {
  it("returns the bare origin for https Supabase subdomains", () => {
    expect(normalizeSourceUrl("https://abcdefgh.supabase.co")).toBe("https://abcdefgh.supabase.co");
    expect(normalizeSourceUrl("https://abcdefgh.supabase.co/")).toBe("https://abcdefgh.supabase.co");
    expect(normalizeSourceUrl("https://ABCDEFGH.supabase.co")).toBe("https://abcdefgh.supabase.co");
    expect(normalizeSourceUrl("https://abcdefgh.supabase.co.")).toBe("https://abcdefgh.supabase.co"); // trailing dot
  });
  it("returns null for SSRF targets, non-Supabase hosts, and non-origin URLs", () => {
    expect(normalizeSourceUrl("http://abcdefgh.supabase.co")).toBeNull(); // not https
    expect(normalizeSourceUrl("https://169.254.169.254")).toBeNull(); // cloud metadata
    expect(normalizeSourceUrl("https://127.0.0.1")).toBeNull(); // loopback
    expect(normalizeSourceUrl("https://10.0.0.5")).toBeNull(); // RFC1918
    expect(normalizeSourceUrl("https://supabase.co")).toBeNull(); // bare apex
    expect(normalizeSourceUrl("https://evil.com")).toBeNull();
    expect(normalizeSourceUrl("https://abcdefgh.supabase.co.attacker.com")).toBeNull(); // suffix spoof
    expect(normalizeSourceUrl("https://abcdefgh.supabase.co/rest/v1")).toBeNull(); // path not allowed
    expect(normalizeSourceUrl("https://abcdefgh.supabase.co?x=1")).toBeNull(); // query not allowed
    expect(normalizeSourceUrl("https://user:pass@abcdefgh.supabase.co")).toBeNull(); // userinfo
    expect(normalizeSourceUrl("https://abcdefgh.supabase.co:444")).toBeNull(); // explicit port
    expect(normalizeSourceUrl("not-a-url")).toBeNull();
  });
});

describe("connectMigrationSource", () => {
  beforeEach(() => {
    vi.mocked(requireOrgAccess).mockResolvedValue({ id: "org-1", name: "Camp", slug: "camp" });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("discovers the source's tables, counts them, and returns a sealed handle", async () => {
    const fetchMock = routeFetch(["profiles", "member_camp_years", "applications"], {
      profiles: 12,
      member_camp_years: 34,
      applications: 56,
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);

    // Discovered tables come back sorted for a deterministic preview.
    expect(result).toEqual({
      ok: true,
      connection: {
        sessionHandle: "sealed-handle",
        tables: [
          { name: "applications", count: 56 },
          { name: "member_camp_years", count: 34 },
          { name: "profiles", count: 12 },
        ],
        totalTableCount: 3,
        truncated: false,
      },
    });
    // Step 1 introspects the schema via the PostgREST root (not hardcoded table names).
    expect(fetchMock).toHaveBeenCalledWith(
      "https://source.supabase.co/rest/v1/",
      expect.objectContaining({ method: "GET" }),
    );
    expect(createMigrationSession).toHaveBeenCalledWith("org-1", "https://source.supabase.co", "service-role-key");
  });

  it("works against a source whose schema differs from PlayaOS", async () => {
    // A WAFW-shaped source with none of PlayaOS's table names must still connect.
    const fetchMock = routeFetch(["users", "camp_memberships"], { users: 5, camp_memberships: 9 });
    vi.stubGlobal("fetch", fetchMock);

    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.connection.tables).toEqual([
        { name: "camp_memberships", count: 9 },
        { name: "users", count: 5 },
      ]);
    }
  });

  it("shows a table without a count when its row count can't be read", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: { method?: string }) => {
      if (init?.method === "HEAD") {
        return Promise.resolve(url.includes("/profiles?") ? countResponse(7) : statusResponse(500));
      }
      return Promise.resolve(openApiResponse(["profiles", "broken_view"]));
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.connection.tables).toEqual([
        { name: "broken_view", count: null },
        { name: "profiles", count: 7 },
      ]);
    }
  });

  it("caps the preview and flags truncation when the source has many tables", async () => {
    const names = Array.from({ length: 51 }, (_, i) => `t${i}`);
    vi.stubGlobal("fetch", routeFetch(names));

    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.connection.tables).toHaveLength(50);
      expect(result.connection.totalTableCount).toBe(51);
      expect(result.connection.truncated).toBe(true);
    }
  });

  it("fails when the source exposes no tables", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(openApiResponse([])));
    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("No tables");
  });

  it("rejects invalid input before any network call", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const result = await connectMigrationSource(ORG_ID, { projectUrl: "not-a-url", serviceRoleKey: "" });
    expect(result.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks a non-Supabase / SSRF URL before any network call", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const result = await connectMigrationSource(ORG_ID, {
      projectUrl: "https://169.254.169.254",
      serviceRoleKey: "key",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Supabase URL");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a redirected probe instead of following it off the allowlist", async () => {
    const opaqueRedirect = {
      status: 0,
      ok: false,
      type: "opaqueredirect",
      headers: new Headers(),
    } as unknown as Response;
    const fetchMock = vi.fn().mockResolvedValue(opaqueRedirect);
    vi.stubGlobal("fetch", fetchMock);
    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("redirected");
    // fetch is called with redirect: "manual" so the redirect never auto-follows.
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ redirect: "manual" }));
  });

  it("fails when the caller lacks org access", async () => {
    vi.mocked(requireOrgAccess).mockResolvedValue(null);
    vi.stubGlobal("fetch", vi.fn());
    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);
    expect(result).toEqual({ ok: false, error: "You don't have access to this organization." });
  });

  it("surfaces a key-rejected error on 401", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(statusResponse(401)));
    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);
    expect(result).toEqual({ ok: false, error: "The service role key was rejected. Check the key and try again." });
  });

  it("surfaces a schema-read error when the root returns an error status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(statusResponse(404)));
    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("when reading its schema");
  });

  it("surfaces a reachability error when fetch throws", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ENOTFOUND")));
    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Could not reach");
  });

  // Copilot 4550242101: an anon or publishable key reads the source through RLS, so a successful
  // schema read is not proof of a whole source. Only a key that may list auth users passes.
  describe("the service-role probe", () => {
    const withProbe = (probe: () => Promise<Response>) => {
      const tables = routeFetch(["profiles"], { profiles: 5 });
      return vi
        .fn()
        .mockImplementation((url: string, init?: { method?: string }) =>
          url.includes("/auth/v1/admin/users") ? probe() : tables(url, init),
        );
    };

    it("asks GoTrue's admin API for one user, with the key", async () => {
      const fetchMock = withProbe(async () => statusResponse(200));
      vi.stubGlobal("fetch", fetchMock);
      await expect(connectMigrationSource(ORG_ID, VALID_INPUT)).resolves.toMatchObject({ ok: true });
      expect(fetchMock).toHaveBeenCalledWith(
        "https://source.supabase.co/auth/v1/admin/users?page=1&per_page=1",
        expect.objectContaining({ redirect: "manual" }),
      );
    });

    it("refuses a restricted key before a session exists", async () => {
      vi.mocked(createMigrationSession).mockClear();
      vi.stubGlobal(
        "fetch",
        withProbe(async () => statusResponse(403)),
      );
      const result = await connectMigrationSource(ORG_ID, VALID_INPUT);
      expect(result).toEqual({ ok: false, error: expect.stringContaining("not a service role key") });
      expect(createMigrationSession).not.toHaveBeenCalled();
    });

    it("refuses, not passes, when the probe cannot reach the source", async () => {
      vi.mocked(createMigrationSession).mockClear();
      vi.stubGlobal(
        "fetch",
        withProbe(async () => {
          throw new Error("ECONNRESET");
        }),
      );
      const result = await connectMigrationSource(ORG_ID, VALID_INPUT);
      expect(result).toEqual({ ok: false, error: expect.stringContaining("could not be verified") });
      expect(createMigrationSession).not.toHaveBeenCalled();
    });

    it("never puts the key in the refusal", async () => {
      vi.stubGlobal(
        "fetch",
        withProbe(async () => statusResponse(401)),
      );
      const result = await connectMigrationSource(ORG_ID, VALID_INPUT);
      expect(JSON.stringify(result)).not.toContain(VALID_INPUT.serviceRoleKey);
    });
  });

  it("returns an error result (does not reject) when sealing the session throws", async () => {
    vi.stubGlobal("fetch", routeFetch(["profiles"], { profiles: 5 }));
    vi.mocked(createMigrationSession).mockRejectedValueOnce(new Error("MIGRATION_SESSION_SECRET is required"));
    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("migration session");
  });
});

/** A GET Response stub whose JSON body is a PostgREST OpenAPI doc with per-column properties. */
function openApiSchemaResponse(): Response {
  return {
    status: 200,
    ok: true,
    type: "default",
    headers: new Headers(),
    json: () =>
      Promise.resolve({
        definitions: {
          members: {
            required: ["id"],
            properties: { id: { type: "string", format: "uuid" }, email: { type: "string" } },
          },
        },
      }),
  } as unknown as Response;
}

describe("getSourceSchema", () => {
  const SESSION = { orgId: "org-1", projectUrl: "https://source.supabase.co", serviceRoleKey: "k" };
  beforeEach(() => {
    vi.mocked(requireOrgAccess).mockResolvedValue({ id: "org-1", name: "Camp", slug: "camp" });
    vi.mocked(openMigrationSession).mockResolvedValue(SESSION);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("returns the full per-column schema for the sealed session", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(openApiSchemaResponse()));
    const result = await getSourceSchema("org-1", "handle");
    expect(result).toEqual({
      ok: true,
      tables: [
        {
          name: "members",
          columns: [
            { name: "email", type: "string", format: undefined, nullable: true },
            { name: "id", type: "string", format: "uuid", nullable: false },
          ],
        },
      ],
    });
    // The full read hits the OpenAPI root via the sealed session's URL (no count cap).
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://source.supabase.co/rest/v1/",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("fails when the session handle can't be opened", async () => {
    vi.mocked(openMigrationSession).mockResolvedValue(null);
    vi.stubGlobal("fetch", vi.fn());
    const result = await getSourceSchema("org-1", "bad-handle");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("expired");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("fails closed (does not reject) when opening the session throws", async () => {
    vi.mocked(openMigrationSession).mockRejectedValueOnce(new Error("MIGRATION_SESSION_SECRET is required"));
    vi.stubGlobal("fetch", vi.fn());
    const result = await getSourceSchema("org-1", "handle");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Could not read the source schema");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("fails when the handle is bound to a different org", async () => {
    vi.mocked(openMigrationSession).mockResolvedValue({ ...SESSION, orgId: "org-2" });
    vi.stubGlobal("fetch", vi.fn());
    const result = await getSourceSchema("org-1", "handle");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("expired");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("fails when the caller lacks org access (before opening the session)", async () => {
    vi.mocked(requireOrgAccess).mockResolvedValue(null);
    vi.stubGlobal("fetch", vi.fn());
    const result = await getSourceSchema("org-1", "handle");
    expect(result).toEqual({ ok: false, error: "You don't have access to this organization." });
  });
});
