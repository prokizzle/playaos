import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAuth,
  mockGetProfileById,
  mockCreateServiceClient,
  mockInvalidateAdminWebhooks,
  mockLogError,
  mockFrom,
  mockRpc,
  mockProcessGivebutterPayment,
  mockProcessGivebutterRefundCreated,
  mockProcessGivebutterTicket,
} = vi.hoisted(() => ({
  mockRequireAuth: vi.fn(),
  mockGetProfileById: vi.fn(),
  mockCreateServiceClient: vi.fn(),
  mockInvalidateAdminWebhooks: vi.fn(),
  mockLogError: vi.fn(),
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockProcessGivebutterPayment: vi.fn(),
  mockProcessGivebutterRefundCreated: vi.fn(),
  mockProcessGivebutterTicket: vi.fn(),
}));

vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Unknown error" };
    }
  }),
}));

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: mockRequireAuth,
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: mockLogError,
}));

vi.mock("@/lib/queries", () => ({
  ADMIN_LEVEL_ROLES: ["admin", "super_admin"],
  getProfileById: mockGetProfileById,
}));

vi.mock("@/lib/cache", () => ({
  invalidate: {
    adminWebhooks: mockInvalidateAdminWebhooks,
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: mockCreateServiceClient,
}));

vi.mock("@/lib/webhooks/givebutter", () => ({
  processGivebutterPayment: mockProcessGivebutterPayment,
  processGivebutterRefundCreated: mockProcessGivebutterRefundCreated,
  processGivebutterTicket: mockProcessGivebutterTicket,
}));

import { matchFailedWebhook, retryAllFailed } from "./actions";

interface FailedLogRow {
  id: string;
}

const mockFailedLogQuery = (logs: FailedLogRow[] | null, error: Error | null = null) => {
  const providerEq = vi.fn().mockResolvedValue({ data: logs, error });
  const statusEq = vi.fn().mockReturnValue({ eq: providerEq });
  const select = vi.fn().mockReturnValue({ eq: statusEq });
  mockFrom.mockImplementation((table: string) => {
    if (table === "webhook_logs") return { select };
    return {};
  });
  return { providerEq, statusEq, select };
};

// ─── Helpers for matchFailedWebhook tests ───────────────────────────────────

const FAILED_LOG = {
  id: "wh-abc",
  processing_status: "failed",
  provider: "givebutter",
  event_type: "transaction.succeeded",
  payload: { data: { email: "old@example.com" } },
};

const ACTIVE_PROFILE = {
  id: "profile-1",
  email: "matched@example.com",
  status: "active",
};

/**
 * Builds a minimal Supabase query chain that resolves `.single()` with the given value.
 */
function makeSingle(result: { data: unknown; error: unknown }) {
  const single = vi.fn().mockResolvedValue(result);
  const eqInner = vi.fn().mockReturnValue({ single });
  const eq = vi.fn().mockReturnValue({ eq: eqInner, single });
  const select = vi.fn().mockReturnValue({ eq });
  return { select, eq, eqInner, single };
}

/**
 * Builds a chain for `.update({}).eq()` that resolves with the given result.
 */
function makeUpdate(result: { error: unknown }) {
  const eq = vi.fn().mockResolvedValue(result);
  const update = vi.fn().mockReturnValue({ eq });
  return { update, eq };
}

/**
 * Builds a chain for `.insert({})` that resolves with the given result.
 */
function makeInsert(result: { error: unknown }) {
  const insert = vi.fn().mockResolvedValue(result);
  return { insert };
}

describe("matchFailedWebhook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ id: "admin-user" });
    mockGetProfileById.mockResolvedValue({ data: { role: "admin", is_developer: false } });
    mockProcessGivebutterPayment.mockResolvedValue(undefined);
  });

  it("rejects when webhook is not in failed status", async () => {
    const logChain = makeSingle({ data: { ...FAILED_LOG, processing_status: "processed" }, error: null });
    mockFrom.mockImplementation((table: string) => {
      if (table === "webhook_logs") return { select: logChain.select };
      return {};
    });
    mockCreateServiceClient.mockReturnValue({ from: mockFrom });

    const result = await matchFailedWebhook("wh-abc", { kind: "candidate", profileId: "profile-1" });

    expect(result).toMatchObject({ success: false });
    expect((result as { error: string }).error).toMatch(/processed/);
  });

  it("rejects when candidate profile is not found", async () => {
    const logChain = makeSingle({ data: FAILED_LOG, error: null });
    const profileChain = makeSingle({ data: null, error: { message: "not found" } });

    mockFrom.mockImplementation((table: string) => {
      if (table === "webhook_logs") return { select: logChain.select };
      if (table === "profiles") return { select: profileChain.select };
      return {};
    });
    mockCreateServiceClient.mockReturnValue({ from: mockFrom });

    const result = await matchFailedWebhook("wh-abc", { kind: "candidate", profileId: "profile-99" });

    expect(result).toMatchObject({ success: false });
    expect((result as { error: string }).error).toMatch(/Profile/);
  });

  it("rejects when free-text email does not resolve to a profile", async () => {
    const logChain = makeSingle({ data: FAILED_LOG, error: null });
    const profileChain = makeSingle({ data: null, error: { message: "not found" } });

    mockFrom.mockImplementation((table: string) => {
      if (table === "webhook_logs") return { select: logChain.select };
      if (table === "profiles") return { select: profileChain.select };
      return {};
    });
    mockCreateServiceClient.mockReturnValue({ from: mockFrom });

    const result = await matchFailedWebhook("wh-abc", { kind: "email", email: "nobody@example.com" });

    expect(result).toMatchObject({ success: false });
    expect((result as { error: string }).error).toMatch(/Profile/i);
  });

  it("succeeds on happy path with candidate selection", async () => {
    // webhook_logs is queried twice: once for the match check, once inside replayWebhookEntry
    let webhookLogsCallCount = 0;
    const logChainFirst = makeSingle({ data: FAILED_LOG, error: null });
    // replayWebhookEntry re-fetches from DB after the email update — it sees status="failed" still
    const logChainSecond = makeSingle({
      data: { ...FAILED_LOG, payload: { data: { email: ACTIVE_PROFILE.email } } },
      error: null,
    });
    const profileChain = makeSingle({ data: ACTIVE_PROFILE, error: null });
    const updateChain = makeUpdate({ error: null });
    const insertChain = makeInsert({ error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "webhook_logs") {
        webhookLogsCallCount += 1;
        return { select: webhookLogsCallCount === 1 ? logChainFirst.select : logChainSecond.select, ...updateChain };
      }
      if (table === "profiles") return { select: profileChain.select };
      if (table === "webhook_match_audit") return insertChain;
      return {};
    });
    mockCreateServiceClient.mockReturnValue({ from: mockFrom });

    const result = await matchFailedWebhook("wh-abc", { kind: "candidate", profileId: ACTIVE_PROFILE.id });

    expect(result).toEqual({ success: true, data: undefined });
    expect(updateChain.update).toHaveBeenCalledOnce();
    expect(insertChain.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        webhook_id: "wh-abc",
        matched_by_user_id: "admin-user",
        matched_to_profile_id: ACTIVE_PROFILE.id,
        original_email: "old@example.com",
        new_email: ACTIVE_PROFILE.email,
      }),
    );
    expect(mockProcessGivebutterPayment).toHaveBeenCalledOnce();
    expect(mockInvalidateAdminWebhooks).toHaveBeenCalledOnce();
  });
});

