import { describe, expect, it, type Mock, vi } from "vitest";

import { beginGivebutterWebhookLog, getGivebutterActivityId, parseGivebutterRawPayload } from "./helpers";

interface MockChainResult {
  data: unknown;
  error: Error | null;
}

interface MockChain extends Promise<MockChainResult> {
  eq: Mock<() => MockChain>;
  insert: Mock<() => MockChain>;
  upsert: Mock<() => MockChain>;
  select: Mock<() => MockChain>;
  single: Mock<() => Promise<MockChainResult>>;
  maybeSingle: Mock<() => Promise<MockChainResult>>;
  update: Mock<() => MockChain>;
}

const makeChain = (result: MockChainResult): MockChain => {
  let chain: MockChain;
  chain = Object.assign(Promise.resolve(result), {
    eq: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    upsert: vi.fn(() => chain),
    select: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    update: vi.fn(() => chain),
  });
  return chain;
};

describe("getGivebutterActivityId", () => {
  it("extracts string ids from object payloads", () => {
    expect(getGivebutterActivityId({ id: "activity-1" })).toBe("activity-1");
  });

  it("returns null for payloads without a string id", () => {
    expect(getGivebutterActivityId({ id: 123 })).toBeNull();
    expect(getGivebutterActivityId({ type: "transaction.succeeded" })).toBeNull();
    expect(getGivebutterActivityId(null)).toBeNull();
    expect(getGivebutterActivityId(["activity-1"])).toBeNull();
  });
});

describe("parseGivebutterRawPayload", () => {
  it("parses valid JSON payloads", () => {
    expect(parseGivebutterRawPayload('{"id":"activity-1"}')).toEqual({ id: "activity-1" });
  });

  it("throws a useful error for malformed JSON", () => {
    expect(() => parseGivebutterRawPayload("{")).toThrow(/Invalid JSON payload/);
    expect(() => parseGivebutterRawPayload("")).toThrow(/Invalid JSON payload/);
  });
});

