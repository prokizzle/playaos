import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockValidate = vi.fn();
const mockListProfiles = vi.fn();
const mockGetProfileById = vi.fn();
const mockListDuesPayments = vi.fn();
const mockGetDuesStatus = vi.fn();
const mockGetAnnualPaymentStatus = vi.fn();
const mockListApplications = vi.fn();
const mockListShifts = vi.fn();
const mockGetOrgConfig = vi.fn();
const mockGetBikeById = vi.fn();
const mockListEventDuesPayments = vi.fn();
const mockListEventDuesStatus = vi.fn();
const mockListEvents = vi.fn();
const mockListDocuments = vi.fn();
const mockListShelters = vi.fn();
const mockListEventShelters = vi.fn();
const mockResolveEventScope = vi.fn();
const mockGetEventCampYear = vi.fn();
const mockGetActiveYear = vi.fn();

vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  resolveEventScope: (...args: unknown[]) => mockResolveEventScope(...args),
  getEventCampYear: (...args: unknown[]) => mockGetEventCampYear(...args),
}));
vi.mock("@playa-os/portal-data/payments/event-dues-status", () => ({
  listEventDuesStatus: (...args: unknown[]) => mockListEventDuesStatus(...args),
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: (...args: unknown[]) => mockGetActiveYear(...args),
}));

