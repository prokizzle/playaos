import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockValidate = vi.fn();
const mockGetOrgConfig = vi.fn();
const mockCountProfilesByRoleAndStatus = vi.fn();
const mockCountApplicationsByStatusAndYear = vi.fn();
const mockAggregateDuesByStatus = vi.fn();
const mockAggregateEventDuesByStatus = vi.fn();
const mockListEvents = vi.fn();

vi.mock("@playa-os/db", () => ({
  validateApiKey: (raw: string) => mockValidate(raw),
  getOrgConfig: (...args: unknown[]) => mockGetOrgConfig(...args),
  countProfilesByRoleAndStatus: (...args: unknown[]) => mockCountProfilesByRoleAndStatus(...args),
  countApplicationsByStatusAndYear: (...args: unknown[]) => mockCountApplicationsByStatusAndYear(...args),
  aggregateDuesByStatus: (...args: unknown[]) => mockAggregateDuesByStatus(...args),
  aggregateEventDuesByStatus: (...args: unknown[]) => mockAggregateEventDuesByStatus(...args),
  listEvents: (...args: unknown[]) => mockListEvents(...args),
  InvalidApiKeyError: class extends Error {
    constructor(msg = "Invalid") {
      super(msg);
      this.name = "InvalidApiKeyError";
    }
  },
  InsufficientScopeError: class extends Error {
    constructor(scope: string) {
      super(`API key missing required scope: ${scope}`);
      this.name = "InsufficientScopeError";
    }
  },
}));

import { McpServer } from "@modelcontextprotocol/server";

import { registerResources } from "./index";

const ORIGINAL_ENV = process.env.PLAYAOS_API_KEY;
const FULL_SCOPES = ["org:read", "members:read", "applications:read", "dues:read"];

interface ReadResourceContent {
  uri: string;
  mimeType?: string;
  text: string;
}
interface ReadResourceResult {
  contents: ReadResourceContent[];
}

async function callResource(server: McpServer, uri: string): Promise<ReadResourceResult> {
  const resources = (
    server as unknown as {
      _registeredResources: Record<string, { readCallback: (uri: URL) => Promise<ReadResourceResult> }>;
    }
  )._registeredResources;
  const resource = resources[uri];
  if (!resource) throw new Error(`Resource not found: ${uri}`);
  return resource.readCallback(new URL(uri));
}

function soleResourceContent(result: ReadResourceResult): ReadResourceContent {
  expect(result.contents).toHaveLength(1);
  const first = result.contents[0];
  if (!first) {
    throw new Error("expected one resource content item");
  }
  return first;
}

function firstResourceText(result: ReadResourceResult): string {
  return soleResourceContent(result).text;
}

