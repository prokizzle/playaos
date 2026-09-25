import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => {
  const insertReturning = vi.fn();

  // Simulate givebutter_webhook_activities' UNIQUE (org_id, activity_id):
  // `${orgId}::${activityId}` -> current status. A bare awaited insert for an
  // already-claimed activity rejects with 23505 exactly like Postgres; the
  // onConflictDoUpdate arm reclaims only rows still matching setWhere
  // (status = 'pending') and otherwise returns an empty row set.
  const activityClaims = new Map<string, string>();

  const claimRows = (
    values: Record<string, unknown>,
    cfg?: { set?: { status?: unknown }; setWhere?: unknown },
  ): { id: string }[] | null => {
    if (values.activityId === undefined) return null; // cursor / webhook_logs insert
    const key = `${values.orgId}::${values.activityId}`;
    const existing = activityClaims.get(key);
    if (existing === undefined) {
      activityClaims.set(key, String(values.status ?? "pending"));
      return [{ id: `claim-${activityClaims.size}` }];
    }
    const required =
      typeof cfg?.setWhere === "object" && cfg.setWhere !== null
        ? String((cfg.setWhere as { right?: unknown }).right)
        : undefined;
    if (required !== undefined && existing !== required) return [];
    activityClaims.set(key, String(cfg?.set?.status ?? values.status ?? existing));
    return [{ id: `claim-${activityClaims.size}` }];
  };

  const makeValuesResult = (values: Record<string, unknown>) => {
    const onConflictDoUpdate = vi.fn((cfg?: { set?: { status?: unknown }; setWhere?: unknown }) => {
      const rows = claimRows(values, cfg);
      return Object.assign(Promise.resolve(rows), { returning: () => Promise.resolve(rows) });
    });
    // values() must be awaitable (activity claim / cursor) and expose returning/onConflictDoUpdate.
    const promise = Promise.resolve(undefined).then(() => {
      if (values.activityId !== undefined && onConflictDoUpdate.mock.calls.length === 0) {
        const key = `${values.orgId}::${values.activityId}`;
        if (activityClaims.has(key)) {
          throw Object.assign(
            new Error(
              'duplicate key value violates unique constraint "givebutter_webhook_activities_org_id_activity_id_key"',
            ),
            { code: "23505" },
          );
        }
        activityClaims.set(key, String(values.status ?? "pending"));
      }
      return undefined;
    });
    return Object.assign(promise, {
      onConflictDoUpdate,
      returning: (...args: unknown[]) => insertReturning(...args),
    });
  };

  const insertChain = {
    values: vi.fn((v: Record<string, unknown> = {}) => makeValuesResult(v)),
  };

  const updateChain = {
    set: vi.fn(),
    where: vi.fn().mockResolvedValue(undefined),
  };
  updateChain.set.mockReturnValue(updateChain);

  const selectLimit = vi.fn().mockResolvedValue([]);
  const selectWhere = vi.fn(() => ({ limit: selectLimit }));
  const selectFrom = vi.fn(() => ({ where: selectWhere }));
  const select = vi.fn(() => ({ from: selectFrom }));

  return {
    query: {
      givebutterIntegrations: { findMany: vi.fn() },
      givebutterWebhookActivityCursors: { findFirst: vi.fn() },
      givebutterWebhookActivities: { findFirst: vi.fn() },
    },
    insert: vi.fn(() => insertChain),
    update: vi.fn(() => updateChain),
    select,
    insertReturning,
    insertChain,
    updateChain,
    selectLimit,
    seedActivityClaim: (orgId: string, activityId: string, status: string) =>
      activityClaims.set(`${orgId}::${activityId}`, status),
    resetActivityClaims: () => activityClaims.clear(),
  };
});

