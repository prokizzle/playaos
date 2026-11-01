// @vitest-environment node
/**
 * PLA-1185 — the retry executor's SQL against real Postgres.
 *
 * The unit test mocks the query builder, so it cannot prove the conditional claim really stops
 * two overlapping runs, that the round-robin ranking caps a camp, or that the 24-hour window,
 * attempt cap, abandoned-claim release and per-camp breaker recovery select the right rows. This
 * suite runs `processDueRetries` through `dbAdmin` against the migrated local schema. Only the
 * sender is mocked: nothing is sent.
 *
 * Rows commit, so every test creates its own camps and deletes them afterwards (email_retries
 * cascades). Runs only under `pnpm test:rls`, which sets REQUIRE_RLS_TESTS and points
 * DATABASE_URL at the local stack; a plain `pnpm test` must not write to whatever DATABASE_URL
 * happens to be set.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

const hasDb = !!process.env.DATABASE_URL;
const requireRlsTests = !!process.env.REQUIRE_RLS_TESTS;

if (requireRlsTests && !hasDb) {
  throw new Error("REQUIRE_RLS_TESTS is set but DATABASE_URL is not; a silent skip would verify nothing.");
}

const { sent, sendDelayMs } = vi.hoisted(() => ({ sent: [] as string[], sendDelayMs: { value: 10 } }));

vi.mock("./providers/resolve", () => ({
  getOrgEmailSender: async (orgId: string) => ({
    from: `Camp <hello@${orgId}.test>`,
    provider: {
      name: "test",
      sendEmail: async (params: { to: string }) => {
        await new Promise((resolve) => setTimeout(resolve, sendDelayMs.value));
        sent.push(`${orgId}|${params.to}`);
        return { id: randomUUID() };
      },
    },
  }),
}));

describe.skipIf(!hasDb || !requireRlsTests)("processDueRetries against Postgres (PLA-1185)", async () => {
  const { dbAdmin } = await import("@playa-os/db/client");
  const { circuitBreakerState, emailRetries, organizations } = await import("@playa-os/db/schema");
  const { asc, eq, inArray, like } = await import("drizzle-orm");
  const { MAX_RETRIES, RETRY_BACKOFF_MS } = await import("./retry-config");
  const { PER_ORG_BATCH_CAP, processDueRetries } = await import("./retry-executor");

  const camps: string[] = [];
  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

  async function createCamp(): Promise<string> {
    const [org] = await dbAdmin
      .insert(organizations)
      .values({ name: "PLA-1185 retry camp", slug: `pla1185-retry-${randomUUID().slice(0, 8)}` })
      .returning({ id: organizations.id });
    camps.push(org.id);
    return org.id;
  }

  async function seedRetry(orgId: string, over: Partial<typeof emailRetries.$inferInsert> = {}): Promise<string> {
    const [row] = await dbAdmin
      .insert(emailRetries)
      .values({
        orgId,
        recipientAddress: `${randomUUID().slice(0, 8)}@example.test`,
        subject: "Retry",
        html: "<p>stored</p>",
        status: "pending",
        retryCount: 0,
        nextRetryAt: minutesAgo(5),
        ...over,
      })
      .returning({ id: emailRetries.id });
    return row.id;
  }

  const rowsOf = (orgId: string) =>
    dbAdmin.select().from(emailRetries).where(eq(emailRetries.orgId, orgId)).orderBy(asc(emailRetries.createdAt));

  afterEach(async () => {
    sent.length = 0;
    sendDelayMs.value = 10;
    for (const id of camps) {
      await dbAdmin.delete(circuitBreakerState).where(like(circuitBreakerState.domain, `${id}:%`));
    }
    if (camps.length) await dbAdmin.delete(organizations).where(inArray(organizations.id, camps));
    camps.length = 0;
  });

  it("sends each due row exactly once when two runs overlap", async () => {
    const camp = await createCamp();
    for (let i = 0; i < 6; i++) await seedRetry(camp);
    sendDelayMs.value = 25;

    const [a, b] = await Promise.all([processDueRetries(), processDueRetries()]);

    expect(a.attempted + b.attempted).toBe(6);
    expect(sent).toHaveLength(6);
    expect(new Set(sent).size).toBe(6);
    expect((await rowsOf(camp)).map((r) => r.status)).toEqual(new Array(6).fill("delivered"));
  }, 15_000);

  it("interleaves camps, caps each at PER_ORG_BATCH_CAP in an all-camps run, and reports what it left", async () => {
    const big = await createCamp();
    const small = await createCamp();
    for (let i = 30; i > 0; i--) await seedRetry(big, { nextRetryAt: minutesAgo(60 + i) });
    await seedRetry(small, { nextRetryAt: minutesAgo(2) });
    await seedRetry(small, { nextRetryAt: minutesAgo(1) });
    sendDelayMs.value = 1;

    const result = await processDueRetries();

    expect(result).toEqual({ attempted: PER_ORG_BATCH_CAP + 2, moreDue: true });
    expect(sent.filter((s) => s.startsWith(small))).toHaveLength(2);
    expect(sent.filter((s) => s.startsWith(big))).toHaveLength(PER_ORG_BATCH_CAP);
    // The small camp's oldest row goes second, not after the big camp's whole backlog.
    expect(new Set(sent.slice(0, 2).map((s) => s.split("|")[0]))).toEqual(new Set([big, small]));
    expect((await rowsOf(big)).filter((r) => r.status === "pending")).toHaveLength(30 - PER_ORG_BATCH_CAP);
  }, 15_000);

  it("leaves rows older than the automatic window to the per-org path", async () => {
    const camp = await createCamp();
    const stale = await seedRetry(camp, { nextRetryAt: minutesAgo(25 * 60) });
    const fresh = await seedRetry(camp, { nextRetryAt: minutesAgo(60) });

    expect(await processDueRetries()).toEqual({ attempted: 1, moreDue: false });
    const afterGlobal = await rowsOf(camp);
    expect(afterGlobal.find((r) => r.id === fresh)?.status).toBe("delivered");
    expect(afterGlobal.find((r) => r.id === stale)?.status).toBe("pending");

    expect(await processDueRetries(camp)).toEqual({ attempted: 1, moreDue: false });
    expect((await rowsOf(camp)).find((r) => r.id === stale)?.status).toBe("delivered");
  });

  it("does not send a pending row that has used up its attempts", async () => {
    const camp = await createCamp();
    await seedRetry(camp, { retryCount: MAX_RETRIES });

    expect(await processDueRetries()).toEqual({ attempted: 0, moreDue: false });
    expect(sent).toEqual([]);
  });

  it("releases abandoned claims with the attempt counted and the normal backoff, and leaves live claims alone", async () => {
    const camp = await createCamp();
    const abandoned = await seedRetry(camp, {
      status: "in_progress",
      nextRetryAt: minutesAgo(23 * 60),
      updatedAt: minutesAgo(20),
    });
    const exhausted = await seedRetry(camp, { status: "in_progress", retryCount: 5, updatedAt: minutesAgo(20) });
    const live = await seedRetry(camp, { status: "in_progress", updatedAt: minutesAgo(1) });
    const before = Date.now();

    await processDueRetries();

    const rows = await rowsOf(camp);
    const released = rows.find((r) => r.id === abandoned);
    expect(released).toMatchObject({ status: "pending", retryCount: 1 });
    expect(released?.lastSmtpMessage).toContain("abandoned");
    // RETRY_BACKOFF_MS[1] with the same ±50% jitter as a failed send, a few seconds' slack either way.
    const delayMs = new Date(released?.nextRetryAt ?? 0).getTime() - before;
    expect(delayMs).toBeGreaterThanOrEqual(RETRY_BACKOFF_MS[1] * 0.5 - 5_000);
    expect(delayMs).toBeLessThanOrEqual(RETRY_BACKOFF_MS[1] * 1.5 + 5_000);
    expect(rows.find((r) => r.id === exhausted)).toMatchObject({ status: "dead", retryCount: 6, nextRetryAt: null });
    expect(rows.find((r) => r.id === live)).toMatchObject({ status: "in_progress", retryCount: 0 });
    // The released row backs off, so this run does not send it straight back out.
    expect(sent).toEqual([]);
  });

  it("stops starting rows at the deadline and leaves the rest pending, not claimed", async () => {
    const camp = await createCamp();
    for (let i = 0; i < 3; i++) await seedRetry(camp);
    // The deadline must land after the first row starts but before it finishes, so the
    // window has to absorb the due-rows query + claim + sender lookup. A 20 ms budget was
    // load-sensitive and flaked under the concurrent RLS suites (attempted: 0), so leave
    // ~500 ms of headroom against a send that takes ~1.5 s.
    sendDelayMs.value = 1_500;

    const result = await processDueRetries(undefined, { deadlineAt: Date.now() + 500 });

    expect(result).toEqual({ attempted: 1, moreDue: true });
    expect((await rowsOf(camp)).map((r) => r.status).sort()).toEqual(["delivered", "pending", "pending"]);
  });

  it("an open breaker for one camp defers only that camp's mail to the domain", async () => {
    const broken = await createCamp();
    const healthy = await createCamp();
    await dbAdmin.insert(circuitBreakerState).values({
      domain: `${broken}:gmail.test`,
      state: "open",
      failureCount: 5,
      lastFailureAt: new Date().toISOString(),
    });
    await seedRetry(broken, { recipientAddress: "a@gmail.test" });
    await seedRetry(healthy, { recipientAddress: "b@gmail.test" });

    expect((await processDueRetries()).attempted).toBe(1);

    expect(sent).toEqual([`${healthy}|b@gmail.test`]);
    const [deferred] = await rowsOf(broken);
    expect(deferred.status).toBe("pending");
    expect(new Date(deferred.nextRetryAt ?? 0).getTime()).toBeGreaterThan(Date.now());
    expect((await rowsOf(healthy))[0].status).toBe("delivered");
  });

  it("a per-camp run half-opens only that camp's cooled-down breakers", async () => {
    const mine = await createCamp();
    const other = await createCamp();
    const cooledDown = minutesAgo(10);
    await dbAdmin.insert(circuitBreakerState).values([
      { domain: `${mine}:cool.test`, state: "open", failureCount: 5, lastFailureAt: cooledDown },
      { domain: `${other}:cool.test`, state: "open", failureCount: 5, lastFailureAt: cooledDown },
    ]);

    await processDueRetries(mine);

    const states = await dbAdmin
      .select({ domain: circuitBreakerState.domain, state: circuitBreakerState.state })
      .from(circuitBreakerState)
      .where(inArray(circuitBreakerState.domain, [`${mine}:cool.test`, `${other}:cool.test`]));
    expect(Object.fromEntries(states.map((s) => [s.domain, s.state]))).toEqual({
      [`${mine}:cool.test`]: "half_open",
      [`${other}:cool.test`]: "open",
    });
  });
});