describe("beginGivebutterWebhookLog", () => {
  it("reuses an existing log row when givebutter_activity_id already exists", async () => {
    const webhookLogUpdate = vi.fn(() => makeChain({ data: null, error: null }));
    const webhookLogInsert = vi.fn(() => makeChain({ data: { id: "new-log" }, error: null }));

    const from = vi.fn((table: string) => {
      if (table !== "webhook_logs") {
        throw new Error(`Unexpected table ${table}`);
      }
      return {
        upsert: webhookLogInsert,
        insert: webhookLogInsert,
        select: vi.fn(() => makeChain({ data: { id: "existing-log" }, error: null })),
        update: webhookLogUpdate,
      };
    });

    const logId = await beginGivebutterWebhookLog({ from } as never, {
      eventType: "transaction.succeeded",
      parsedPayload: { id: "activity-1" },
      givebutterActivityId: "activity-1",
    });

    expect(logId).toBe("existing-log");
    expect(webhookLogInsert).not.toHaveBeenCalled();
    expect(webhookLogUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ processing_status: "pending", error_message: null, processed_at: null }),
    );
  });

  it("inserts a new log row when no matching activity exists", async () => {
    const webhookLogInsert = vi.fn(() => makeChain({ data: { id: "new-log" }, error: null }));

    const from = vi.fn((table: string) => {
      if (table !== "webhook_logs") {
        throw new Error(`Unexpected table ${table}`);
      }
      return {
        insert: webhookLogInsert,
        select: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const logId = await beginGivebutterWebhookLog({ from } as never, {
      eventType: "transaction.succeeded",
      parsedPayload: { id: "activity-1" },
      givebutterActivityId: "activity-1",
    });

    expect(logId).toBe("new-log");
    expect(webhookLogInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "givebutter",
        event_type: "transaction.succeeded",
        givebutter_activity_id: "activity-1",
      }),
    );
  });

  it("inserts a new log row when activity id is null", async () => {
    const webhookLogSelect = vi.fn(() => makeChain({ data: null, error: null }));
    const webhookLogInsert = vi.fn(() => makeChain({ data: { id: "new-log" }, error: null }));

    const from = vi.fn(() => ({
      insert: webhookLogInsert,
      select: webhookLogSelect,
      update: vi.fn(() => makeChain({ data: null, error: null })),
    }));

    const logId = await beginGivebutterWebhookLog({ from } as never, {
      eventType: "transaction.succeeded",
      parsedPayload: { id: "activity-1" },
      givebutterActivityId: null,
    });

    expect(logId).toBe("new-log");
    expect(webhookLogSelect).not.toHaveBeenCalled();
  });

  it("returns the existing log id when a refresh after insert lookup finds it", async () => {
    const lookupChain = makeChain({ data: null, error: null });
    const uniqueViolation = Object.assign(new Error("duplicate key value violates unique constraint"), {
      code: "23505",
    });
    const insertChain = makeChain({ data: null, error: uniqueViolation });
    const refreshChain = makeChain({ data: { id: "existing-log" }, error: null });
    const selectMock = vi.fn(() => {
      const callIndex = selectMock.mock.calls.length;
      return callIndex === 1 ? lookupChain : refreshChain;
    });

    const from = vi.fn((table: string) => {
      if (table !== "webhook_logs") {
        throw new Error(`Unexpected table ${table}`);
      }
      return {
        insert: vi.fn(() => insertChain),
        select: selectMock,
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const logId = await beginGivebutterWebhookLog({ from } as never, {
      eventType: "transaction.succeeded",
      parsedPayload: { id: "activity-1" },
      givebutterActivityId: "activity-1",
    });

    expect(logId).toBe("existing-log");
  });

  it("throws when resetting an existing log fails", async () => {
    const from = vi.fn(() => ({
      update: vi.fn(() => makeChain({ data: null, error: new Error("update failed") })),
    }));

    await expect(
      beginGivebutterWebhookLog({ from } as never, {
        existingLogId: "existing-log",
        eventType: "transaction.succeeded",
        parsedPayload: { id: "activity-1" },
        givebutterActivityId: "activity-1",
      }),
    ).rejects.toThrow("Failed to update webhook log existing-log: update failed");
  });

  it("throws when activity lookup fails", async () => {
    const from = vi.fn(() => ({
      select: vi.fn(() => makeChain({ data: null, error: new Error("lookup failed") })),
    }));

    await expect(
      beginGivebutterWebhookLog({ from } as never, {
        eventType: "transaction.succeeded",
        parsedPayload: { id: "activity-1" },
        givebutterActivityId: "activity-1",
      }),
    ).rejects.toThrow("Failed to look up webhook log for activity activity-1: lookup failed");
  });

  it("throws when insert fails", async () => {
    const from = vi.fn(() => ({
      insert: vi.fn(() => makeChain({ data: null, error: new Error("insert failed") })),
      select: vi.fn(() => makeChain({ data: null, error: null })),
    }));

    await expect(
      beginGivebutterWebhookLog({ from } as never, {
        eventType: "transaction.succeeded",
        parsedPayload: { id: "activity-1" },
        givebutterActivityId: null,
      }),
    ).rejects.toThrow("Failed to insert webhook log: insert failed");
  });

  it("suppresses unique-violation (23505) on insert and falls through to refresh lookup", async () => {
    const uniqueViolation = Object.assign(new Error("duplicate key value"), { code: "23505" });
    const insertChain = makeChain({ data: null, error: uniqueViolation });
    const refreshChain = makeChain({ data: { id: "recovered-log" }, error: null });
    const selectMock = vi.fn(() => refreshChain);

    const from = vi.fn(() => ({
      insert: vi.fn(() => insertChain),
      select: selectMock,
      update: vi.fn(() => makeChain({ data: null, error: null })),
    }));

    const logId = await beginGivebutterWebhookLog({ from } as never, {
      eventType: "transaction.succeeded",
      parsedPayload: { id: "activity-1" },
      givebutterActivityId: "activity-1",
    });

    expect(logId).toBe("recovered-log");
  });
});