const listWebhookActivities = vi.hoisted(() => vi.fn());
const constructedApiKeys = vi.hoisted((): string[] => []);
const enqueueMock = vi.hoisted(() => vi.fn());
const resolveSecretsMock = vi.hoisted(() => vi.fn());
const logWarningMock = vi.hoisted(() => vi.fn());
const logErrorMock = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema", () => ({
  givebutterIntegrations: { orgId: "gi.orgId", isActive: "gi.isActive" },
  givebutterWebhookActivities: {
    id: "gwa.id",
    orgId: "gwa.orgId",
    activityId: "gwa.activityId",
    status: "gwa.status",
  },
  givebutterWebhookActivityCursors: { orgId: "gwac.orgId", nextPage: "gwac.nextPage" },
  webhookLogs: {
    id: "wl.id",
    orgId: "wl.orgId",
    provider: "wl.provider",
    eventType: "wl.eventType",
    payload: "wl.payload",
    processingStatus: "wl.processingStatus",
  },
}));
vi.mock("drizzle-orm", () => ({
  and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
  eq: vi.fn((left: unknown, right: unknown) => ({ type: "eq", left, right })),
  sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({ type: "sql", strings, values })),
}));
vi.mock("@playa-os/portal-data/givebutter/client", () => ({
  GivebutterClient: vi.fn(function GivebutterClient(apiKey: string) {
    constructedApiKeys.push(apiKey);
    return { listWebhookActivities };
  }),
}));
vi.mock("@playa-os/portal-data/givebutter/credentials", () => ({
  resolveGivebutterSecrets: (...args: unknown[]) => resolveSecretsMock(...args),
}));
vi.mock("@playa-os/queue", () => ({
  enqueue: (...args: unknown[]) => enqueueMock(...args),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logWarning: (...args: unknown[]) => logWarningMock(...args),
  logError: (...args: unknown[]) => logErrorMock(...args),
}));

import {
  getPayloadDataId,
  isReplayablePayload,
  normalizeReplayableActivityPayload,
  runGivebutterWebhookActivities,
  syncOrgFailedWebhookActivities,
} from "./webhook-activities";

const ORG = "11111111-1111-4111-8111-111111111111";
const LOG = "22222222-2222-4222-8222-222222222222";

const makeTransactionPayload = (dataId = "tx-1") => ({
  event: "transaction.succeeded" as const,
  data: {
    id: dataId,
    amount: 200,
    email: "alice@example.com",
    first_name: "Alice",
    last_name: "Payer",
    payment_method: "card",
    status: "succeeded",
    created_at: "2026-01-15 00:00:00",
    transactions: [
      {
        id: dataId,
        amount: 200,
        line_items: [
          { type: "ticket", description: "Base Dues 2026", price: 100, discount: 0, total: 100, quantity: 2 },
        ],
      },
    ],
  },
});

const makeActivity = (overrides: Record<string, unknown> = {}) => ({
  id: "act-1",
  webhook_id: "wh-123",
  status: "failed",
  status_description: "Failed",
  event: "transaction.succeeded",
  url: "https://demo.playaos.app/api/webhooks/givebutter",
  payload: makeTransactionPayload(),
  response: { error: "Invalid payload" },
  created_at: "2026-06-03T22:00:00.000Z",
  updated_at: "2026-06-03T22:00:00.000Z",
  ...overrides,
});

describe("normalizeReplayableActivityPayload", () => {
  it("converts space-separated timestamps to ISO UTC", () => {
    const normalized = normalizeReplayableActivityPayload(makeTransactionPayload()) as {
      data: { created_at: string };
    };
    expect(normalized.data.created_at).toBe("2026-01-15T00:00:00.000Z");
  });

  it("leaves an already-ISO timestamp unchanged", () => {
    const payload = makeTransactionPayload();
    payload.data.created_at = "2026-01-15T00:00:00.000Z";
    const normalized = normalizeReplayableActivityPayload(payload) as { data: { created_at: string } };
    expect(normalized.data.created_at).toBe("2026-01-15T00:00:00.000Z");
  });

  it("returns non-record payloads unchanged", () => {
    expect(normalizeReplayableActivityPayload(null)).toBe(null);
    expect(normalizeReplayableActivityPayload("raw")).toBe("raw");
  });

  it("returns the original payload when created_at is not parseable", () => {
    const payload = makeTransactionPayload();
    payload.data.created_at = "not-a-date";
    expect(normalizeReplayableActivityPayload(payload)).toBe(payload);
  });
});

