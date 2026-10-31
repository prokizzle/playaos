import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Query builders are mocked, so the drizzle operators below return plain descriptors the tests
 * can inspect. The real SQL (the claim and its mutual exclusion, round-robin ranking, the window,
 * the abandoned-claim release and its backoff) runs against Postgres in
 * retry-executor.integration.test.ts under `pnpm test:rls`.
 */
interface Cond {
  op: string;
  args: unknown[];
}

const { op, chain, claimReturning, updateSet, updateWhere, sendEmail, getOrgEmailSender, breaker, isSuppressed } =
  vi.hoisted(() => {
    const op =
      (name: string) =>
      (...args: unknown[]) => ({ op: name, args });
    const limit = vi.fn();
    const chain = {
      from: vi.fn(),
      where: vi.fn(),
      innerJoin: vi.fn(),
      orderBy: vi.fn(),
      limit,
      as: vi.fn(() => ({ id: "ranked.id", orgRank: "ranked.org_rank" })),
    };
    const claimReturning = vi.fn();
    const updateWhere = vi.fn();
    const updateSet = vi.fn();
    const sendEmail = vi.fn();
    return {
      op,
      chain,
      claimReturning,
      updateSet,
      updateWhere,
      sendEmail,
      getOrgEmailSender: vi.fn(),
      breaker: {
        isCircuitOpen: vi.fn(),
        recordSuccess: vi.fn(),
        recordFailure: vi.fn(),
        tryHalfOpen: vi.fn(),
      },
      isSuppressed: vi.fn(),
    };
  });

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => chain,
    update: () => ({ set: updateSet }),
  },
}));
vi.mock("@playa-os/db/schema", () => ({
  emailRetries: {
    id: "id",
    orgId: "org_id",
    status: "status",
    nextRetryAt: "next_retry_at",
    retryCount: "retry_count",
    updatedAt: "updated_at",
    claimToken: "claim_token",
  },
}));
vi.mock("drizzle-orm", () => ({
  and: op("and"),
  or: op("or"),
  eq: op("eq"),
  gt: op("gt"),
  lt: op("lt"),
  lte: op("lte"),
  isNull: op("isNull"),
  asc: op("asc"),
  getTableColumns: () => ({}),
  sql: Object.assign(() => ({ op: "sql", args: [], as: () => "org_rank" }), {
    raw: () => ({ op: "raw", args: [] }),
  }),
}));
vi.mock("./providers/resolve", () => ({ getOrgEmailSender }));
vi.mock("./circuit-breaker", () => breaker);
vi.mock("./suppression", () => ({ isSuppressed }));

import { PlanLimitError } from "@playa-os/db/plan-limit-error";

import { RETRY_AUTO_WINDOW_MS, RETRY_CLAIM_TIMEOUT_MS, RETRY_SEND_TIMEOUT_MS } from "./retry-config";
import { PER_ORG_BATCH_CAP, processDueRetries } from "./retry-executor";

const NOW = new Date("2026-09-14T04:00:00.000Z").getTime();

/** Every condition descriptor nested inside `cond`, depth first. */
function flatten(cond: unknown): Cond[] {
  if (!cond || typeof cond !== "object" || !("op" in cond)) return [];
  const c = cond as Cond;
  return [c, ...c.args.flatMap(flatten)];
}

const row = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  orgId: "o1",
  recipientAddress: "member@example.com",
  subject: "Reminder",
  html: "<html>Body</html>",
  retryCount: 0,
  ...over,
});

/** The values of every final (non-claim, non-release) row write, in order. */
function finalWrites(): Record<string, unknown>[] {
  return updateSet.mock.calls
    .map(([values]) => values as Record<string, unknown>)
    .filter((v) => v.status !== "in_progress" && typeof v.status === "string");
}

