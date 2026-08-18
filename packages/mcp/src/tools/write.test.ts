import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockValidate = vi.fn();
const mockUpdateApplicationStatus = vi.fn();
const mockSignupForShift = vi.fn();
const mockGetProfileById = vi.fn();
const mockGetDuesStatus = vi.fn();

vi.mock("@playa-os/portal-data/shifts/signup-guards", () => ({
  signUpMemberForShift: (...args: unknown[]) => mockSignupForShift(...args),
}));

vi.mock("@playa-os/db", () => ({
  validateApiKey: (raw: string) => mockValidate(raw),
  updateApplicationStatus: (...args: unknown[]) => mockUpdateApplicationStatus(...args),
  getProfileById: (...args: unknown[]) => mockGetProfileById(...args),
  getDuesStatus: (...args: unknown[]) => mockGetDuesStatus(...args),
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

import { registerWriteTools } from "./write";

const ORIGINAL_ENV = process.env.PLAYAOS_API_KEY;
const FULL_SCOPES = ["applications:write", "shifts:write", "dues:write", "emails:write"];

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
    mockSignupForShift.mockReset();
    mockGetProfileById.mockReset();
    mockGetDuesStatus.mockReset();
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
  });

  describe("playaos_signup_shift", () => {
    it("signs up the member when scope is present", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockSignupForShift.mockResolvedValueOnce({ id: "signup-1" });

      const result = (await callTool(server, "playaos_signup_shift", {
        shiftId: "00000000-0000-0000-0000-000000000002",
        memberId: "00000000-0000-0000-0000-000000000003",
        role: "lead",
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
      });
    });

    it("returns error when shift is full (whitelisted user-facing message)", async () => {
      mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
      mockSignupForShift.mockRejectedValueOnce(new Error("Shift is full"));

      const result = (await callTool(server, "playaos_signup_shift", {
        shiftId: "00000000-0000-0000-0000-000000000002",
        memberId: "00000000-0000-0000-0000-000000000003",
      })) as { content: Array<{ text: string }>; isError?: boolean };

      expect(result.isError).toBe(true);
      expect(result.content[0]!.text).toBe("Shift is full");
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
});
