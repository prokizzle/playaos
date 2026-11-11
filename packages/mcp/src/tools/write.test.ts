import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mockValidate = vi.fn();
const mockUpdateApplicationStatus = vi.fn();
const mockSignupForShift = vi.fn();
const mockGetProfileById = vi.fn();
const mockGetDuesStatus = vi.fn();
const mockGetAnnualPaymentStatus = vi.fn();
const mockCreateDocument = vi.fn();
const mockCreateShelter = vi.fn();
const mockListEventParticipations = vi.fn();
const mockListEventDuesStatus = vi.fn();
const mockResolveEventScope = vi.fn();
const mockGetEventCampYear = vi.fn();
const mockGetActiveYear = vi.fn();
const mockLockApplication = vi.fn();
const mockAssertEventWritable = vi.fn();
const { DB_ADMIN, TX } = vi.hoisted(() => {
  const tx = { tag: "tx" };
  return { TX: tx, DB_ADMIN: { tag: "dbAdmin", transaction: vi.fn((work: (t: unknown) => unknown) => work(tx)) } };
});

vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  resolveEventScope: (...args: unknown[]) => mockResolveEventScope(...args),
  getEventCampYear: (...args: unknown[]) => mockGetEventCampYear(...args),
}));
vi.mock("@playa-os/portal-data/payments/event-dues-status", () => ({
  listEventDuesStatus: (...args: unknown[]) => mockListEventDuesStatus(...args),
}));
// No active camp year unless a test queues one: the no-year collect_dues path then reads the annual view.
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: (...args: unknown[]) => mockGetActiveYear(...args),
}));

vi.mock("@playa-os/portal-data/applications/event-write-lock", () => ({
  lockApplicationForEventWrite: (...args: unknown[]) => mockLockApplication(...args),
}));

vi.mock("@playa-os/portal-data/org/event-writable", () => ({
  assertEventWritable: (...args: unknown[]) => mockAssertEventWritable(...args),
}));

// The creates go through the in-transaction checked writers (playa-0i3qp.11.2.43); their lock order
// is pinned in portal-data. Here they stand in for the db inserts.
vi.mock("@playa-os/portal-data/documents/create-checked", () => ({
  createDocumentChecked: (...args: unknown[]) => mockCreateDocument(...args),
}));
vi.mock("@playa-os/portal-data/shelters/create-checked", () => ({
  createShelterChecked: (...args: unknown[]) => mockCreateShelter(...args),
}));
vi.mock("@playa-os/portal-data/shifts/signup-guards", () => ({
  signUpMemberForShift: (...args: unknown[]) => mockSignupForShift(...args),
}));

