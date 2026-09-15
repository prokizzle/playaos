const FAILURE_THRESHOLD = 0.5;
const MIN_ATTEMPTS = 5;

export const CIRCUIT_BREAKER_COOLDOWN_MS = 5 * 60 * 1000;

export interface CircuitBreakerCacheEntry {
  state: string;
  failures: number;
  successes: number;
  lastFailure: number;
}

export function getDomain(address: string): string {
  return address.split("@")[1]?.toLowerCase() ?? "unknown";
}

/**
 * Breaker key for one camp sending to one recipient domain (PLA-1185). Each camp resolves its
 * own provider, so a camp's broken SMTP or Resend account must not open a breaker that defers
 * every other camp's mail to the same domain. The key is stored in
 * `circuit_breaker_state.domain`, a text primary key. Rows keyed by the bare domain predate
 * this; nothing reads them any more.
 */
export function getCircuitKey(orgId: string, address: string): string {
  return `${orgId}:${getDomain(address)}`;
}

export function createCircuitState(state: string, lastFailure = 0): CircuitBreakerCacheEntry {
  return { state, failures: 0, successes: 0, lastFailure };
}

export function shouldOpenCircuit(failures: number, successes: number): boolean {
  const total = failures + successes;
  return total >= MIN_ATTEMPTS && failures / total > FAILURE_THRESHOLD;
}

export function shouldCloseCircuit(failures: number, successes: number): boolean {
  const total = failures + successes;
  return total >= MIN_ATTEMPTS && failures / total <= FAILURE_THRESHOLD;
}