describe("isReplayablePayload / getPayloadDataId", () => {
  it("accepts a normalized transaction payload", () => {
    const payload = normalizeReplayableActivityPayload(makeTransactionPayload());
    expect(isReplayablePayload("transaction.succeeded", payload)).toBe(true);
    expect(getPayloadDataId(payload)).toBe("tx-1");
  });

  it("rejects a malformed transaction payload", () => {
    expect(isReplayablePayload("transaction.succeeded", { event: "transaction.succeeded", data: { id: "x" } })).toBe(
      false,
    );
  });

  it("accepts a ticket.created payload with required fields", () => {
    const payload = {
      data: {
        id: "ticket-1",
        email: "attendee@example.com",
        title: "Base Dues",
        created_at: "2026-08-29T12:00:00.000Z",
        transaction_id: "txn-1",
        price: 250,
      },
    };
    expect(isReplayablePayload("ticket.created", payload)).toBe(true);
    expect(getPayloadDataId(payload)).toBe("ticket-1");
  });

  it("rejects ticket.created when required fields are missing", () => {
    expect(
      isReplayablePayload("ticket.created", {
        data: { id: "ticket-1", email: "a@example.com", title: "Dues", created_at: "2026-01-01T00:00:00.000Z" },
      }),
    ).toBe(false);
  });

  it("accepts refund.created when transaction_id is a string or number", () => {
    expect(isReplayablePayload("refund.created", { data: { transaction_id: "txn-99" } })).toBe(true);
    expect(isReplayablePayload("refund.created", { data: { transaction_id: 42 } })).toBe(true);
  });

  it("rejects refund.created without transaction_id", () => {
    expect(isReplayablePayload("refund.created", { data: { id: "ref-1" } })).toBe(false);
  });

  it("returns null for payloads without data.id", () => {
    expect(getPayloadDataId({ data: { email: "a@example.com" } })).toBe(null);
  });
});