vi.mock("@playa-os/db", () => ({
  validateApiKey: (raw: string) => mockValidate(raw),
  dbAdmin: DB_ADMIN,
  updateApplicationStatus: (...args: unknown[]) => mockUpdateApplicationStatus(...args),
  getProfileById: (...args: unknown[]) => mockGetProfileById(...args),
  getDuesStatus: (...args: unknown[]) => mockGetDuesStatus(...args),
  getAnnualPaymentStatus: (...args: unknown[]) => mockGetAnnualPaymentStatus(...args),
  createDocument: (...args: unknown[]) => mockCreateDocument(...args),
  createShelter: (...args: unknown[]) => mockCreateShelter(...args),
  listEventParticipations: (...args: unknown[]) => mockListEventParticipations(...args),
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
  ALL_ARCHIVED_YEAR,
  AMBIGUOUS_YEAR,
  ANNUAL_YEAR,
  ARCHIVED_EVENT,
  ARCHIVED_YEAR,
  EVENT,
  FOREIGN_EVENT_ID,
  MATCHED_YEAR,
  mockEventCampYear,
  mockEventScope,
  scopeError,
  type ToolResultLike,
} from "./__fixtures__/event-scope";
import { ANNUAL_EVENT_SHIFT_MESSAGE, registerWriteTools } from "./write";

const ORIGINAL_ENV = process.env.PLAYAOS_API_KEY;
const FULL_SCOPES = [
  "applications:write",
  "shifts:write",
  "dues:write",
  "emails:write",
  "documents:write",
  "members:write",
];

/** A host-side portal-infra EventReadOnlyError: an ActionError with code EVENT_READ_ONLY (another module copy). */
function readOnlyError(message: string, extra?: Record<string, unknown>): Error {
  return Object.assign(new Error(message), { name: "ActionError", code: "EVENT_READ_ONLY", extra });
}

async function callTool(server: McpServer, name: string, args: Record<string, unknown> = {}) {
  const handlers = (
    server as unknown as { _registeredTools: Record<string, { handler: (args: unknown) => Promise<unknown> }> }
  )._registeredTools;
  const tool = handlers[name];
  if (!tool) throw new Error(`Tool not found: ${name}`);
  return tool.handler(args);
}

describe("registerWriteTools", () => {
  let server: McpServer;

  beforeEach(() => {
    process.env.PLAYAOS_API_KEY = "pk_live_test";
    mockValidate.mockReset();
    mockUpdateApplicationStatus.mockReset();
    mockLockApplication.mockReset().mockResolvedValue({ eventId: null });
    mockAssertEventWritable.mockReset().mockResolvedValue(undefined);
    mockSignupForShift.mockReset();
    mockGetProfileById.mockReset();
    mockGetDuesStatus.mockReset();
    mockGetAnnualPaymentStatus.mockReset();
    mockCreateDocument
      .mockReset()
      .mockImplementation(async (input: Record<string, unknown>) => ({ id: "doc-1", ...input }));
    mockCreateShelter.mockReset().mockImplementation(async (_orgId: string, data: Record<string, unknown>) => ({
      id: "sh-1",
      ...data,
    }));
    mockListEventParticipations.mockReset().mockResolvedValue([]);
    mockListEventDuesStatus.mockReset().mockResolvedValue([]);
    mockResolveEventScope.mockReset().mockImplementation(mockEventScope);
    mockGetActiveYear.mockReset().mockResolvedValue(null);
    mockGetEventCampYear.mockReset().mockImplementation(mockEventCampYear);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server = new McpServer({ name: "test", version: "0.0.0" });
    registerWriteTools(server);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    if (ORIGINAL_ENV !== undefined) process.env.PLAYAOS_API_KEY = ORIGINAL_ENV;
    else delete process.env.PLAYAOS_API_KEY;
  });

  it("registers org-key write tools", () => {
    const handlers = (server as unknown as { _registeredTools: Record<string, unknown> })._registeredTools;
    expect(Object.keys(handlers).sort()).toEqual([
      "playaos_collect_dues",
      "playaos_create_bike",
      "playaos_create_document",
      "playaos_create_group",
      "playaos_create_shelter",
      "playaos_create_tag",
      "playaos_send_email",
      "playaos_signup_shift",
      "playaos_update_application",
    ]);
  });

  describe("playaos_update_application", () => {
    it("updates status when scope is present", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockUpdateApplicationStatus.mockResolvedValueOnce({ id: "app-1", status: "approved" });

      const result = (await callTool(server, "playaos_update_application", {
        applicationId: "00000000-0000-0000-0000-000000000001",
        status: "approved",
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(result.content[0]!.text);
      expect(parsed.application).toEqual({ id: "app-1", status: "approved" });
      expect(mockUpdateApplicationStatus).toHaveBeenCalledWith(
        "org-1",
        "00000000-0000-0000-0000-000000000001",
        "approved",
        TX,
      );
    });

    it("returns error when applications:write scope is missing", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: ["applications:read"], keyId: "k1" });

      const result = (await callTool(server, "playaos_update_application", {
        applicationId: "00000000-0000-0000-0000-000000000001",
        status: "approved",
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBe(true);
      expect(result.content[0]!.text).toContain("applications:write");
      expect(mockUpdateApplicationStatus).not.toHaveBeenCalled();
    });

    it("exposes 'Application not found' verbatim (whitelisted)", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockUpdateApplicationStatus.mockRejectedValueOnce(new Error("Application not found"));

      const result = (await callTool(server, "playaos_update_application", {
        applicationId: "00000000-0000-0000-0000-000000000099",
        status: "approved",
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBe(true);
      expect(result.content[0]!.text).toBe("Application not found");
    });

    it("refuses an application on an archived event with EVENT_READ_ONLY, without writing", async () => {
      // Arrange
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockLockApplication.mockResolvedValueOnce({ eventId: ARCHIVED_EVENT.id });
      mockAssertEventWritable.mockRejectedValueOnce(
        readOnlyError("This event is archived and read-only", { eventId: ARCHIVED_EVENT.id }),
      );

      // Act
      const result = (await callTool(server, "playaos_update_application", {
        applicationId: "00000000-0000-4000-8000-000000000001",
        status: "approved",
      })) as ToolResultLike;

      // Assert
      expect(scopeError(result)).toEqual({
        error: "This event is archived and read-only",
        code: "EVENT_READ_ONLY",
        details: { eventId: ARCHIVED_EVENT.id },
      });
      expect(mockLockApplication).toHaveBeenCalledWith(TX, "org-1", "00000000-0000-4000-8000-000000000001");
      expect(mockAssertEventWritable).toHaveBeenCalledWith(TX, "org-1", ARCHIVED_EVENT.id);
      expect(mockUpdateApplicationStatus).not.toHaveBeenCalled();
    });

    it("locks the application, checks its published event, then updates on the same transaction", async () => {
      // Arrange
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockLockApplication.mockResolvedValueOnce({ eventId: EVENT.id });
      mockUpdateApplicationStatus.mockResolvedValueOnce({ id: "app-1", status: "waitlisted" });

      // Act
      const result = (await callTool(server, "playaos_update_application", {
        applicationId: "00000000-0000-4000-8000-000000000001",
        status: "waitlisted",
      })) as ToolResultLike;

      // Assert
      expect(result.isError).toBeUndefined();
      expect(mockAssertEventWritable).toHaveBeenCalledWith(TX, "org-1", EVENT.id);
      expect(mockUpdateApplicationStatus).toHaveBeenCalledWith(
        "org-1",
        "00000000-0000-4000-8000-000000000001",
        "waitlisted",
        TX,
      );
      const [rowLock] = mockLockApplication.mock.invocationCallOrder;
      const [eventCheck] = mockAssertEventWritable.mock.invocationCallOrder;
      const [written] = mockUpdateApplicationStatus.mock.invocationCallOrder;
      expect(rowLock).toBeLessThan(eventCheck);
      expect(eventCheck).toBeLessThan(written);
    });

    it("answers 'Application not found' before the event check when the application is missing", async () => {
      // Arrange
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockLockApplication.mockResolvedValueOnce(null);

      // Act
      const result = (await callTool(server, "playaos_update_application", {
        applicationId: "00000000-0000-4000-8000-000000000099",
        status: "approved",
      })) as ToolResultLike;

      // Assert
      expect(result.content[0]!.text).toBe("Application not found");
      expect(mockAssertEventWritable).not.toHaveBeenCalled();
      expect(mockUpdateApplicationStatus).not.toHaveBeenCalled();
    });
  });

  describe("playaos_signup_shift", () => {
    it("signs up the member when scope is present", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockSignupForShift.mockResolvedValueOnce({ id: "signup-1" });

      const result = (await callTool(server, "playaos_signup_shift", {
        shiftId: "00000000-0000-0000-0000-000000000002",
        memberId: "00000000-0000-0000-0000-000000000003",
        role: "lead",
        year: ANNUAL_YEAR,
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(result.content[0]!.text);
      expect(parsed.signup).toEqual({ id: "signup-1" });
      // Routed through the shared guard (PLA-983): same guard the portal and REST use, so
      // the MCP surface can no longer book unpublished/past/out-of-window shifts.
      expect(mockSignupForShift).toHaveBeenCalledWith({
        orgId: "org-1",
        targetProfileId: "00000000-0000-0000-0000-000000000003",
        // An org API key has no member identity, so there is no actor to attribute this to.
        // null is honest; a fabricated id would poison signed_up_by_user_id.
        actorProfileId: null,
        shiftId: "00000000-0000-0000-0000-000000000002",
        role: "lead",
        // A year with no event: the guard gets the resolved year and books only event-less shifts.
        annualYear: ANNUAL_YEAR,
      });
      expect(parsed.scope).toMatchObject({ kind: "annual", year: ANNUAL_YEAR });
    });

    it("returns error when shift is full (whitelisted user-facing message)", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockSignupForShift.mockRejectedValueOnce(new Error("Shift is full"));

      const result = (await callTool(server, "playaos_signup_shift", {
        shiftId: "00000000-0000-0000-0000-000000000002",
        memberId: "00000000-0000-0000-0000-000000000003",
        eventId: EVENT.id,
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBe(true);
      expect(result.content[0]!.text).toBe("Shift is full");
    });

    it("returns the EVENT_READ_ONLY envelope, not 'Internal error', for an archived event's shift", async () => {
      // Arrange
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      // signup-guards throws portal-infra ForbiddenError(SHIFT_EVENT_READ_ONLY): an ActionError.
      const forbidden = Object.assign(new Error("This event is archived and its shifts are read-only"), {
        name: "ActionError",
        code: "FORBIDDEN",
      });
      mockSignupForShift.mockRejectedValueOnce(forbidden);

      // Act
      const result = (await callTool(server, "playaos_signup_shift", {
        shiftId: "00000000-0000-4000-8000-000000000002",
        memberId: "00000000-0000-4000-8000-000000000003",
        eventId: EVENT.id,
      })) as ToolResultLike;

      // Assert
      expect(scopeError(result)).toEqual({
        error: "This event is archived and its shifts are read-only",
        code: "EVENT_READ_ONLY",
      });
    });

    // playa-0i3qp.11.27: the scope is resolved once here and handed to the guard, which never
    // re-reads the active year.
    const SIGNUP = {
      shiftId: "00000000-0000-4000-8000-000000000002",
      memberId: "00000000-0000-4000-8000-000000000003",
    };

    it("binds an eventId signup to that event", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockSignupForShift.mockResolvedValueOnce({ id: "signup-1" });

      await callTool(server, "playaos_signup_shift", { ...SIGNUP, eventId: EVENT.id });

      expect(mockSignupForShift).toHaveBeenCalledWith(expect.objectContaining({ eventId: EVENT.id }));
      expect(mockSignupForShift.mock.calls[0]?.[0]).not.toHaveProperty("annualYear");
    });

    it("uses the configured camp year when neither param is sent, once, before the guard", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetActiveYear.mockResolvedValue({ year: ANNUAL_YEAR });
      mockSignupForShift.mockResolvedValueOnce({ id: "signup-1" });

      await callTool(server, "playaos_signup_shift", SIGNUP);

      expect(mockGetActiveYear).toHaveBeenCalledTimes(1);
      expect(mockSignupForShift).toHaveBeenCalledWith(expect.objectContaining({ annualYear: ANNUAL_YEAR }));
    });

    it("returns the annual refusal of an event's shift as a VALIDATION envelope, not Internal error", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetActiveYear.mockResolvedValue({ year: ANNUAL_YEAR });
      // The real shape: a host-side portal-infra ValidationError, another module copy.
      const refusal = Object.assign(new Error(ANNUAL_EVENT_SHIFT_MESSAGE), { name: "ActionError", code: "VALIDATION" });
      mockSignupForShift.mockRejectedValueOnce(refusal);

      const result = (await callTool(server, "playaos_signup_shift", SIGNUP)) as {
        isError?: boolean;
        content: Array<{ text: string }>;
      };

      expect(result.isError).toBe(true);
      expect(JSON.parse(result.content[0]?.text ?? "")).toEqual({
        error: ANNUAL_EVENT_SHIFT_MESSAGE,
        code: "VALIDATION",
        details: { year: ANNUAL_YEAR },
      });
    });

    it("keeps sanitizing any other ActionError from the guard", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetActiveYear.mockResolvedValue({ year: ANNUAL_YEAR });
      const other = Object.assign(new Error('relation "shifts" does not exist'), {
        name: "ActionError",
        code: "VALIDATION",
      });
      mockSignupForShift.mockRejectedValueOnce(other);

      const result = (await callTool(server, "playaos_signup_shift", SIGNUP)) as { content: Array<{ text: string }> };

      expect(result.content[0]?.text).toBe("Internal error");
    });

    it("mirrors the guard's annual refusal copy exactly", () => {
      const guards = readFileSync(
        resolve(dirname(fileURLToPath(import.meta.url)), "../../../portal-data/src/shifts/signup-guards.ts"),
        "utf8",
      );
      expect(/export const ANNUAL_EVENT_SHIFT = "([^"]+)"/.exec(guards)?.[1]).toBe(ANNUAL_EVENT_SHIFT_MESSAGE);
    });

    it("resolves a camp year with one event to that event", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetActiveYear.mockResolvedValue({ year: MATCHED_YEAR });
      mockSignupForShift.mockResolvedValueOnce({ id: "signup-1" });

      await callTool(server, "playaos_signup_shift", SIGNUP);

      expect(mockSignupForShift).toHaveBeenCalledWith(expect.objectContaining({ eventId: EVENT.id }));
    });

    it.each([
      ["a year shared by several events", { year: AMBIGUOUS_YEAR }, "EVENT_REQUIRED"],
      ["an archived event", { eventId: ARCHIVED_EVENT.id }, "EVENT_READ_ONLY"],
      ["no scope and no configured camp year", {}, "VALIDATION"],
    ])("refuses %s before reaching the guard", async (_label, params, code) => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      const result = (await callTool(server, "playaos_signup_shift", { ...SIGNUP, ...params })) as ToolResultLike;

      expect(scopeError(result)).toMatchObject({ code });
      expect(mockSignupForShift).not.toHaveBeenCalled();
    });
  });

  describe("playaos_collect_dues", () => {
    const MEMBER_ID = "00000000-0000-0000-0000-000000000004";
    const MOCK_PROFILE = {
      id: MEMBER_ID,
      firstName: "Jane",
      lastName: "Doe",
      name: "Jane Doe",
      email: "jane@example.com",
      orgId: "org-1",
    };
    const MOCK_DUES = [
      {
        userId: MEMBER_ID,
        year: 2025,
        paymentStatus: "unpaid",
        amountOwed: "200.00",
        amountPaid: "0.00",
        balance: "200.00",
      },
    ];

    it("returns dues status and payment link when member exists", async () => {
      vi.stubEnv("PLAYAOS_API_URL", "https://wafflecamp.playaos.app");
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetProfileById.mockResolvedValueOnce(MOCK_PROFILE);
      mockGetDuesStatus.mockResolvedValueOnce(MOCK_DUES);

      const result = (await callTool(server, "playaos_collect_dues", {
        memberId: MEMBER_ID,
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(result.content[0]!.text);
      expect(parsed.memberId).toBe(MEMBER_ID);
      expect(parsed.memberName).toBe("Jane Doe");
      expect(parsed.email).toBe("jane@example.com");
      expect(parsed.duesStatus).toEqual(MOCK_DUES);
      expect(parsed.paymentLink).toBe("https://wafflecamp.playaos.app/member/pay-dues");
      expect(mockGetProfileById).toHaveBeenCalledWith(MEMBER_ID, "org-1");
      expect(mockGetDuesStatus).toHaveBeenCalledWith("org-1", { userId: MEMBER_ID });
    });

    it("returns empty duesStatus when member has no fee assignments", async () => {
      vi.stubEnv("PLAYAOS_API_URL", "https://wafflecamp.playaos.app");
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetProfileById.mockResolvedValueOnce(MOCK_PROFILE);
      mockGetDuesStatus.mockResolvedValueOnce([]);

      const result = (await callTool(server, "playaos_collect_dues", {
        memberId: MEMBER_ID,
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(result.content[0]!.text);
      expect(parsed.duesStatus).toEqual([]);
    });

    it("returns 'Member not found' when profile does not exist", async () => {
      vi.stubEnv("PLAYAOS_API_URL", "https://wafflecamp.playaos.app");
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetProfileById.mockResolvedValueOnce(undefined);

      const result = (await callTool(server, "playaos_collect_dues", {
        memberId: MEMBER_ID,
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBe(true);
      expect(result.content[0]!.text).toBe("Member not found");
      expect(mockGetDuesStatus).not.toHaveBeenCalled();
    });

    it("returns error when PLAYAOS_API_URL is not configured", async () => {
      vi.stubEnv("PLAYAOS_API_URL", "");
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetProfileById.mockResolvedValueOnce(MOCK_PROFILE);

      const result = (await callTool(server, "playaos_collect_dues", {
        memberId: MEMBER_ID,
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBe(true);
      expect(result.content[0]!.text).toContain("PLAYAOS_API_URL");
      expect(mockGetDuesStatus).not.toHaveBeenCalled();
    });

    it("reads one event's balance for eventId", async () => {
      vi.stubEnv("PLAYAOS_API_URL", "https://wafflecamp.playaos.app");
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetProfileById.mockResolvedValueOnce(MOCK_PROFILE);
      mockListEventDuesStatus.mockResolvedValueOnce([{ userId: MEMBER_ID, eventId: EVENT.id, balance: "50" }]);

      const result = (await callTool(server, "playaos_collect_dues", {
        memberId: MEMBER_ID,
        eventId: EVENT.id,
      })) as ToolResultLike;

      const parsed = JSON.parse(result.content[0]!.text);
      expect(parsed.scope).toMatchObject({ kind: "event", eventId: EVENT.id });
      expect(parsed.duesStatus).toEqual([{ userId: MEMBER_ID, eventId: EVENT.id, balance: "50" }]);
      expect(mockListEventDuesStatus).toHaveBeenCalledWith("org-1", EVENT.id, { userId: MEMBER_ID });
      expect(mockGetDuesStatus).not.toHaveBeenCalled();
      // Checkout must open the same event as the returned balance, not the saved event preference.
      expect(parsed.paymentLink).toBe(`https://wafflecamp.playaos.app/member/pay-dues?eventId=${EVENT.id}`);
    });

    it("still reads an archived event's balance: a dues lookup is not a refused write", async () => {
      // Arrange
      vi.stubEnv("PLAYAOS_API_URL", "https://wafflecamp.playaos.app");
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetProfileById.mockResolvedValueOnce(MOCK_PROFILE);
      mockListEventDuesStatus.mockResolvedValueOnce([{ userId: MEMBER_ID, eventId: ARCHIVED_EVENT.id, balance: "0" }]);

      // Act
      const result = (await callTool(server, "playaos_collect_dues", {
        memberId: MEMBER_ID,
        eventId: ARCHIVED_EVENT.id,
      })) as ToolResultLike;

      // Assert
      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(result.content[0]!.text);
      expect(parsed.scope).toMatchObject({ kind: "event", eventId: ARCHIVED_EVENT.id });
      expect(mockListEventDuesStatus).toHaveBeenCalledWith("org-1", ARCHIVED_EVENT.id, { userId: MEMBER_ID });
    });

    // playa-0i3qp.29: with neither param the balance comes from the active year's event, so the
    // checkout link must name that event or /member/pay-dues could charge another event's ledger.
    it("uses the active year's event for both the balance and the payment link with neither param", async () => {
      vi.stubEnv("PLAYAOS_API_URL", "https://wafflecamp.playaos.app");
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetProfileById.mockResolvedValueOnce(MOCK_PROFILE);
      mockGetActiveYear.mockResolvedValue({ year: MATCHED_YEAR });
      mockListEventDuesStatus.mockResolvedValueOnce([{ userId: MEMBER_ID, eventId: EVENT.id, balance: "50" }]);

      const result = (await callTool(server, "playaos_collect_dues", { memberId: MEMBER_ID })) as ToolResultLike;

      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(result.content[0]!.text);
      expect(parsed.scope).toMatchObject({ kind: "event", eventId: EVENT.id, year: MATCHED_YEAR });
      expect(parsed.duesStatus).toEqual([{ userId: MEMBER_ID, eventId: EVENT.id, balance: "50", year: MATCHED_YEAR }]);
      expect(mockListEventDuesStatus).toHaveBeenCalledWith("org-1", EVENT.id, { userId: MEMBER_ID });
      expect(mockGetDuesStatus).not.toHaveBeenCalled();
      expect(parsed.paymentLink).toBe(`https://wafflecamp.playaos.app/member/pay-dues?eventId=${EVENT.id}`);
    });

    it("returns EVENT_REQUIRED, not an internal error, when the active year has several events", async () => {
      vi.stubEnv("PLAYAOS_API_URL", "https://wafflecamp.playaos.app");
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetProfileById.mockResolvedValueOnce(MOCK_PROFILE);
      mockGetActiveYear.mockResolvedValue({ year: AMBIGUOUS_YEAR });

      const result = (await callTool(server, "playaos_collect_dues", { memberId: MEMBER_ID })) as ToolResultLike;

      expect(result.isError).toBe(true);
      expect(JSON.parse(result.content[0]!.text)).toMatchObject({ code: "EVENT_REQUIRED" });
      expect(mockGetDuesStatus).not.toHaveBeenCalled();
      expect(mockListEventDuesStatus).not.toHaveBeenCalled();
    });

    it("keeps the annual read for a year with no event", async () => {
      vi.stubEnv("PLAYAOS_API_URL", "https://wafflecamp.playaos.app");
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetProfileById.mockResolvedValueOnce(MOCK_PROFILE);
      mockGetAnnualPaymentStatus.mockResolvedValueOnce([
        { userId: "someone-else", amountOwed: "50", amountPaid: "0", balance: "50", paymentStatus: "unpaid" },
        { userId: MEMBER_ID, amountOwed: "300", amountPaid: "300", balance: "0", paymentStatus: "paid" },
      ]);

      const result = (await callTool(server, "playaos_collect_dues", {
        memberId: MEMBER_ID,
        year: ANNUAL_YEAR,
      })) as ToolResultLike;

      const parsed = JSON.parse(result.content[0]!.text);
      expect(parsed.scope).toEqual({ kind: "annual", year: ANNUAL_YEAR, eventId: null });
      // That year's status for this member only, not the active-year view (empty for other years).
      expect(parsed.duesStatus).toEqual([
        {
          userId: MEMBER_ID,
          year: ANNUAL_YEAR,
          paymentStatus: "paid",
          amountOwed: "300",
          amountPaid: "300",
          balance: "0",
        },
      ]);
      expect(mockGetAnnualPaymentStatus).toHaveBeenCalledWith("org-1", ANNUAL_YEAR);
      expect(mockGetDuesStatus).not.toHaveBeenCalled();
    });

    it("rejects an ambiguous year with EVENT_REQUIRED", async () => {
      vi.stubEnv("PLAYAOS_API_URL", "https://wafflecamp.playaos.app");
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetProfileById.mockResolvedValueOnce(MOCK_PROFILE);

      const body = scopeError(
        (await callTool(server, "playaos_collect_dues", {
          memberId: MEMBER_ID,
          year: AMBIGUOUS_YEAR,
        })) as ToolResultLike,
      );

      expect(body.code).toBe("EVENT_REQUIRED");
      expect(mockGetDuesStatus).not.toHaveBeenCalled();
      expect(mockListEventDuesStatus).not.toHaveBeenCalled();
    });

    it("rejects a foreign eventId with NOT_FOUND", async () => {
      vi.stubEnv("PLAYAOS_API_URL", "https://wafflecamp.playaos.app");
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockGetProfileById.mockResolvedValueOnce(MOCK_PROFILE);

      const body = scopeError(
        (await callTool(server, "playaos_collect_dues", {
          memberId: MEMBER_ID,
          eventId: FOREIGN_EVENT_ID,
        })) as ToolResultLike,
      );

      expect(body.code).toBe("NOT_FOUND");
      expect(mockListEventDuesStatus).not.toHaveBeenCalled();
    });

    it("returns scope error when dues:write is missing", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: ["dues:read"], keyId: "k1" });

      const result = (await callTool(server, "playaos_collect_dues", {
        memberId: MEMBER_ID,
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBe(true);
      expect(result.content[0]!.text).toContain("dues:write");
    });
  });

  describe("playaos_send_email", () => {
    const SEND_MEMBER_ID = "00000000-0000-4000-8000-000000000005";

    it("delegates to the REST endpoint and returns counts", async () => {
      vi.stubEnv("PLAYAOS_API_URL", "https://wafflecamp.playaos.app");
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      const mockResponse = {
        sentCount: 1,
        failedCount: 0,
        recipients: [{ memberId: SEND_MEMBER_ID, email: "a@b.com", status: "sent" }],
      };
      vi.spyOn(global, "fetch").mockResolvedValueOnce(new Response(JSON.stringify(mockResponse), { status: 200 }));

      const result = (await callTool(server, "playaos_send_email", {
        memberIds: [SEND_MEMBER_ID],
        templateKey: "welcome",
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(result.content[0]!.text);
      expect(parsed.sentCount).toBe(1);
      expect(parsed.failedCount).toBe(0);
    });

    it("returns error when portal endpoint fails", async () => {
      vi.stubEnv("PLAYAOS_API_URL", "https://wafflecamp.playaos.app");
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      vi.spyOn(global, "fetch").mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Failed to look up members" }), { status: 500 }),
      );

      const result = (await callTool(server, "playaos_send_email", {
        memberIds: [SEND_MEMBER_ID],
        templateKey: "welcome",
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBe(true);
      expect(result.content[0]!.text).toContain("Email send failed");
    });

    it("returns error when PLAYAOS_API_URL is not configured", async () => {
      vi.stubEnv("PLAYAOS_API_URL", "");
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      const result = (await callTool(server, "playaos_send_email", {
        memberIds: [SEND_MEMBER_ID],
        templateKey: "welcome",
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBe(true);
      expect(result.content[0]!.text).toContain("PLAYAOS_API_URL");
    });

    it("returns scope error when emails:write is missing", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: [], keyId: "k1" });

      const result = (await callTool(server, "playaos_send_email", {
        memberIds: [SEND_MEMBER_ID],
        templateKey: "welcome",
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBe(true);
      expect(result.content[0]!.text).toContain("emails:write");
    });
  });

  describe("playaos_create_document", () => {
    const DOC = { name: "Waiver", documentType: "waiver" };

    it("attaches the document to the event for eventId, labelled with the event's start year", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      const result = (await callTool(server, "playaos_create_document", {
        ...DOC,
        eventId: EVENT.id,
      })) as ToolResultLike;

      expect(result.isError).toBeUndefined();
      expect(mockCreateDocument).toHaveBeenCalledWith(
        expect.objectContaining({ orgId: "org-1", eventId: EVENT.id, year: 2026, name: "Waiver" }),
      );
      expect(JSON.parse(result.content[0]!.text).scope).toMatchObject({ kind: "event", eventId: EVENT.id, year: 2026 });
    });

    it("resolves a year with one event to that event", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      await callTool(server, "playaos_create_document", { ...DOC, year: MATCHED_YEAR });

      expect(mockCreateDocument).toHaveBeenCalledWith(
        expect.objectContaining({ eventId: EVENT.id, year: MATCHED_YEAR }),
      );
    });

    it("keeps the annual row for a year with no event", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      await callTool(server, "playaos_create_document", { ...DOC, year: ANNUAL_YEAR });

      expect(mockCreateDocument).toHaveBeenCalledWith(expect.objectContaining({ eventId: null, year: ANNUAL_YEAR }));
    });

    it.each([
      ["an ambiguous year", { year: AMBIGUOUS_YEAR }, "EVENT_REQUIRED"],
      ["a foreign eventId", { eventId: FOREIGN_EVENT_ID }, "NOT_FOUND"],
      ["neither eventId nor year", {}, "VALIDATION"],
    ])("rejects %s without writing", async (_label, scope, code) => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      const body = scopeError(
        (await callTool(server, "playaos_create_document", { ...DOC, ...scope })) as ToolResultLike,
      );

      expect(body.code).toBe(code);
      expect(mockCreateDocument).not.toHaveBeenCalled();
    });

    it.each([
      ["an archived eventId", { eventId: ARCHIVED_EVENT.id }, { eventId: ARCHIVED_EVENT.id }],
      ["a year whose only event is archived", { year: ARCHIVED_YEAR }, { eventId: ARCHIVED_EVENT.id }],
      ["a year whose events are all archived", { year: ALL_ARCHIVED_YEAR }, undefined],
    ])("refuses %s with EVENT_READ_ONLY, without writing", async (_label, scope, details) => {
      // Arrange
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      // Act
      const result = (await callTool(server, "playaos_create_document", { ...DOC, ...scope })) as ToolResultLike;

      // Assert
      const body = scopeError(result);
      expect(body).toMatchObject({ error: "This event is archived and read-only", code: "EVENT_READ_ONLY" });
      expect(body.details).toEqual(details);
      expect(mockCreateDocument).not.toHaveBeenCalled();
    });
  });

  describe("playaos_create_shelter", () => {
    const OWNER = "00000000-0000-4000-8000-0000000000c1";
    const SHELTER = { ownerUserId: OWNER, shelterType: "tent" };

    it("places the shelter in the event when the owner participates", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockListEventParticipations.mockResolvedValueOnce([{ profileId: OWNER, eventId: EVENT.id }]);

      const result = (await callTool(server, "playaos_create_shelter", {
        ...SHELTER,
        eventId: EVENT.id,
      })) as ToolResultLike;

      expect(result.isError).toBeUndefined();
      expect(mockListEventParticipations).toHaveBeenCalledWith("org-1", EVENT.id);
      expect(mockCreateShelter).toHaveBeenCalledWith(
        "org-1",
        expect.objectContaining({ ownerUserId: OWNER, eventId: EVENT.id, year: 2026 }),
        { writableEventId: EVENT.id },
      );
    });

    it("rejects an owner who does not participate in the event, without writing", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockListEventParticipations.mockResolvedValueOnce([{ profileId: "someone-else", eventId: EVENT.id }]);

      const body = scopeError(
        (await callTool(server, "playaos_create_shelter", { ...SHELTER, eventId: EVENT.id })) as ToolResultLike,
      );

      expect(body.code).toBe("VALIDATION");
      expect(body.details).toEqual({ fields: { ownerUserId: "Not a participant in eventId" } });
      expect(mockCreateShelter).not.toHaveBeenCalled();
    });

    it("keeps the annual row for a year-only call even when the year has one event", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      const result = (await callTool(server, "playaos_create_shelter", {
        ...SHELTER,
        year: MATCHED_YEAR,
      })) as ToolResultLike;

      expect(result.isError).toBeUndefined();
      expect(mockCreateShelter).toHaveBeenCalledWith(
        "org-1",
        expect.objectContaining({ eventId: null, year: MATCHED_YEAR }),
        // The annual row still checks the year's event in the transaction (ADR-132).
        { writableEventId: EVENT.id },
      );
      expect(mockListEventParticipations).not.toHaveBeenCalled();
      expect(JSON.parse(result.content[0]!.text).scope).toEqual({ kind: "annual", year: MATCHED_YEAR, eventId: null });
    });

    it("keeps the annual row for a year with no event", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      await callTool(server, "playaos_create_shelter", { ...SHELTER, year: ANNUAL_YEAR });

      expect(mockCreateShelter).toHaveBeenCalledWith(
        "org-1",
        expect.objectContaining({ eventId: null, year: ANNUAL_YEAR }),
        { writableEventId: null },
      );
      expect(mockListEventParticipations).not.toHaveBeenCalled();
    });

    /** portal-infra's NotFoundError, by shape: the tool matches name and code, not the class. */
    const domainError = (code: string, message: string) =>
      Object.assign(new Error(message), { name: "ActionError", code });

    it("answers an owner missing from the org as NOT_FOUND, not an internal error (playa-0i3qp.11.2.43)", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockCreateShelter.mockRejectedValueOnce(domainError("NOT_FOUND", `Owner not found: ${OWNER}`));

      const body = scopeError(
        (await callTool(server, "playaos_create_shelter", { ...SHELTER, year: ANNUAL_YEAR })) as ToolResultLike,
      );

      expect(body).toEqual({ error: `Owner not found: ${OWNER}`, code: "NOT_FOUND" });
    });

    it("still sanitizes any other domain error from the create", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockCreateShelter.mockRejectedValueOnce(
        domainError("CONFLICT", "duplicate key value violates unique constraint"),
      );

      const result = (await callTool(server, "playaos_create_shelter", {
        ...SHELTER,
        year: ANNUAL_YEAR,
      })) as ToolResultLike;

      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toBe("Internal error");
    });

    it.each([
      ["an ambiguous year", { year: AMBIGUOUS_YEAR }, "EVENT_REQUIRED"],
      ["a foreign eventId", { eventId: FOREIGN_EVENT_ID }, "NOT_FOUND"],
      ["neither eventId nor year", {}, "VALIDATION"],
    ])("rejects %s without writing", async (_label, scope, code) => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      const body = scopeError(
        (await callTool(server, "playaos_create_shelter", { ...SHELTER, ...scope })) as ToolResultLike,
      );

      expect(body.code).toBe(code);
      expect(mockCreateShelter).not.toHaveBeenCalled();
    });

    it.each([
      ["an archived eventId", { eventId: ARCHIVED_EVENT.id }],
      // Q6: not moved to the year's annual rows when the year's only event is archived.
      ["a year whose only event is archived", { year: ARCHIVED_YEAR }],
    ])("refuses %s with EVENT_READ_ONLY, without writing", async (_label, scope) => {
      // Arrange
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });

      // Act
      const result = (await callTool(server, "playaos_create_shelter", { ...SHELTER, ...scope })) as ToolResultLike;

      // Assert
      expect(scopeError(result)).toEqual({
        error: "This event is archived and read-only",
        code: "EVENT_READ_ONLY",
        details: { eventId: ARCHIVED_EVENT.id },
      });
      expect(mockListEventParticipations).not.toHaveBeenCalled();
      expect(mockCreateShelter).not.toHaveBeenCalled();
    });
  });
});
