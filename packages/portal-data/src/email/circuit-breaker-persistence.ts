import { dbAdmin } from "@playa-os/db/client";
import { circuitBreakerState } from "@playa-os/db/schema";
import { eq, sql } from "drizzle-orm";

import { pushNoop } from "../notifications/push";

export function persistCircuitSuccess(domain: string, state: string): void {
  dbAdmin
    .update(circuitBreakerState)
    .set({
      state,
      successCount: sql`${circuitBreakerState.successCount} + 1`,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(circuitBreakerState.domain, domain))
    .catch(pushNoop);
}

export function persistCircuitFailure(domain: string, state: string): void {
  dbAdmin
    .insert(circuitBreakerState)
    .values({ domain, state, failureCount: 1, lastFailureAt: new Date().toISOString() })
    .onConflictDoUpdate({
      target: circuitBreakerState.domain,
      set: {
        state,
        failureCount: sql`${circuitBreakerState.failureCount} + 1`,
        lastFailureAt: new Date().toISOString(),
        openedAt: state === "open" ? sql`NOW()` : undefined,
      },
    })
    .catch(pushNoop);
}

export async function markCircuitHalfOpen(domain: string): Promise<void> {
  await dbAdmin
    .update(circuitBreakerState)
    .set({ state: "half_open", halfOpenAt: new Date().toISOString() })
    .where(eq(circuitBreakerState.domain, domain))
    .catch(() => {
      /* fire-and-forget: circuit breaker DB write is best-effort */
    });
}