vi.mock("@playa-os/db", () => ({
  validateApiKey: (raw: string) => mockValidate(raw),
  listProfiles: (...args: unknown[]) => mockListProfiles(...args),
  getProfileById: (...args: unknown[]) => mockGetProfileById(...args),
  listDuesPayments: (...args: unknown[]) => mockListDuesPayments(...args),
  getDuesStatus: (...args: unknown[]) => mockGetDuesStatus(...args),
  getAnnualPaymentStatus: (...args: unknown[]) => mockGetAnnualPaymentStatus(...args),
  listApplications: (...args: unknown[]) => mockListApplications(...args),
  listShifts: (...args: unknown[]) => mockListShifts(...args),
  getOrgConfig: (...args: unknown[]) => mockGetOrgConfig(...args),
  getBikeById: (...args: unknown[]) => mockGetBikeById(...args),
  listEventDuesPayments: (...args: unknown[]) => mockListEventDuesPayments(...args),
  listEvents: (...args: unknown[]) => mockListEvents(...args),
  listDocuments: (...args: unknown[]) => mockListDocuments(...args),
  listShelters: (...args: unknown[]) => mockListShelters(...args),
  listEventShelters: (...args: unknown[]) => mockListEventShelters(...args),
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

import {
  AMBIGUOUS_YEAR,
  ANNUAL_YEAR,
  EVENT,
  FOREIGN_EVENT_ID,
  MATCHED_YEAR,
  mockEventCampYear,
  mockEventScope,
  scopeError,
  type ToolResultLike,
} from "./__fixtures__/event-scope";
import { registerReadTools } from "./read";

const ORIGINAL_ENV = process.env.PLAYAOS_API_KEY;
const FULL_SCOPES = ["members:read", "dues:read", "applications:read", "shifts:read", "org:read", "documents:read"];

/**
 * Helper to invoke a tool via the MCP server's internal handler map.
 * We avoid spinning up a real transport by reaching into the underlying
 * request handlers directly.
 */
async function callTool(server: McpServer, name: string, args: Record<string, unknown> = {}) {
  const handlers = (
    server as unknown as { _registeredTools: Record<string, { handler: (args: unknown) => Promise<unknown> }> }
  )._registeredTools;
  const tool = handlers[name];
  if (!tool) throw new Error(`Tool not found: ${name}`);
  return tool.handler(args);
}

describe("registerReadTools", () => {
  let server: McpServer;

  beforeEach(() => {
    process.env.PLAYAOS_API_KEY = "pk_live_test";
    mockValidate.mockReset();
    mockListProfiles.mockReset();
    mockGetProfileById.mockReset();
    mockListDuesPayments.mockReset();
    mockGetDuesStatus.mockReset();
    mockGetAnnualPaymentStatus.mockReset();
    mockListApplications.mockReset();
    mockListShifts.mockReset();
    mockGetOrgConfig.mockReset();
    mockGetBikeById.mockReset();
    for (const mock of [
      mockListEventDuesPayments,
      mockListEventDuesStatus,
      mockListEvents,
      mockListDocuments,
      mockListShelters,
      mockListEventShelters,
    ]) {
      mock.mockReset().mockResolvedValue([]);
    }
    mockResolveEventScope.mockReset().mockImplementation(mockEventScope);
    mockGetEventCampYear.mockReset().mockImplementation(mockEventCampYear);
    mockGetActiveYear.mockReset().mockResolvedValue(null);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server = new McpServer({ name: "test", version: "0.0.0" });
    registerReadTools(server);
  });

  afterEach(() => {
    if (ORIGINAL_ENV !== undefined) process.env.PLAYAOS_API_KEY = ORIGINAL_ENV;
    else delete process.env.PLAYAOS_API_KEY;
  });

  it("registers org-key read tools", () => {
    const handlers = (server as unknown as { _registeredTools: Record<string, unknown> })._registeredTools;
    expect(Object.keys(handlers).sort()).toEqual([
      "playaos_get_bike",
      "playaos_get_document",
      "playaos_get_member",
      "playaos_get_org",
      "playaos_get_shelter",
      "playaos_list_applications",
      "playaos_list_bikes",
      "playaos_list_documents",
      "playaos_list_dues",
      "playaos_list_groups",
      "playaos_list_members",
      "playaos_list_shelters",
      "playaos_list_shifts",
      "playaos_list_tags",
    ]);
  });

  it("playaos_list_members returns members for valid scope", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mockListProfiles.mockResolvedValueOnce([{ id: "m-1", name: "Alice" }]);

    const result = (await callTool(server, "playaos_list_members", { role: "member" })) as {
      content: Array<{ text: string }>;
      isError?: boolean;
    };

    expect(result.isError).toBeUndefined();
    const parsed = JSON.parse(result.content[0]!.text);
    expect(parsed.members).toEqual([{ id: "m-1", name: "Alice" }]);
    expect(mockListProfiles).toHaveBeenCalledWith("org-1", { role: "member", status: undefined });
  });

  it("playaos_list_members returns error when scope is missing", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: ["dues:read"], keyId: "k1" });

    const result = (await callTool(server, "playaos_list_members", {})) as {
      content: Array<{ text: string }>;
      isError?: boolean;
    };

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("members:read");
    expect(mockListProfiles).not.toHaveBeenCalled();
  });

  it("playaos_get_member returns error when member not found", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mockGetProfileById.mockResolvedValueOnce(undefined);

    const result = (await callTool(server, "playaos_get_member", {
      memberId: "00000000-0000-0000-0000-000000000000",
    })) as { content: Array<{ text: string }>; isError?: boolean };

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toBe("Member not found");
  });

  it("playaos_list_dues fetches both dues payments and status", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mockListDuesPayments.mockResolvedValueOnce([{ id: "dp-1" }]);
    mockGetAnnualPaymentStatus.mockResolvedValueOnce([
      { userId: "u-1", amountOwed: "100", amountPaid: "0", balance: "100", paymentStatus: "unpaid" },
    ]);

    const result = (await callTool(server, "playaos_list_dues", { year: ANNUAL_YEAR })) as {
      content: Array<{ text: string }>;
    };

    const parsed = JSON.parse(result.content[0]!.text);
    expect(parsed.duesPayments).toEqual([{ id: "dp-1" }]);
    // Computed for the requested year: the user_payment_status view only holds the active year.
    expect(parsed.status).toEqual([
      { userId: "u-1", year: ANNUAL_YEAR, paymentStatus: "unpaid", amountOwed: "100", amountPaid: "0", balance: "100" },
    ]);
    expect(parsed.scope).toEqual({ kind: "annual", year: ANNUAL_YEAR, eventId: null });
    expect(mockListDuesPayments).toHaveBeenCalledWith("org-1", {
      userId: undefined,
      year: ANNUAL_YEAR,
      annualOnly: true,
    });
    expect(mockGetAnnualPaymentStatus).toHaveBeenCalledWith("org-1", ANNUAL_YEAR);
    expect(mockGetDuesStatus).not.toHaveBeenCalled();
    expect(mockListEventDuesPayments).not.toHaveBeenCalled();
  });

  it("playaos_list_dues keeps the organization-wide read with neither eventId nor year", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mockListDuesPayments.mockResolvedValueOnce([]);
    mockGetDuesStatus.mockResolvedValueOnce([]);

    const result = (await callTool(server, "playaos_list_dues", {})) as ToolResultLike;

    expect(JSON.parse(result.content[0]!.text)).toEqual({ duesPayments: [], status: [] });
    expect(mockResolveEventScope).not.toHaveBeenCalled();
    expect(mockListDuesPayments).toHaveBeenCalledWith("org-1", {
      userId: undefined,
      year: undefined,
      annualOnly: false,
    });
    expect(mockGetDuesStatus).toHaveBeenCalledWith("org-1", { userId: undefined });
  });

  it("playaos_list_dues reads one event's dues lines and balances for eventId", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mockListEventDuesPayments.mockResolvedValueOnce([{ id: "line-1", eventId: EVENT.id }]);
    mockListEventDuesStatus.mockResolvedValueOnce([{ userId: "u-1", eventId: EVENT.id, balance: "0" }]);

    const result = (await callTool(server, "playaos_list_dues", {
      eventId: EVENT.id,
      userId: "00000000-0000-0000-0000-0000000000a1",
    })) as ToolResultLike;

    expect(result.isError).toBeUndefined();
    const parsed = JSON.parse(result.content[0]!.text);
    expect(parsed.scope).toMatchObject({ kind: "event", eventId: EVENT.id, eventSlug: EVENT.slug });
    expect(parsed.duesPayments).toEqual([{ id: "line-1", eventId: EVENT.id }]);
    expect(mockListEventDuesPayments).toHaveBeenCalledWith("org-1", EVENT.id, {
      userId: "00000000-0000-0000-0000-0000000000a1",
    });
    expect(mockListEventDuesStatus).toHaveBeenCalledWith("org-1", EVENT.id, {
      userId: "00000000-0000-0000-0000-0000000000a1",
    });
    expect(mockResolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: undefined, eventId: EVENT.id });
    expect(mockListDuesPayments).not.toHaveBeenCalled();
    expect(mockGetDuesStatus).not.toHaveBeenCalled();
  });

  it("playaos_list_dues resolves a year with one event to that event", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

    await callTool(server, "playaos_list_dues", { year: MATCHED_YEAR });

    expect(mockListEventDuesPayments).toHaveBeenCalledWith("org-1", EVENT.id, { userId: undefined });
    expect(mockListDuesPayments).not.toHaveBeenCalled();
  });

  describe.each([
    {
      tool: "playaos_list_dues",
      args: {},
      queried: () => [
        mockListDuesPayments,
        mockGetDuesStatus,
        mockGetAnnualPaymentStatus,
        mockListEventDuesPayments,
        mockListEventDuesStatus,
      ],
    },
    { tool: "playaos_list_applications", args: {}, queried: () => [mockListApplications] },
    { tool: "playaos_list_shifts", args: {}, queried: () => [mockListShifts] },
    { tool: "playaos_list_documents", args: {}, queried: () => [mockListDocuments] },
    { tool: "playaos_list_shelters", args: {}, queried: () => [mockListShelters, mockListEventShelters] },
  ])("$tool event-scope errors (ADR-132)", ({ tool, args, queried }) => {
    it("rejects an ambiguous year with EVENT_REQUIRED and the candidate events, without reading data", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      const body = scopeError((await callTool(server, tool, { ...args, year: AMBIGUOUS_YEAR })) as ToolResultLike);

      expect(body.code).toBe("EVENT_REQUIRED");
      expect(body.details).toMatchObject({ year: AMBIGUOUS_YEAR });
      expect((body.details as { candidates: Array<{ id: string }> }).candidates.map((c) => c.id)).toContain(EVENT.id);
      for (const mock of queried()) expect(mock).not.toHaveBeenCalled();
    });

    it("rejects a foreign eventId with NOT_FOUND, without reading data", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      const body = scopeError((await callTool(server, tool, { ...args, eventId: FOREIGN_EVENT_ID })) as ToolResultLike);

      expect(body).toEqual({ error: `Event not found: ${FOREIGN_EVENT_ID}`, code: "NOT_FOUND" });
      expect(mockResolveEventScope).toHaveBeenCalledWith({
        orgId: "org-1",
        year: undefined,
        eventId: FOREIGN_EVENT_ID,
      });
      for (const mock of queried()) expect(mock).not.toHaveBeenCalled();
    });
  });

  it.each([
    ["playaos_list_applications", () => mockListApplications, "applications"],
    ["playaos_list_shifts", () => mockListShifts, "shifts"],
    ["playaos_list_documents", () => mockListDocuments, "documents"],
  ] as const)("%s filters by eventId on the event path", async (tool, mock, key) => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mock().mockResolvedValueOnce([{ id: "row-1" }]);

    const result = (await callTool(server, tool, { eventId: EVENT.id })) as ToolResultLike;

    const parsed = JSON.parse(result.content[0]!.text);
    expect(parsed[key]).toEqual([{ id: "row-1" }]);
    expect(parsed.scope).toMatchObject({ kind: "event", eventId: EVENT.id });
    const filters = mock().mock.calls[0]?.[1] as Record<string, unknown>;
    expect(mock().mock.calls[0]?.[0]).toBe("org-1");
    expect(filters.eventId).toBe(EVENT.id);
    expect(filters.year).toBeUndefined();
  });

  it.each([
    ["playaos_list_applications", () => mockListApplications],
    ["playaos_list_shifts", () => mockListShifts],
    ["playaos_list_documents", () => mockListDocuments],
  ] as const)("%s keeps the year filter and only year-scoped rows on the annual path", async (tool, mock) => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

    const result = (await callTool(server, tool, { year: ANNUAL_YEAR })) as ToolResultLike;

    expect(JSON.parse(result.content[0]!.text).scope).toEqual({ kind: "annual", year: ANNUAL_YEAR, eventId: null });
    const filters = mock().mock.calls[0]?.[1] as Record<string, unknown>;
    expect(filters.year).toBe(ANNUAL_YEAR);
    expect(filters.annualOnly).toBe(true);
    expect(filters.eventId).toBeUndefined();
  });

  it.each([
    ["playaos_list_applications", () => mockListApplications],
    ["playaos_list_shifts", () => mockListShifts],
    ["playaos_list_documents", () => mockListDocuments],
  ] as const)("%s with neither param is the unfiltered organization-wide read", async (tool, mock) => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

    const result = (await callTool(server, tool, {})) as ToolResultLike;

    expect(JSON.parse(result.content[0]!.text).scope).toBeUndefined();
    const filters = mock().mock.calls[0]?.[1] as Record<string, unknown>;
    expect(filters.year).toBeUndefined();
    expect(filters.eventId).toBeUndefined();
    expect(filters.annualOnly).toBeUndefined();
  });

  it("playaos_list_applications passes its other filters through with the scope", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

    await callTool(server, "playaos_list_applications", { status: "pending", hasReferral: true, eventId: EVENT.id });

    expect(mockListApplications).toHaveBeenCalledWith("org-1", {
      status: "pending",
      hasReferral: true,
      eventId: EVENT.id,
    });
  });

  it("playaos_list_shifts keeps the organization-wide read with neither param", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mockListShifts.mockResolvedValueOnce([]);

    const result = (await callTool(server, "playaos_list_shifts", { publishedOnly: true })) as ToolResultLike;

    expect(JSON.parse(result.content[0]!.text)).toEqual({ shifts: [] });
    expect(mockListShifts).toHaveBeenCalledWith("org-1", { publishedOnly: true });
    expect(mockResolveEventScope).not.toHaveBeenCalled();
  });

  it("playaos_list_shelters lists the event's shelters on the event path", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mockListEventShelters.mockResolvedValueOnce([{ id: "sh-1", eventId: EVENT.id }]);

    const result = (await callTool(server, "playaos_list_shelters", { eventId: EVENT.id })) as ToolResultLike;

    expect(JSON.parse(result.content[0]!.text).shelters).toEqual([{ id: "sh-1", eventId: EVENT.id }]);
    expect(mockListEventShelters).toHaveBeenCalledWith("org-1", EVENT.id);
    expect(mockListShelters).not.toHaveBeenCalled();
  });

  it("playaos_list_shelters keeps a year-only read on the annual rows even when the year matches one event", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

    const result = (await callTool(server, "playaos_list_shelters", { year: MATCHED_YEAR })) as ToolResultLike;

    // Same rows playaos_create_shelter writes for { year } (annual, null eventId).
    expect(mockListShelters).toHaveBeenCalledWith("org-1", { year: MATCHED_YEAR });
    expect(mockListEventShelters).not.toHaveBeenCalled();
    expect(JSON.parse(result.content[0]!.text).scope).toEqual({ kind: "annual", year: MATCHED_YEAR, eventId: null });
  });

  it("playaos_list_shelters keeps the annual read for a year with no event", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

    await callTool(server, "playaos_list_shelters", { year: ANNUAL_YEAR });

    expect(mockListShelters).toHaveBeenCalledWith("org-1", { year: ANNUAL_YEAR });
    expect(mockListEventShelters).not.toHaveBeenCalled();
  });

  it("playaos_get_bike looks up by UUID id, not the human-readable bikeId", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mockGetBikeById.mockResolvedValueOnce({ id: "00000000-0000-0000-0000-0000000000b1", bikeId: "BIKE-001" });

    const result = (await callTool(server, "playaos_get_bike", {
      id: "00000000-0000-0000-0000-0000000000b1",
    })) as { content: Array<{ text: string }>; isError?: boolean };

    expect(result.isError).toBeUndefined();
    expect(mockGetBikeById).toHaveBeenCalledWith("00000000-0000-0000-0000-0000000000b1", "org-1");
  });

  describe("playaos_get_org events", () => {
    const ORG = { id: "org-1", name: "Waffles", slug: "waffles" };

    it("lists the org's events and the active year's single event as activeEventId", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetOrgConfig.mockResolvedValueOnce(ORG);
      mockGetActiveYear.mockResolvedValueOnce({ year: MATCHED_YEAR });
      mockListEvents.mockResolvedValueOnce([{ ...EVENT, orgId: "org-1", timezone: "America/Los_Angeles" }]);

      const result = (await callTool(server, "playaos_get_org", {})) as ToolResultLike;

      const { org } = JSON.parse(result.content[0]!.text);
      expect(org.configuredActiveCampYear).toBe(MATCHED_YEAR);
      expect(org.activeEventId).toBe(EVENT.id);
      expect(org.events).toEqual([
        {
          id: EVENT.id,
          name: EVENT.name,
          slug: EVENT.slug,
          status: EVENT.status,
          startDate: EVENT.startDate,
          endDate: EVENT.endDate,
        },
      ]);
      expect(mockListEvents).toHaveBeenCalledWith("org-1");
      expect(mockResolveEventScope).toHaveBeenCalledWith({ orgId: "org-1", year: MATCHED_YEAR, eventId: undefined });
    });

    it("leaves activeEventId null when the active year has several events", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetOrgConfig.mockResolvedValueOnce(ORG);
      mockGetActiveYear.mockResolvedValueOnce({ year: AMBIGUOUS_YEAR });

      const result = (await callTool(server, "playaos_get_org", {})) as ToolResultLike;

      expect(result.isError).toBeUndefined();
      expect(JSON.parse(result.content[0]!.text).org.activeEventId).toBeNull();
    });

    it("leaves activeEventId null without consulting the clock when no camp year is active", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetOrgConfig.mockResolvedValueOnce(ORG);

      const result = (await callTool(server, "playaos_get_org", {})) as ToolResultLike;

      const { org } = JSON.parse(result.content[0]!.text);
      expect(org.configuredActiveCampYear).toBeNull();
      expect(org.activeEventId).toBeNull();
      expect(mockResolveEventScope).not.toHaveBeenCalled();
    });
  });

  it("playaos_get_org returns error when org not found", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mockGetOrgConfig.mockResolvedValueOnce(undefined);

    const result = (await callTool(server, "playaos_get_org", {})) as {
      content: Array<{ text: string }>;
      isError?: boolean;
    };

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toBe("Organization not found");
  });
});
