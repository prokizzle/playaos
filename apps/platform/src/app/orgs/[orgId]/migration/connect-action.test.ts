// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/platform-auth", () => ({
  requirePlatformUser: vi.fn().mockResolvedValue({ id: "user-1", email: "a@b.co", firstName: "A", lastName: "B" }),
  requireOrgAccess: vi.fn().mockResolvedValue({ id: "org-1", name: "Camp", slug: "camp" }),
}));

vi.mock("@/lib/migration-session", () => ({
  sealMigrationSession: vi.fn().mockReturnValue("sealed-handle"),
}));

import { sealMigrationSession } from "@/lib/migration-session";
import { normalizeSourceUrl, parseContentRangeCount } from "@/lib/migration-source";
import { requireOrgAccess } from "@/lib/platform-auth";

import { connectMigrationSource } from "./connect-action";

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

  it("returns counts + a sealed handle when every table is reachable", async () => {
    const counts = [12, 34, 56];
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/profiles")) return Promise.resolve(countResponse(counts[0]));
      if (url.includes("/member_camp_years")) return Promise.resolve(countResponse(counts[1]));
      return Promise.resolve(countResponse(counts[2]));
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);

    expect(result).toEqual({
      ok: true,
      connection: {
        sessionHandle: "sealed-handle",
        tables: [
          { name: "profiles", count: 12 },
          { name: "member_camp_years", count: 34 },
          { name: "applications", count: 56 },
        ],
      },
    });
    // Probe uses HEAD with the key in both apikey + Authorization headers.
    expect(fetchMock).toHaveBeenCalledWith(
      "https://source.supabase.co/rest/v1/profiles?select=*",
      expect.objectContaining({ method: "HEAD" }),
    );
    expect(sealMigrationSession).toHaveBeenCalledWith({
      orgId: "org-1",
      projectUrl: "https://source.supabase.co",
      serviceRoleKey: "service-role-key",
    });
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

  it("surfaces a missing-table error on 404", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(statusResponse(404)));
    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);
    expect(result).toEqual({ ok: false, error: 'The source is missing the expected "profiles" table.' });
  });

  it("surfaces a reachability error when fetch throws", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ENOTFOUND")));
    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Could not reach");
  });

  it("returns an error result (does not reject) when sealing the session throws", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(countResponse(5)));
    vi.mocked(sealMigrationSession).mockImplementationOnce(() => {
      throw new Error("MIGRATION_SESSION_SECRET is required");
    });
    const result = await connectMigrationSource(ORG_ID, VALID_INPUT);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("migration session");
  });
});