describe("registerResources", () => {
  let server: McpServer;

  beforeEach(() => {
    process.env.PLAYAOS_API_KEY = "pk_live_test";
    mockValidate.mockReset();
    mockGetOrgConfig.mockReset();
    mockCountProfilesByRoleAndStatus.mockReset();
    mockCountApplicationsByStatusAndYear.mockReset();
    mockAggregateDuesByStatus.mockReset();
    mockAggregateEventDuesByStatus.mockReset().mockResolvedValue([]);
    mockListEvents.mockReset().mockResolvedValue([]);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server = new McpServer({ name: "test", version: "0.0.0" });
    registerResources(server);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (ORIGINAL_ENV !== undefined) process.env.PLAYAOS_API_KEY = ORIGINAL_ENV;
    else delete process.env.PLAYAOS_API_KEY;
  });

  it("registers all 4 resources at their canonical URIs", () => {
    const resources = (server as unknown as { _registeredResources: Record<string, unknown> })._registeredResources;
    expect(Object.keys(resources).sort()).toEqual([
      "playaos://applications",
      "playaos://dues",
      "playaos://members",
      "playaos://org",
    ]);
  });

  describe("playaos://org", () => {
    it("renders org config as markdown", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetOrgConfig.mockResolvedValueOnce({
        id: "org-1",
        name: "Waffle Camp",
        slug: "waffle",
        plan: "pro",
        preset: "burning-man",
        customDomain: null,
        logoUrl: null,
        settings: { memberTerm: "Waffler" },
        features: { dues: true },
      });

      const result = await callResource(server, "playaos://org");

      const content = soleResourceContent(result);
      expect(content.uri).toBe("playaos://org");
      expect(content.mimeType).toBe("text/markdown");
      expect(content.text).toContain("# Waffle Camp");
      expect(content.text).toContain("**Slug:** `waffle`");
      expect(content.text).toContain("**Plan:** pro");
      expect(content.text).toContain('"memberTerm": "Waffler"');
      expect(content.text).toContain('"dues": true');
    });

    it("uses defaults when plan, preset, domain, logo, settings, and features are absent", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetOrgConfig.mockResolvedValueOnce({
        id: "org-1",
        name: "Minimal Org",
        slug: "min",
        plan: null,
        preset: null,
        customDomain: null,
        logoUrl: null,
        settings: null,
        features: null,
      });

      const result = await callResource(server, "playaos://org");
      const text = firstResourceText(result);

      expect(text).toContain("**Plan:** free");
      expect(text).toContain("**Preset:** _(none)_");
      expect(text).toContain("**Custom domain:** _(none)_");
      expect(text).toContain("**Logo URL:** _(none)_");
      expect(text).toContain("{}");
    });

    it("rejects when org:read scope is missing", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: ["members:read"], keyId: "k1" });

      await expect(callResource(server, "playaos://org")).rejects.toThrow(/org:read/);
      expect(mockGetOrgConfig).not.toHaveBeenCalled();
    });

    it("propagates 'Organization not found' verbatim (whitelisted)", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetOrgConfig.mockResolvedValueOnce(undefined);

      await expect(callResource(server, "playaos://org")).rejects.toThrow("Organization not found");
    });

    it("sanitizes unexpected DB errors to 'Internal error' but preserves cause", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      const original = new Error('relation "organizations" does not exist');
      mockGetOrgConfig.mockRejectedValueOnce(original);

      try {
        await callResource(server, "playaos://org");
        expect.fail("expected throw");
      } catch (err) {
        expect((err as Error).message).toBe("Internal error");
        // Original error is preserved as `cause` for debugging
        expect((err as Error & { cause?: unknown }).cause).toBe(original);
      }
    });

    it("preserves original error class when message is already safe", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetOrgConfig.mockResolvedValueOnce(undefined);

      try {
        await callResource(server, "playaos://org");
        expect.fail("expected throw");
      } catch (err) {
        // "Organization not found" is whitelisted → safeResource rethrows the original
        // Error instance, no `cause` chain wrapping
        expect(err).toBeInstanceOf(Error);
        expect((err as Error & { cause?: unknown }).cause).toBeUndefined();
      }
    });
  });

  describe("playaos://members", () => {
    it("groups members by role and status using aggregate counts", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockCountProfilesByRoleAndStatus.mockResolvedValueOnce([
        { role: "member", status: "active", count: 2 },
        { role: "applicant", status: "active", count: 1 },
        { role: "admin", status: "inactive", count: 1 },
      ]);

      const text = firstResourceText(await callResource(server, "playaos://members"));

      expect(text).toContain("**Total:** 4");
      expect(text).toContain("**member:** 2");
      expect(text).toContain("**applicant:** 1");
      expect(text).toContain("**admin:** 1");
      expect(text).toContain("**active:** 3");
      expect(text).toContain("**inactive:** 1");
    });

    it("renders empty state when no members exist", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockCountProfilesByRoleAndStatus.mockResolvedValueOnce([]);

      const text = firstResourceText(await callResource(server, "playaos://members"));

      expect(text).toContain("**Total:** 0");
      expect(text).toContain("_(none)_");
    });

    it("buckets null role or status as unknown in tallies", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockCountProfilesByRoleAndStatus.mockResolvedValueOnce([
        { role: null, status: "active", count: 1 },
        { role: "member", status: null, count: 2 },
      ]);

      const text = firstResourceText(await callResource(server, "playaos://members"));

      expect(text).toContain("## By role");
      expect(text).toContain("- **unknown:** 1");
      expect(text).toContain("## By status");
      expect(text).toMatch(/\*\*unknown:\*\* 2/);
    });

    it("breaks ties by sorting keys alphabetically (deterministic output)", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockCountProfilesByRoleAndStatus.mockResolvedValueOnce([
        { role: "member", status: "active", count: 5 },
        { role: "admin", status: "active", count: 5 },
        { role: "applicant", status: "active", count: 5 },
      ]);

      const text = firstResourceText(await callResource(server, "playaos://members"));

      // All counts equal at 5 — keys must sort alphabetically
      const adminIdx = text.indexOf("**admin:** 5");
      const applicantIdx = text.indexOf("**applicant:** 5");
      const memberIdx = text.indexOf("**member:** 5");
      expect(adminIdx).toBeGreaterThan(-1);
      expect(adminIdx).toBeLessThan(applicantIdx);
      expect(applicantIdx).toBeLessThan(memberIdx);
    });

    it("rejects when members:read scope is missing", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: ["org:read"], keyId: "k1" });

      await expect(callResource(server, "playaos://members")).rejects.toThrow(/members:read/);
    });
  });

  describe("playaos://applications", () => {
    it("groups applications by status and year using aggregate counts", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockCountApplicationsByStatusAndYear.mockResolvedValueOnce([
        { status: "approved", year: 2026, count: 2 },
        { status: "pending", year: 2026, count: 1 },
        { status: "approved", year: 2025, count: 1 },
      ]);

      const text = firstResourceText(await callResource(server, "playaos://applications"));

      expect(text).toContain("**Total:** 4");
      expect(text).toContain("**approved:** 3");
      expect(text).toContain("**pending:** 1");
      expect(text).toContain("**2026:** 3");
      expect(text).toContain("**2025:** 1");
    });

    it("buckets null status or year as unknown for status/year tallies", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockCountApplicationsByStatusAndYear.mockResolvedValueOnce([
        { status: null, year: 2026, count: 1 },
        { status: "pending", year: null, count: 2 },
      ]);

      const text = firstResourceText(await callResource(server, "playaos://applications"));

      expect(text).toContain("## By status");
      expect(text).toContain("- **unknown:** 1");
      expect(text).toContain("## By year");
      expect(text).toMatch(/\*\*unknown:\*\* 2/);
    });

    it("rejects when applications:read scope is missing", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: [], keyId: "k1" });

      await expect(callResource(server, "playaos://applications")).rejects.toThrow(/applications:read/);
    });
  });

  describe("playaos://dues", () => {
    it("renders count and total balance from SQL aggregate (no float drift)", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      // Postgres returns numeric sums as decimal strings
      mockAggregateDuesByStatus.mockResolvedValueOnce([
        { paymentStatus: "paid", count: 1, totalBalance: "0.00" },
        { paymentStatus: "pending", count: 1, totalBalance: "150.00" },
        { paymentStatus: "overdue", count: 1, totalBalance: "200.50" },
      ]);

      const text = firstResourceText(await callResource(server, "playaos://dues"));

      expect(text).toContain("**Rows:** 3");
      expect(text).toContain("**Total outstanding balance:** $350.50");
      expect(text).toContain("**paid:** 1");
      expect(text).toContain("**pending:** 1");
      expect(text).toContain("**overdue:** 1");
    });

    it("treats null/non-numeric balance as zero", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockAggregateDuesByStatus.mockResolvedValueOnce([
        { paymentStatus: "paid", count: 1, totalBalance: null },
        { paymentStatus: "pending", count: 2, totalBalance: "abc" },
        { paymentStatus: "overdue", count: 1, totalBalance: "100.00" },
      ]);

      const text = firstResourceText(await callResource(server, "playaos://dues"));

      expect(text).toContain("**Total outstanding balance:** $100.00");
    });

    it("formats negative outstanding balance and maps null paymentStatus to unknown", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockAggregateDuesByStatus.mockResolvedValueOnce([
        { paymentStatus: null, count: 1, totalBalance: "-25.50" },
        { paymentStatus: "pending", count: 1, totalBalance: "10" },
      ]);

      const text = firstResourceText(await callResource(server, "playaos://dues"));

      expect(text).toContain("**Total outstanding balance:** -$15.50");
      expect(text).toContain("**unknown:** 1");
      expect(text).toContain("**pending:** 1");
    });

    it("adds a per-event section for each org event (ADR-132)", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockAggregateDuesByStatus.mockResolvedValueOnce([]);
      mockListEvents.mockResolvedValueOnce([
        { id: "11111111-1111-4111-8111-111111111111", name: "Burn 2026", startDate: "2026-08-30" },
        { id: "22222222-2222-4222-8222-222222222222", name: "Regional 2026", startDate: null },
      ]);
      mockAggregateEventDuesByStatus.mockResolvedValueOnce([
        { eventId: "11111111-1111-4111-8111-111111111111", paymentStatus: "paid", count: 3, totalBalance: "0" },
        { eventId: "11111111-1111-4111-8111-111111111111", paymentStatus: "partial", count: 1, totalBalance: "75.25" },
      ]);

      const text = firstResourceText(await callResource(server, "playaos://dues"));

      expect(mockAggregateEventDuesByStatus).toHaveBeenCalledWith("org-1");
      expect(mockListEvents).toHaveBeenCalledWith("org-1");
      expect(text).toContain("## By event");
      expect(text).toContain("### Burn 2026");
      expect(text).toContain("`11111111-1111-4111-8111-111111111111`");
      expect(text).toContain("**Participants:** 4");
      expect(text).toContain("**Outstanding balance:** $75.25");
      expect(text).toContain("**partial:** 1");
      // An event with no participant rows still lists its id so an agent can query it.
      expect(text).toContain("### Regional 2026");
      expect(text).toContain("**Starts:** _(undated)_");
    });

    it("omits the per-event section when the org has no events", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockAggregateDuesByStatus.mockResolvedValueOnce([]);

      const text = firstResourceText(await callResource(server, "playaos://dues"));

      expect(text).not.toContain("## By event");
    });

    it("rejects when dues:read scope is missing", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: [], keyId: "k1" });

      await expect(callResource(server, "playaos://dues")).rejects.toThrow(/dues:read/);
    });
  });
});