describe("admin webhook retryAllFailed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ id: "admin-user" });
    mockGetProfileById.mockResolvedValue({ data: { role: "admin", is_developer: false } });
    mockCreateServiceClient.mockReturnValue({ from: mockFrom, rpc: mockRpc });
    mockRpc.mockResolvedValue({ error: null });
  });

  it("enqueues failed webhook logs for replay", async () => {
    mockFailedLogQuery([{ id: "wh-1" }, { id: "wh-2" }]);

    const result = await retryAllFailed();

    expect(result).toEqual({ success: true, data: { queued: 2, failed: 0 } });
    expect(mockRpc).toHaveBeenCalledTimes(2);
    expect(mockRpc).toHaveBeenNthCalledWith(1, "givebutter_queue_send", {
      target_queue: "gb_webhook_replay",
      payload: { webhook_log_id: "wh-1" },
    });
    expect(mockRpc).toHaveBeenNthCalledWith(2, "givebutter_queue_send", {
      target_queue: "gb_webhook_replay",
      payload: { webhook_log_id: "wh-2" },
    });
    expect(mockInvalidateAdminWebhooks).toHaveBeenCalledTimes(1);
  });

  it("returns queue failures without stopping the batch", async () => {
    const queueError = { message: "queue unavailable" };
    mockFailedLogQuery([{ id: "wh-1" }, { id: "wh-2" }]);
    mockRpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: queueError });

    const result = await retryAllFailed();

    expect(result).toEqual({ success: true, data: { queued: 1, failed: 1 } });
    expect(mockLogError).toHaveBeenCalledWith(queueError, {
      action: "retryAllFailed.enqueue",
      extra: { webhookLogId: "wh-2" },
    });
    expect(mockInvalidateAdminWebhooks).toHaveBeenCalledTimes(1);
  });

  it("returns fetch errors before enqueueing", async () => {
    mockFailedLogQuery(null, new Error("database unavailable"));

    const result = await retryAllFailed();

    expect(result).toEqual({ success: false, error: "Failed to fetch failed webhooks: database unavailable" });
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockInvalidateAdminWebhooks).not.toHaveBeenCalled();
  });
});
