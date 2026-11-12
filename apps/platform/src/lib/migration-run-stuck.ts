/**
 * When a running import's row may be cleared (playa-0i3qp.11.5.13 PR 2b). Shared by the server, which
 * clears only such a row, and the run history, which offers "Clear stuck import" for one. A live run
 * beats every 60 s (`HEARTBEAT_EVERY_MS`), so three missed beats means its holder is gone and a clear
 * can never take the lease from a healthy run. Shorter than the 15-minute bound an acquire waits for.
 */
export const CLEAR_STUCK_AFTER_MS = 3 * 60_000;

/** The same bound as a Postgres interval, for the clear's conditional update. */
export const CLEAR_STUCK_AFTER = `${CLEAR_STUCK_AFTER_MS / 1000} seconds`;

/**
 * Whether a run is stuck at `nowMs`: still running, with its last heartbeat more than
 * {@link CLEAR_STUCK_AFTER_MS} before it. `nowMs` is the server's clock, so a skewed browser clock
 * neither hides a stuck run nor offers to clear a live one.
 */
export function isStuckAt(run: { status: string; heartbeatAt: string }, nowMs: number): boolean {
  return run.status === "running" && nowMs - Date.parse(run.heartbeatAt) > CLEAR_STUCK_AFTER_MS;
}
