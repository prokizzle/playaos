import { db } from "@playa-os/db/client";
import { circuitBreakerState } from "@playa-os/db/schema";
import { eq, sql } from "drizzle-orm";

import { pushNoop } from "../notifications/push";

const FAILURE_THRESHOLD = 0.5;
const MIN_ATTEMPTS = 5;
const COOLDOWN_MS = 5 * 60 * 1000;

const cache = new Map<string, { state: string; failures: number; successes: number; lastFailure: number }>();

export function getDomain(address: string): string {
  return address.split("@")[1]?.toLowerCase() ?? "unknown";
}

/** Check whether retries to this domain should be skipped. */
export async function isCircuitOpen(domain: string): Promise<boolean> {
  const cached = cache.get(domain);
  if (cached?.state === "open") return true;
  if (cached?.state === "half_open") return false;

  // Check DB for cross-instance visibility
  const row = await db.query.circuitBreakerState.findFirst({
    where: eq(circuitBreakerState.domain, domain),
    columns: { state: true },
  });
  if (row?.state === "open") {
    cache.set(domain, { state: "open", failures: 0, successes: 0, lastFailure: Date.now() });
    return true;
  }
  return false;
}

export function recordSuccess(domain: string): void {
  const c = cache.get(domain);
  if (!c) return;

  c.successes++;
  const total = c.failures + c.successes;

  // Auto-close: failure rate drops below threshold
  if (c.state !== "closed" && total >= MIN_ATTEMPTS && c.failures / total <= FAILURE_THRESHOLD) {
    c.state = "closed";
    c.failures = 0;
    c.successes = 0;
  }
  cache.set(domain, c);

  // Fire-and-forget DB persistence
  db.update(circuitBreakerState)
    .set({
      state: c.state,
      successCount: sql`${circuitBreakerState.successCount} + 1`,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(circuitBreakerState.domain, domain))
    .catch(pushNoop);
}

export function recordFailure(domain: string): void {
  const c = cache.get(domain) ?? { state: "closed" as const, failures: 0, successes: 0, lastFailure: 0 };

  c.failures++;
  c.lastFailure = Date.now();
  const total = c.failures + c.successes;

  if (total >= MIN_ATTEMPTS && c.failures / total > FAILURE_THRESHOLD) {
    c.state = "open";
  }
  cache.set(domain, c);

  db.insert(circuitBreakerState)
    .values({ domain, state: c.state, failureCount: 1, lastFailureAt: new Date().toISOString() })
    .onConflictDoUpdate({
      target: circuitBreakerState.domain,
      set: {
        state: c.state,
        failureCount: sql`${circuitBreakerState.failureCount} + 1`,
        lastFailureAt: new Date().toISOString(),
        openedAt: c.state === "open" ? sql`NOW()` : undefined,
      },
    })
    .catch(pushNoop);
}

export async function tryHalfOpen(): Promise<void> {
  const openDomains = await db
    .select({ domain: circuitBreakerState.domain, lastFailureAt: circuitBreakerState.lastFailureAt })
    .from(circuitBreakerState)
    .where(eq(circuitBreakerState.state, "open"));

  for (const { domain, lastFailureAt } of openDomains) {
    const cached = cache.get(domain);
    const lastFailure = cached?.lastFailure ?? (lastFailureAt ? new Date(lastFailureAt).getTime() : 0);
    if (Date.now() - lastFailure < COOLDOWN_MS) continue;

    const probe = { state: "half_open" as const, failures: 0, successes: 0, lastFailure: 0 };
    cache.set(domain, probe);

    await db
      .update(circuitBreakerState)
      .set({ state: "half_open", halfOpenAt: new Date().toISOString() })
      .where(eq(circuitBreakerState.domain, domain))
      .catch(() => {
        /* fire-and-forget: circuit breaker DB write is best-effort */
      });
  }
}
