import { beforeEach, describe, expect, it, vi } from "vitest";

import { logError, logWarning } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { GivebutterClient } from "./client";
import type { GbWebhookActivity } from "./schemas";
import { syncFailedWebhookActivities } from "./sync-webhook-activities";

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(),
}));

vi.mock("./client", () => ({
  GivebutterClient: vi.fn(),
}));

type QueryResult<T> = {
  data: T;
  error: Error | null;
};

interface QueryChain<T> extends Promise<QueryResult<T>> {
  select: ReturnType<typeof vi.fn>;
  eq: ReturnType<typeof vi.fn>;
  filter: ReturnType<typeof vi.fn>;
  order: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
}

type ActivitiesResponse = Awaited<ReturnType<GivebutterClient["listWebhookActivities"]>>;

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

const makeActivity = (overrides: Partial<GbWebhookActivity> = {}): GbWebhookActivity => ({
  id: "act-1",
  webhook_id: "wh-123",
  status: "failed",
  status_description: "Failed",
  event: "transaction.succeeded",
  url: "https://example.com/api/webhooks/givebutter",
  payload: makeTransactionPayload(),
  response: { error: "Invalid payload" },
  created_at: "2026-06-03T22:00:00.000Z",
  updated_at: "2026-06-03T22:00:00.000Z",
  ...overrides,
});

const makeActivitiesResponse = (activities: GbWebhookActivity[]): ActivitiesResponse => ({
  data: activities,
  links: { first: null, last: null, prev: null, next: null },
  meta: { current_page: 1, last_page: 1, per_page: 20, total: activities.length },
});

const makeQueryChain = <T>(result: QueryResult<T>): QueryChain<T> => {
  let chain: QueryChain<T>;
  chain = Object.assign(Promise.resolve(result), {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    filter: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => Promise.resolve(result)),
  });
  return chain;
};

const setupSupabase = ({ idQueryRows = [] }: { idQueryRows?: { id: string }[][] }) => {
  const insert = vi.fn().mockResolvedValue({ error: null });
  const idResults = [...idQueryRows];
  const from = vi.fn(() => ({
    select: vi.fn((columns: string) => {
      if (columns === "id") {
        return makeQueryChain({ data: idResults.shift() ?? [], error: null });
      }

      return makeQueryChain({ data: [], error: null });
    }),
    insert,
  }));

  vi.mocked(createServiceClient).mockReturnValue({ from } as unknown as ReturnType<typeof createServiceClient>);

  return { from, insert };
};

describe("syncFailedWebhookActivities", () => {
  const listWebhookActivities = vi.fn<GivebutterClient["listWebhookActivities"]>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GIVEBUTTER_WEBHOOK_ID", "wh-123");
    vi.mocked(GivebutterClient).mockImplementation(function GivebutterClientMock() {
      return { listWebhookActivities } as unknown as GivebutterClient;
    });
    listWebhookActivities.mockResolvedValue(makeActivitiesResponse([makeActivity()]));
  });

  it("queues a new failed Givebutter activity for local processing", async () => {
    const { insert } = setupSupabase({ idQueryRows: [[], []] });

    const result = await syncFailedWebhookActivities();

    expect(listWebhookActivities).toHaveBeenCalledWith("wh-123", { status: "failed", page: 1 });
    expect(result).toEqual({ scanned: 1, inserted: 1, skipped: 0 });
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "givebutter",
        event_type: "transaction.succeeded",
        processing_status: "failed",
        processed_at: null,
        givebutter_activity_id: "act-1",
        created_at: "2026-06-03T22:00:00.000Z",
      }),
    );
  });

  it("skips activities already tracked by Givebutter activity id", async () => {
    const { insert } = setupSupabase({ idQueryRows: [[{ id: "existing-log" }]] });

    const result = await syncFailedWebhookActivities();

    expect(result).toEqual({ scanned: 1, inserted: 0, skipped: 1 });
    expect(insert).not.toHaveBeenCalled();
  });

  it("skips activities already tracked by payload data id", async () => {
    const { insert } = setupSupabase({ idQueryRows: [[], [{ id: "existing-log" }]] });

    const result = await syncFailedWebhookActivities();

    expect(result).toEqual({ scanned: 1, inserted: 0, skipped: 1 });
    expect(insert).not.toHaveBeenCalled();
  });

  it("inserts older failed activities that were never stored locally", async () => {
    const stale = makeActivity({ id: "act-stale", created_at: "2026-05-30T00:00:00.000Z" });
    const fresh = makeActivity({ id: "act-fresh", payload: makeTransactionPayload("tx-fresh") });
    listWebhookActivities.mockResolvedValue(makeActivitiesResponse([stale, fresh]));
    const { insert } = setupSupabase({ idQueryRows: [[], [], [], []] });

    const result = await syncFailedWebhookActivities();

    expect(result).toEqual({ scanned: 2, inserted: 2, skipped: 0 });
    expect(insert).toHaveBeenCalledTimes(2);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ givebutter_activity_id: "act-stale" }));
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ givebutter_activity_id: "act-fresh" }));
  });

  it("skips failed activities for event types admin replay does not support yet", async () => {
    listWebhookActivities.mockResolvedValue(
      makeActivitiesResponse([makeActivity({ event: "refund.created", payload: { data: { id: "rf-1" } } })]),
    );
    const { insert } = setupSupabase({ idQueryRows: [[]] });

    const result = await syncFailedWebhookActivities();

    expect(result).toEqual({ scanned: 1, inserted: 0, skipped: 1 });
    expect(insert).not.toHaveBeenCalled();
  });

  it("skips concurrent duplicate insert on givebutter_activity_id unique index", async () => {
    const { insert } = setupSupabase({ idQueryRows: [[], []] });
    insert.mockResolvedValue({ error: { code: "23505", message: "duplicate key value violates unique constraint" } });

    const result = await syncFailedWebhookActivities();

    expect(result).toEqual({ scanned: 1, inserted: 0, skipped: 1 });
    expect(logError).not.toHaveBeenCalled();
  });

  it("stops after the configured page cap when more failed activities remain", async () => {
    listWebhookActivities.mockImplementation(async (_webhookId, params) => {
      const page = params?.page ?? 1;
      return {
        data: [],
        links: { first: null, last: null, prev: null, next: null },
        meta: { current_page: page, last_page: 15, per_page: 20, total: 300 },
      };
    });
    setupSupabase({ idQueryRows: [] });

    const result = await syncFailedWebhookActivities();

    expect(result).toEqual({ scanned: 0, inserted: 0, skipped: 0 });
    expect(listWebhookActivities).toHaveBeenCalledTimes(10);
  });

  it("skips activities whose payload does not match admin replay schemas", async () => {
    listWebhookActivities.mockResolvedValue(makeActivitiesResponse([makeActivity({ payload: { id: "env-1" } })]));
    const { insert } = setupSupabase({ idQueryRows: [[]] });

    const result = await syncFailedWebhookActivities();

    expect(result).toEqual({ scanned: 1, inserted: 0, skipped: 1 });
    expect(logWarning).toHaveBeenCalledWith(
      "Givebutter activity payload failed replay schema validation",
      expect.objectContaining({
        extra: expect.objectContaining({ activity_id: "act-1", tag: "gb.activity.invalid_payload" }),
      }),
    );
    expect(insert).not.toHaveBeenCalled();
  });
});
