import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  rows: [] as unknown[][],
  predicates: [] as unknown[],
  updates: vi.fn(),
  execute: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => {
  const tx = {
    select: () => ({
      from: () => ({
        where: (predicate: unknown) => {
          fake.predicates.push(predicate);
          const rows = fake.rows.shift() ?? [];
          return { for: async () => rows, limit: async () => rows };
        },
      }),
    }),
    update: () => ({
      set: (values: unknown) => {
        fake.updates(values);
        return {
          where: (predicate: unknown) => {
            fake.predicates.push(predicate);
            return Promise.resolve();
          },
        };
      },
    }),
    execute: fake.execute,
  };
  return { dbAdmin: { ...tx, transaction: (run: (tx: unknown) => unknown) => run(tx) } };
});
vi.mock("@playa-os/db/schema", () => ({
  profiles: { id: "profile.id", orgId: "profile.org", email: "email", status: "status" },
  webhookLogs: { id: "log.id", orgId: "log.org" },
}));
vi.mock("drizzle-orm", () => ({
  eq: (...args: unknown[]) => ({ eq: args }),
  and: (...args: unknown[]) => ({ and: args }),
  desc: vi.fn(),
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings: [...strings], values }),
}));
vi.mock("./webhook-activities", () => ({
  isReplayablePayload: (event: string) => ["transaction.succeeded", "ticket.created", "refund.created"].includes(event),
}));

import { matchFailedWebhook, presentWebhookPayload, retryWebhook } from "./webhook-admin";

const log = {
  id: "log",
  orgId: "org",
  processingStatus: "failed",
  provider: "givebutter",
  eventType: "transaction.succeeded",
  payload: {
    event: "transaction.succeeded",
    data: { id: "transaction", email: "old@example.com", custom_fields: { profileId: "foreign-profile" } },
  },
};
beforeEach(() => {
  vi.clearAllMocks();
  fake.rows.length = 0;
  fake.predicates.length = 0;
});
describe("tenant-bound webhook replay", () => {
  it("refuses a foreign log before queue writes", async () => {
    fake.rows.push([]);
    await expect(retryWebhook("org", "foreign-log", "actor")).rejects.toThrow("not found");
    expect(fake.predicates[0]).toEqual({ and: [{ eq: ["log.org", "org"] }, { eq: ["log.id", "foreign-log"] }] });
    expect(fake.execute).not.toHaveBeenCalled();
  });
  it("never retries a processed log", async () => {
    fake.rows.push([{ ...log, processingStatus: "processed" }]);
    await expect(retryWebhook("org", "log", "actor")).rejects.toThrow("Only failed");
    expect(fake.execute).not.toHaveBeenCalled();
  });
  it("keeps provider transaction identity and actor provenance in the same transaction as enqueue", async () => {
    fake.rows.push([log]);
    await retryWebhook("org", "log", "actor");
    expect(fake.updates).toHaveBeenCalledWith({
      processingStatus: "pending",
      payload: expect.objectContaining({
        data: log.payload.data,
        playaos_admin_audit: [expect.objectContaining({ actorProfileId: "actor", action: "retry" })],
      }),
    });
    expect(fake.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        values: [
          JSON.stringify({
            type: "givebutter_replay",
            orgId: "org",
            webhookLogId: "log",
            retryCount: 0,
            replayVersion: 1,
          }),
        ],
      }),
    );
  });
  it("rejects a selected profile belonging to a different org", async () => {
    fake.rows.push([log], []);
    await expect(
      matchFailedWebhook("org", "log", "actor", { kind: "candidate", profileId: "foreign-profile" }),
    ).rejects.toThrow("Profile not found");
    expect(fake.predicates[1]).toEqual({
      and: [{ eq: ["profile.org", "org"] }, { eq: ["profile.id", "foreign-profile"] }],
    });
    expect(fake.updates).not.toHaveBeenCalled();
    expect(fake.execute).not.toHaveBeenCalled();
  });
  it("replaces only the verified payer email while preserving transaction id and match provenance", async () => {
    fake.rows.push([log], [{ id: "target", email: "target@example.com", status: "active" }]);
    await matchFailedWebhook("org", "log", "actor", { kind: "candidate", profileId: "target" });
    expect(fake.updates).toHaveBeenCalledWith({
      processingStatus: "pending",
      payload: expect.objectContaining({
        data: { ...log.payload.data, email: "target@example.com" },
        playaos_admin_audit: [
          expect.objectContaining({
            actorProfileId: "actor",
            matchedToProfileId: "target",
            originalEmail: "old@example.com",
            newEmail: "target@example.com",
          }),
        ],
      }),
    });
  });
  it("rejects ambiguous email targets and refunds cannot be rematched by email", async () => {
    fake.rows.push(
      [log],
      [
        { id: "a", email: "x@example.com" },
        { id: "b", email: "x@example.com" },
      ],
    );
    await expect(matchFailedWebhook("org", "log", "actor", { kind: "email", email: "x@example.com" })).rejects.toThrow(
      "Multiple profiles",
    );
    fake.rows.push([{ ...log, eventType: "refund.created", payload: { ...log.payload, event: "refund.created" } }]);
    await expect(matchFailedWebhook("org", "log", "actor", { kind: "email", email: "x@example.com" })).rejects.toThrow(
      "Refunds match",
    );
    expect(fake.execute).not.toHaveBeenCalled();
  });
  it("does not expose secrets, foreign profile IDs or arbitrary provider fields", () => {
    expect(
      presentWebhookPayload({
        data: { email: "sam@example.com", signing_secret: "secret", custom_fields: { profileId: "foreign" } },
        secret: "secret",
      }),
    ).toEqual({ data: { email: "sam@example.com" } });
  });
});

it("rejects mismatched stored event identity before replay", async () => {
  fake.rows.push([{ ...log, payload: { ...log.payload, event: "ticket.created" } }]);
  await expect(retryWebhook("org", "log", "actor")).rejects.toThrow("Unsupported webhook");
  expect(fake.execute).not.toHaveBeenCalled();
});

it("rejects retry/rematch while the immutable queued version is still processing, even if a receiver marked it failed", async () => {
  const queued = {
    ...log,
    processingStatus: "failed",
    payload: { ...log.payload, playaos_replay_state: "queued", playaos_replay_version: 1 },
  };
  fake.rows.push([queued], [queued]);
  await expect(retryWebhook("org", "log", "actor")).rejects.toThrow("already queued");
  await expect(matchFailedWebhook("org", "log", "actor", { kind: "email", email: "new@example.com" })).rejects.toThrow(
    "already queued",
  );
  expect(fake.execute).not.toHaveBeenCalled();
  expect(fake.updates).not.toHaveBeenCalled();
});
