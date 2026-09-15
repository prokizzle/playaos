import { dbAdmin } from "@playa-os/db/client";
import { circuitBreakerState } from "@playa-os/db/schema";
import { and, eq, like } from "drizzle-orm";

import { markCircuitHalfOpen, persistCircuitFailure, persistCircuitSuccess } from "./circuit-breaker-persistence";
import {
  CIRCUIT_BREAKER_COOLDOWN_MS,
  type CircuitBreakerCacheEntry,
  createCircuitState,
  shouldCloseCircuit,
  shouldOpenCircuit,
} from "./circuit-breaker-policy";

export { getDomain } from "./circuit-breaker-policy";

const cache = new Map<string, CircuitBreakerCacheEntry>();

/** Check whether retries to this domain should be skipped. */
export async function isCircuitOpen(domain: string): Promise<boolean> {
  const cached = cache.get(domain);
  if (cached?.state === "open") return true;
  if (cached?.state === "half_open") return false;

  // Check DB for cross-instance visibility
  const row = await dbAdmin.query.circuitBreakerState.findFirst({
    where: eq(circuitBreakerState.domain, domain),
    columns: { state: true },
  });
  if (row?.state === "open") {
    cache.set(domain, createCircuitState("open", Date.now()));
    return true;
  }
  if (row?.state === "half_open") {
    // Hydrate the cache so a probe's recordSuccess/recordFailure can advance the circuit.
    // Without this, after a process restart the cache is empty and recordSuccess no-ops,
    // leaving the domain stuck half_open and never closing.
    cache.set(domain, createCircuitState("half_open"));
    return false;
  }
  return false;
}

export function recordSuccess(domain: string): void {
  const c = cache.get(domain);
  if (!c) return;

  c.successes++;

  // Auto-close: failure rate drops below threshold
  if (c.state !== "closed" && shouldCloseCircuit(c.failures, c.successes)) {
    c.state = "closed";
    c.failures = 0;
    c.successes = 0;
  }
  cache.set(domain, c);

  persistCircuitSuccess(domain, c.state);
}

export function recordFailure(domain: string): void {
  const c = cache.get(domain) ?? createCircuitState("closed");

  c.failures++;
  c.lastFailure = Date.now();

  // Re-open immediately on first failure while half-open (probe traffic),
  // or when the failure threshold is crossed in closed state.
  if (c.state === "half_open" || shouldOpenCircuit(c.failures, c.successes)) {
    if (c.state === "half_open") {
      // biome-ignore lint/suspicious/noConsole: observability for circuit breaker state transitions
      console.warn("[circuit-breaker] re-opening after probe failure in half_open state:", domain);
    }
    c.state = "open";
  }
  cache.set(domain, c);

  persistCircuitFailure(domain, c.state);
}

/**
 * Move open breakers whose cooldown has passed to half_open. `keyPrefix` (`${orgId}:`, see
 * `getCircuitKey`) limits this to one camp's breakers, so a per-camp run leaves other camps alone.
 * Camp ids are uuids, so the prefix holds no LIKE wildcards.
 */
export async function tryHalfOpen(keyPrefix?: string): Promise<void> {
  const openDomains = await dbAdmin
    .select({ domain: circuitBreakerState.domain, lastFailureAt: circuitBreakerState.lastFailureAt })
    .from(circuitBreakerState)
    .where(
      and(
        eq(circuitBreakerState.state, "open"),
        keyPrefix ? like(circuitBreakerState.domain, `${keyPrefix}%`) : undefined,
      ),
    );

  for (const { domain, lastFailureAt } of openDomains) {
    const cached = cache.get(domain);
    const lastFailure = cached?.lastFailure ?? (lastFailureAt ? new Date(lastFailureAt).getTime() : 0);
    if (Date.now() - lastFailure < CIRCUIT_BREAKER_COOLDOWN_MS) continue;

    cache.set(domain, createCircuitState("half_open"));
    await markCircuitHalfOpen(domain);
  }
}