describe("syncOrgFailedWebhookActivities", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    constructedApiKeys.length = 0;
    dbMock.resetActivityClaims();
    dbMock.query.givebutterWebhookActivityCursors.findFirst.mockResolvedValue(null);
    dbMock.query.givebutterWebhookActivities.findFirst.mockResolvedValue(null);
    dbMock.selectLimit.mockResolvedValue([]);
    dbMock.insertReturning.mockResolvedValue([{ id: LOG }]);
    enqueueMock.mockResolvedValue({ msgId: 1 });
    listWebhookActivities.mockResolvedValue({
      data: [makeActivity()],
      meta: { current_page: 1, last_page: 1 },
    });
  });

  it("imports a failed activity into webhook_logs and enqueues givebutter_replay", async () => {
    const stats = await syncOrgFailedWebhookActivities(ORG, "gb-key", "wh-123");

    expect(constructedApiKeys).toEqual(["gb-key"]);
    expect(listWebhookActivities).toHaveBeenCalledWith("wh-123", { status: "failed", page: 1 });
    expect(stats).toMatchObject({ scanned: 1, inserted: 1, enqueued: 1, skipped: 0 });
    expect(enqueueMock).toHaveBeenCalledWith(
      "givebutter_replay",
      expect.objectContaining({ type: "givebutter_replay", webhookLogId: LOG, orgId: ORG }),
    );
  });

  it("skips activities already claimed in givebutter_webhook_activities", async () => {
    dbMock.query.givebutterWebhookActivities.findFirst.mockResolvedValueOnce({ id: "seen" });

    const stats = await syncOrgFailedWebhookActivities(ORG, "gb-key", "wh-123");

    expect(stats).toMatchObject({ scanned: 1, inserted: 0, skipped: 1 });
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it("resumes from the stored page cursor instead of restarting at page 1", async () => {
    dbMock.query.givebutterWebhookActivityCursors.findFirst.mockResolvedValue({ nextPage: 4, webhookId: "wh-123" });
    listWebhookActivities.mockResolvedValue({
      data: [],
      meta: { current_page: 4, last_page: 4 },
    });

    await syncOrgFailedWebhookActivities(ORG, "gb-key", "wh-123");

    expect(listWebhookActivities).toHaveBeenCalledWith("wh-123", { status: "failed", page: 4 });
  });

  it("resets the cursor when the stored webhook_id no longer matches", async () => {
    dbMock.query.givebutterWebhookActivityCursors.findFirst.mockResolvedValue({ nextPage: 7, webhookId: "wh-old" });
    listWebhookActivities.mockResolvedValue({
      data: [],
      meta: { current_page: 1, last_page: 1 },
    });

    await syncOrgFailedWebhookActivities(ORG, "gb-key", "wh-123");

    expect(listWebhookActivities).toHaveBeenCalledWith("wh-123", { status: "failed", page: 1 });
  });

  it("advances the cursor and stops after the page cap when more pages remain", async () => {
    dbMock.query.givebutterWebhookActivityCursors.findFirst.mockResolvedValue({ nextPage: 1, webhookId: "wh-123" });
    listWebhookActivities.mockImplementation(async (_id: string, opts: { page?: number }) => {
      const page = opts?.page ?? 1;
      return { data: [], meta: { current_page: page, last_page: 20 } };
    });

    const stats = await syncOrgFailedWebhookActivities(ORG, "gb-key", "wh-123");

    expect(stats.pages).toBe(10);
    expect(stats.truncated).toBe(true);
    expect(listWebhookActivities).toHaveBeenCalledTimes(10);
    expect(dbMock.insert).toHaveBeenCalled();
  });

  it("skips non-replayable event types", async () => {
    listWebhookActivities.mockResolvedValue({
      data: [makeActivity({ event: "campaign.updated", payload: { data: { id: "c-1" } } })],
      meta: { current_page: 1, last_page: 1 },
    });

    const stats = await syncOrgFailedWebhookActivities(ORG, "gb-key", "wh-123");

    expect(stats).toMatchObject({ scanned: 1, inserted: 0, skipped: 1 });
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it("logs per-activity application errors without aborting the page", async () => {
    listWebhookActivities.mockResolvedValue({
      data: [makeActivity({ id: "act-a" }), makeActivity({ id: "act-b", payload: makeTransactionPayload("tx-2") })],
      meta: { current_page: 1, last_page: 1 },
    });
    dbMock.query.givebutterWebhookActivities.findFirst
      .mockRejectedValueOnce(Object.assign(new Error("permission denied"), { code: "42501" }))
      .mockResolvedValue(null);

    const stats = await syncOrgFailedWebhookActivities(ORG, "gb-key", "wh-123");

    expect(logErrorMock).toHaveBeenCalledTimes(1);
    expect(stats).toMatchObject({ scanned: 2, inserted: 1, skipped: 1 });
  });

  it("rethrows transient database outages so the cron emits one Sentry event", async () => {
    listWebhookActivities.mockResolvedValue({
      data: [makeActivity({ id: "act-a" }), makeActivity({ id: "act-b", payload: makeTransactionPayload("tx-2") })],
      meta: { current_page: 1, last_page: 1 },
    });
    const outage = Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" });
    dbMock.query.givebutterWebhookActivities.findFirst.mockRejectedValue(outage);

    await expect(syncOrgFailedWebhookActivities(ORG, "gb-key", "wh-123")).rejects.toBe(outage);
    expect(logErrorMock).not.toHaveBeenCalled();
  });

  it("retries activities left in pending status from a prior failed run", async () => {
    dbMock.query.givebutterWebhookActivities.findFirst.mockResolvedValueOnce({ id: "claim-1", status: "pending" });
    // Prior run claimed the activity then died before enqueueing — the row
    // already exists, so a bare insert violates UNIQUE (org_id, activity_id).
    dbMock.seedActivityClaim(ORG, "act-1", "pending");

    const stats = await syncOrgFailedWebhookActivities(ORG, "gb-key", "wh-123");

    expect(stats).toMatchObject({ scanned: 1, inserted: 1, enqueued: 1, skipped: 0 });
    expect(enqueueMock).toHaveBeenCalled();
  });

  it("skips activities already claimed in a terminal status when the pre-read races a concurrent claim", async () => {
    dbMock.query.givebutterWebhookActivities.findFirst.mockResolvedValueOnce(null);
    // The pre-read saw no row; another worker enqueued + finished the activity
    // between the read and the insert. The unique index still holds.
    dbMock.seedActivityClaim(ORG, "act-1", "enqueued");

    const stats = await syncOrgFailedWebhookActivities(ORG, "gb-key", "wh-123");

    expect(stats).toMatchObject({ scanned: 1, inserted: 0, enqueued: 0, skipped: 1 });
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it("requeues replay against an existing failed webhook_log instead of inserting a duplicate row", async () => {
    dbMock.selectLimit.mockResolvedValue([{ id: LOG, processingStatus: "failed" }]);

    const stats = await syncOrgFailedWebhookActivities(ORG, "gb-key", "wh-123");

    expect(stats).toMatchObject({ scanned: 1, inserted: 0, enqueued: 1, skipped: 0 });
    expect(dbMock.insertReturning).not.toHaveBeenCalled();
    expect(enqueueMock).toHaveBeenCalledWith(
      "givebutter_replay",
      expect.objectContaining({ type: "givebutter_replay", webhookLogId: LOG, orgId: ORG }),
    );
  });

  it("skips when the live webhook_log is already processed", async () => {
    dbMock.selectLimit.mockResolvedValue([{ id: LOG, processingStatus: "processed" }]);

    const stats = await syncOrgFailedWebhookActivities(ORG, "gb-key", "wh-123");

    expect(stats).toMatchObject({ scanned: 1, inserted: 0, enqueued: 0, skipped: 1 });
    expect(enqueueMock).not.toHaveBeenCalled();
  });
});

describe("runGivebutterWebhookActivities", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    constructedApiKeys.length = 0;
    dbMock.resetActivityClaims();
    resolveSecretsMock.mockResolvedValue({ apiKey: "gb-key", webhookSecret: "whsec" });
    dbMock.query.givebutterIntegrations.findMany.mockResolvedValue([
      {
        orgId: ORG,
        apiKey: "legacy",
        webhookSecret: "legacy",
        webhookId: "wh-123",
        credentialsVaultId: null,
      },
    ]);
    dbMock.query.givebutterWebhookActivityCursors.findFirst.mockResolvedValue(null);
    dbMock.query.givebutterWebhookActivities.findFirst.mockResolvedValue(null);
    dbMock.selectLimit.mockResolvedValue([]);
    dbMock.insertReturning.mockResolvedValue([{ id: LOG }]);
    enqueueMock.mockResolvedValue({ msgId: 1 });
    listWebhookActivities.mockResolvedValue({
      data: [makeActivity()],
      meta: { current_page: 1, last_page: 1 },
    });
  });

  it("runs each active integration with a webhook_id", async () => {
    const stats = await runGivebutterWebhookActivities();

    expect(stats.orgs).toBe(1);
    expect(stats.enqueued).toBe(1);
    expect(resolveSecretsMock).toHaveBeenCalled();
  });

  it("skips integrations without a webhook_id", async () => {
    dbMock.query.givebutterIntegrations.findMany.mockResolvedValue([
      { orgId: ORG, apiKey: "x", webhookSecret: "y", webhookId: null, credentialsVaultId: null },
    ]);

    const stats = await runGivebutterWebhookActivities();

    expect(stats.orgs).toBe(0);
    expect(listWebhookActivities).not.toHaveBeenCalled();
    expect(logWarningMock).toHaveBeenCalledWith(expect.stringContaining("no webhook_id"), expect.anything());
  });

  it("rethrows a transient DB outage instead of logging once per org", async () => {
    const orgB = "33333333-3333-4333-8333-333333333333";
    dbMock.query.givebutterIntegrations.findMany.mockResolvedValue([
      { orgId: ORG, apiKey: "legacy", webhookSecret: "legacy", webhookId: "wh-123", credentialsVaultId: null },
      { orgId: orgB, apiKey: "legacy", webhookSecret: "legacy", webhookId: "wh-456", credentialsVaultId: null },
    ]);
    const outage = Object.assign(new Error("schema cache"), { code: "PGRST002" });
    dbMock.query.givebutterWebhookActivities.findFirst.mockRejectedValue(outage);

    await expect(runGivebutterWebhookActivities()).rejects.toBe(outage);
    expect(logErrorMock).not.toHaveBeenCalled();
    // Second org never started — aborted after the first org's outage.
    expect(listWebhookActivities).toHaveBeenCalledTimes(1);
  });
});
