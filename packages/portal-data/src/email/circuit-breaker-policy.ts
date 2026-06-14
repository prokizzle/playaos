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