beforeEach(() => {
  delete process.env.PLAYAOS_DEMO_MODE;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  for (const fn of [chain.from, chain.where, chain.innerJoin, chain.orderBy]) fn.mockReturnValue(chain);
  chain.limit.mockResolvedValue([]);
  updateWhere.mockImplementation(() => Object.assign(Promise.resolve(undefined), { returning: claimReturning }));
  updateSet.mockReturnValue({ where: updateWhere });
  claimReturning.mockImplementation(async () => [{ id: "claimed" }]);
  getOrgEmailSender.mockImplementation(async (orgId: string) => ({
    provider: { name: "resend", sendEmail },
    from: `Camp ${orgId} <hello@${orgId}.camp.test>`,
  }));
  breaker.isCircuitOpen.mockResolvedValue(false);
  breaker.tryHalfOpen.mockResolvedValue(undefined);
  isSuppressed.mockResolvedValue(false);
});

it("does not claim or send queued retries in demo mode", async () => {
  process.env.PLAYAOS_DEMO_MODE = "1";
  await expect(processDueRetries()).resolves.toEqual({ attempted: 0, moreDue: false });
  delete process.env.PLAYAOS_DEMO_MODE;
  expect(chain.from).not.toHaveBeenCalled();
  expect(getOrgEmailSender).not.toHaveBeenCalled();
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  delete process.env.EMAIL_FROM;
  delete process.env.EMAIL_FROM_NAME;
});

describe("processDueRetries", () => {
  it("claims the row, re-sends the stored HTML, and marks it delivered only while it still holds the claim", async () => {
    chain.limit.mockResolvedValueOnce([row({ replyTo: "reply-123@inbound.example.com" })]);
    sendEmail.mockResolvedValueOnce({ id: "sent-1" });

    const result = await processDueRetries();

    expect(breaker.tryHalfOpen).toHaveBeenCalledWith(undefined);
    expect(result).toEqual({ attempted: 1, moreDue: false });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "member@example.com",
        subject: "Reminder",
        html: "<html>Body</html>",
        replyTo: "reply-123@inbound.example.com",
      }),
    );

    // Call 1 releases abandoned claims; call 2 is the claim; call 3 the final write.
    expect(updateSet).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ status: "in_progress", claimToken: expect.any(String) }),
    );
    const claim = flatten(updateWhere.mock.calls[1][0]);
    expect(claim).toContainEqual({ op: "eq", args: ["id", "r1"] });
    expect(claim).toContainEqual({ op: "eq", args: ["status", "pending"] });
    expect(claim).toContainEqual({ op: "eq", args: ["retry_count", 0] });
    expect(claimReturning).toHaveBeenCalledTimes(1);

    expect(updateSet).toHaveBeenNthCalledWith(3, expect.objectContaining({ status: "delivered", claimToken: null }));
    const final = flatten(updateWhere.mock.calls[2][0]);
    expect(final).toContainEqual({ op: "eq", args: ["status", "in_progress"] });
    expect(final.some((c) => c.op === "eq" && c.args[0] === "claim_token")).toBe(true);
    expect(final.some((c) => c.op === "eq" && c.args[0] === "retry_count")).toBe(false);
  });

  it("throws when the provider accepts the message but finish fails to persist, so the job ledger cannot look successful", async () => {
    chain.limit.mockResolvedValueOnce([row()]);
    sendEmail.mockResolvedValueOnce({ id: "sent-1" });
    let whereCalls = 0;
    updateWhere.mockImplementation(() => {
      whereCalls += 1;
      // (1) abandoned-claim release, (2) claim, (3) finish after send
      if (whereCalls === 3) {
        return Object.assign(Promise.reject(new Error("db write failed")), { returning: claimReturning });
      }
      return Object.assign(Promise.resolve(undefined), { returning: claimReturning });
    });

    await expect(processDueRetries()).rejects.toThrow(/claim release failed to persist/);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("skips a row whose conditional claim matches nothing, as when another run claimed it first", async () => {
    chain.limit.mockResolvedValueOnce([row()]);
    claimReturning.mockResolvedValueOnce([]);

    const result = await processDueRetries();

    expect(sendEmail).not.toHaveBeenCalled();
    expect(finalWrites()).toEqual([]);
    expect(result.attempted).toBe(0);
  });

  it("releases claims abandoned longer than the claim timeout, counting the lost attempt and backing off", async () => {
    await processDueRetries();

    expect(updateSet).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        retryCount: expect.anything(),
        status: expect.anything(),
        nextRetryAt: expect.anything(),
      }),
    );
    const release = flatten(updateWhere.mock.calls[0][0]);
    expect(release).toContainEqual({ op: "eq", args: ["status", "in_progress"] });
    expect(release).toContainEqual({
      op: "lt",
      args: ["updated_at", new Date(NOW - RETRY_CLAIM_TIMEOUT_MS).toISOString()],
    });
    expect(release.some((c) => c.op === "eq" && c.args[0] === "org_id")).toBe(false);
  });

  it("scopes the abandoned-claim release and breaker recovery to the camp on the per-org path", async () => {
    await processDueRetries("o1");

    expect(flatten(updateWhere.mock.calls[0][0])).toContainEqual({ op: "eq", args: ["org_id", "o1"] });
    expect(breaker.tryHalfOpen).toHaveBeenCalledWith("o1:");
  });

  it("stops starting rows once the deadline passes, leaves the rest pending, and reports more due", async () => {
    chain.limit.mockResolvedValueOnce([row({ id: "r1" }), row({ id: "r2" }), row({ id: "r3" })]);
    const deadlineAt = NOW + 1_000;
    // The first send takes past the deadline.
    sendEmail.mockImplementationOnce(async () => {
      vi.setSystemTime(deadlineAt);
      return { id: "sent-1" };
    });

    const result = await processDueRetries(undefined, { deadlineAt });

    expect(result).toEqual({ attempted: 1, moreDue: true });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(claimReturning).toHaveBeenCalledTimes(1);
  });

  it("starts nothing when called after its deadline", async () => {
    chain.limit.mockResolvedValueOnce([row()]);

    const result = await processDueRetries(undefined, { deadlineAt: NOW - 1 });

    expect(result).toEqual({ attempted: 0, moreDue: true });
    expect(claimReturning).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("releases the claim and stops when the deadline passes during sender lookup", async () => {
    chain.limit.mockResolvedValueOnce([row({ id: "r1" }), row({ id: "r2" })]);
    const deadlineAt = NOW + 1_000;
    getOrgEmailSender.mockImplementationOnce(async () => {
      vi.setSystemTime(deadlineAt);
      return {
        provider: { name: "resend", sendEmail },
        from: "Camp o1 <hello@o1.camp.test>",
      };
    });

    const result = await processDueRetries(undefined, { deadlineAt });

    expect(result).toEqual({ attempted: 0, moreDue: true });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(finalWrites()).toEqual([expect.objectContaining({ status: "pending" })]);
  });

  it("reports more due from a check with a fresh due condition once every selected row is done", async () => {
    chain.limit.mockResolvedValueOnce([row()]).mockResolvedValueOnce([{ id: "r9" }]);
    sendEmail.mockResolvedValueOnce({ id: "ok" });

    await expect(processDueRetries()).resolves.toEqual({ attempted: 1, moreDue: true });

    // Selection due predicate is calls[0]; moreDue rebuilds with a fresh clock (not the same object).
    expect(chain.where.mock.calls[2][0]).not.toBe(chain.where.mock.calls[0][0]);
    expect(flatten(chain.where.mock.calls[2][0])).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ op: "eq", args: ["status", "pending"] }),
        expect.objectContaining({ op: "lte" }),
        expect.objectContaining({ op: "gt" }),
      ]),
    );
    expect(chain.limit).toHaveBeenLastCalledWith(1);
  });

  it("all-camps run: only rows due within the automatic window, at most PER_ORG_BATCH_CAP per camp, round-robin", async () => {
    await processDueRetries();

    const due = flatten(chain.where.mock.calls[0][0]);
    expect(due).toContainEqual({ op: "lte", args: ["next_retry_at", new Date(NOW).toISOString()] });
    expect(due).toContainEqual({
      op: "gt",
      args: ["next_retry_at", new Date(NOW - RETRY_AUTO_WINDOW_MS).toISOString()],
    });
    expect(due.some((c) => c.op === "eq" && c.args[0] === "org_id")).toBe(false);

    expect(chain.where.mock.calls[1][0]).toEqual({ op: "lte", args: ["ranked.org_rank", PER_ORG_BATCH_CAP] });
    expect(chain.orderBy).toHaveBeenCalledWith(
      { op: "asc", args: ["ranked.org_rank"] },
      { op: "asc", args: ["next_retry_at"] },
    );
    expect(chain.limit).toHaveBeenCalledWith(50);
  });

  it("per-org path is unchanged: no automatic window, undated rows included, the whole batch for that camp", async () => {
    await processDueRetries("o1");

    const due = flatten(chain.where.mock.calls[0][0]);
    expect(due).toContainEqual({ op: "eq", args: ["org_id", "o1"] });
    expect(due).toContainEqual({ op: "isNull", args: ["next_retry_at"] });
    expect(due.some((c) => c.op === "gt")).toBe(false);
    expect(chain.where.mock.calls[1][0]).toEqual({ op: "lte", args: ["ranked.org_rank", 50] });
  });

  it("sends each camp's mail as that camp's sender, never the env or PlayaOS default", async () => {
    process.env.EMAIL_FROM = "env@wrong.example";
    process.env.EMAIL_FROM_NAME = "Env Name";
    chain.limit.mockResolvedValueOnce([
      row({ id: "a1", orgId: "camp-a", recipientAddress: "one@example.com" }),
      row({ id: "b1", orgId: "camp-b", recipientAddress: "two@example.com" }),
      row({ id: "a2", orgId: "camp-a", recipientAddress: "three@example.com" }),
    ]);
    sendEmail.mockResolvedValue({ id: "ok" });

    await processDueRetries();

    expect(sendEmail.mock.calls.map(([p]) => [p.to, p.from])).toEqual([
      ["one@example.com", "Camp camp-a <hello@camp-a.camp.test>"],
      ["two@example.com", "Camp camp-b <hello@camp-b.camp.test>"],
      ["three@example.com", "Camp camp-a <hello@camp-a.camp.test>"],
    ]);
    // One sender lookup per camp per run.
    expect(getOrgEmailSender.mock.calls).toEqual([["camp-a"], ["camp-b"]]);
  });

  it("isolates camps on the circuit breaker: one camp's open circuit defers only that camp's row", async () => {
    chain.limit.mockResolvedValueOnce([
      row({ id: "a1", orgId: "camp-a", recipientAddress: "x@gmail.com" }),
      row({ id: "b1", orgId: "camp-b", recipientAddress: "y@gmail.com" }),
    ]);
    breaker.isCircuitOpen.mockImplementation(async (key: string) => key === "camp-a:gmail.com");
    sendEmail.mockResolvedValue({ id: "ok" });

    const result = await processDueRetries();

    expect(breaker.isCircuitOpen.mock.calls).toEqual([["camp-a:gmail.com"], ["camp-b:gmail.com"]]);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "y@gmail.com" }));
    expect(breaker.recordSuccess).toHaveBeenCalledWith("camp-b:gmail.com");
    expect(result.attempted).toBe(1);
    // camp-a's row goes back to pending, pushed past the cooldown, not counted as an attempt.
    expect(finalWrites()).toEqual([
      expect.objectContaining({ status: "pending", nextRetryAt: expect.any(String) }),
      expect.objectContaining({ status: "delivered" }),
    ]);
  });

  it("records a failure against that camp's breaker key when the re-send fails, and advances the backoff", async () => {
    chain.limit.mockResolvedValueOnce([row({ orgId: "camp-a", retryCount: 0 })]);
    sendEmail.mockRejectedValueOnce(new Error("smtp 421"));

    await processDueRetries();

    expect(breaker.recordFailure).toHaveBeenCalledWith("camp-a:example.com");
    expect(breaker.recordSuccess).not.toHaveBeenCalled();
    expect(finalWrites()).toEqual([expect.objectContaining({ status: "pending", retryCount: 1 })]);
  });

  it("gives up on a send after RETRY_SEND_TIMEOUT_MS and counts it as a failed attempt", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(NOW);
    chain.limit.mockResolvedValueOnce([
      row({ id: "r1", orgId: "camp-a" }),
      row({ id: "r2", orgId: "camp-a", recipientAddress: "two@example.com" }),
    ]);
    // A provider call that never settles.
    sendEmail.mockReturnValueOnce(new Promise<never>(() => undefined));

    const run = processDueRetries();
    await vi.waitFor(() => expect(sendEmail).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(RETRY_SEND_TIMEOUT_MS);
    const result = await run;

    expect(result).toEqual({ attempted: 1, moreDue: true });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(breaker.recordFailure).toHaveBeenCalledWith("camp-a:example.com");
    expect(finalWrites()).toEqual([
      expect.objectContaining({
        status: "pending",
        retryCount: 1,
        lastSmtpMessage: `send timed out after ${RETRY_SEND_TIMEOUT_MS} ms`,
      }),
    ]);
  });

  it("stops the batch after a send timeout even when recording the failure throws", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(NOW);
    chain.limit.mockResolvedValueOnce([
      row({ id: "r1", orgId: "camp-a" }),
      row({ id: "r2", orgId: "camp-a", recipientAddress: "two@example.com" }),
    ]);
    sendEmail.mockReturnValueOnce(new Promise<never>(() => undefined));
    // update order: (1) abandoned-claim release, (2) claim + returning, (3+) finish.
    let updates = 0;
    updateWhere.mockImplementation(() => {
      updates += 1;
      if (updates === 1) return Promise.resolve(undefined);
      if (updates === 2) {
        return Object.assign(Promise.resolve(undefined), { returning: claimReturning });
      }
      return Promise.reject(new Error("db write failed"));
    });

    const run = processDueRetries();
    await vi.waitFor(() => expect(sendEmail).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(RETRY_SEND_TIMEOUT_MS);
    const result = await run;

    expect(result).toEqual({ attempted: 0, moreDue: true });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("puts a row back unchanged when the sender lookup fails, and looks again for the camp's next row", async () => {
    chain.limit.mockResolvedValueOnce([
      row({ id: "a1", orgId: "camp-a", recipientAddress: "one@example.com" }),
      row({ id: "a2", orgId: "camp-a", recipientAddress: "two@example.com" }),
    ]);
    getOrgEmailSender.mockRejectedValueOnce(new Error("vault unavailable"));
    sendEmail.mockResolvedValue({ id: "ok" });

    const result = await processDueRetries();

    expect(getOrgEmailSender.mock.calls).toEqual([["camp-a"], ["camp-a"]]);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "two@example.com" }));
    // No retryCount in the write: the attempt is not spent.
    expect(finalWrites()).toEqual([
      {
        status: "pending",
        claimToken: null,
        lastSmtpMessage: "sender lookup failed: vault unavailable",
        updatedAt: expect.any(String),
      },
      expect.objectContaining({ status: "delivered" }),
    ]);
    expect(breaker.recordFailure).not.toHaveBeenCalled();
    expect(result.attempted).toBe(1);
  });

  it("retires a legacy row with no stored content to dead without sending", async () => {
    chain.limit.mockResolvedValueOnce([row({ html: null })]);

    await processDueRetries();

    expect(sendEmail).not.toHaveBeenCalled();
    expect(finalWrites()).toEqual([expect.objectContaining({ status: "dead" })]);
  });

  it("marks a retry suppressed without re-sending when the recipient is suppressed", async () => {
    chain.limit.mockResolvedValueOnce([row()]);
    isSuppressed.mockResolvedValueOnce(true);

    const result = await processDueRetries();

    expect(isSuppressed).toHaveBeenCalledWith("member@example.com", "o1");
    expect(sendEmail).not.toHaveBeenCalled();
    expect(finalWrites()).toEqual([expect.objectContaining({ status: "suppressed" })]);
    expect(result.attempted).toBe(0);
  });

  it("marks a row dead without tripping the breaker when the provider reports a plan limit", async () => {
    chain.limit.mockResolvedValueOnce([row()]);
    sendEmail.mockRejectedValueOnce(
      new PlanLimitError({ limitName: "email", currentCount: 0, maxAllowed: 0, planName: "free" }),
    );

    await processDueRetries();

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(finalWrites()).toEqual([expect.objectContaining({ status: "dead" })]);
    expect(breaker.recordFailure).not.toHaveBeenCalled();
    expect(breaker.recordSuccess).not.toHaveBeenCalled();
  });
});
