import type { TransactionSql } from "postgres";

/**
 * The canonical-event backfill locks every org row, then seven legacy tables IN SHARE MODE. A member
 * write that holds ROW EXCLUSIVE on one of those tables and then writes a second one closes a cycle
 * with it, and Postgres's deadlock detector cancels whichever waiter checks first (40P01). Left to the
 * detector, that can be the member's request (playa-0i3qp.11.44).
 *
 * So the backfill never waits for a lock while it holds one: every lock is taken NOWAIT. A conflict
 * fails the attempt at once (55P03), and the attempt runs in a savepoint, so rolling it back releases
 * the locks already taken and the member write can finish before the next attempt. A lock_timeout
 * would not be enough: it bounds each wait separately, and a member write can start waiting on a
 * table the backfill already holds while the backfill is still waiting on others, so the member's
 * deadlock detector can fire first.
 */

/** Acquired in this order, one statement each, so a timeout names the table it waited on. */
export const BACKFILL_LOCK_TABLES = [
  "camp_years",
  "member_camp_years",
  "summer_camp_events",
  "summer_camp_rsvps",
  "applications",
  "profiles",
  "organizations",
] as const;

const ORG_ROWS = "organizations (rows)";
const LOCK_NOT_AVAILABLE = "55P03";
const DEFAULT_MAX_ATTEMPTS = 8;
const DEFAULT_BACKOFF_MS = 250;

export interface BackfillLockRetry {
  event: "canonical_event_backfill_lock_retry";
  attempt: number;
  maxAttempts: number;
  table: string;
  waitMs: number;
}

export interface BackfillLockOptions {
  maxAttempts?: number;
  backoffMs?: number;
  log?: (retry: BackfillLockRetry) => void;
  sleep?: (ms: number) => Promise<void>;
  /** Returns [0, 1); jitters each backoff so concurrent reruns do not retry in step. */
  random?: () => number;
}

class LockNotAvailable extends Error {
  constructor(readonly table: string) {
    super(`lock not available on ${table}`);
  }
}

function isLockNotAvailable(error: unknown): boolean {
  return typeof error === "object" && error !== null && Reflect.get(error, "code") === LOCK_NOT_AVAILABLE;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
// stderr: the backfill writes its report to stdout.
const defaultLog = (retry: BackfillLockRetry) => process.stderr.write(`${JSON.stringify(retry)}\n`);

async function lockStep(table: string, statement: () => Promise<unknown>) {
  try {
    await statement();
  } catch (error) {
    if (isLockNotAvailable(error)) throw new LockNotAvailable(table);
    throw error;
  }
}

async function lockOnce(tx: TransactionSql) {
  await tx.savepoint(async (sp) => {
    // NO KEY UPDATE, not UPDATE: see backfillCanonicalEvents.
    await lockStep(ORG_ROWS, () => sp`SELECT id FROM public.organizations ORDER BY id FOR NO KEY UPDATE NOWAIT`);
    for (const table of BACKFILL_LOCK_TABLES) {
      await lockStep(table, () => sp`LOCK TABLE ${sp(`public.${table}`)} IN SHARE MODE NOWAIT`);
    }
  });
}

/**
 * Reads CANONICAL_EVENT_BACKFILL_LOCK_ATTEMPTS, which lets an operator allow more attempts on a busy
 * database. Unset or empty keeps the default.
 */
export function parseLockAttempts(value: string | undefined): number | undefined {
  if (value === undefined || value === "") return undefined;
  const attempts = Number(value);
  if (!Number.isInteger(attempts) || attempts < 1) {
    throw new Error(`CANONICAL_EVENT_BACKFILL_LOCK_ATTEMPTS must be a positive integer, got "${value}"`);
  }
  return attempts;
}

/** Takes the backfill's org and table locks, retrying instead of letting a member write deadlock. */
export async function acquireBackfillLocks(tx: TransactionSql, options: BackfillLockOptions = {}) {
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const backoffMs = options.backoffMs ?? DEFAULT_BACKOFF_MS;
  const log = options.log ?? defaultLog;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new Error(`maxAttempts must be a positive integer, got ${maxAttempts}`);
  }
  for (let attempt = 1; ; attempt += 1) {
    try {
      await lockOnce(tx);
      return { attempts: attempt };
    } catch (error) {
      if (!(error instanceof LockNotAvailable)) throw error;
      if (attempt >= maxAttempts) {
        throw new Error(
          `Canonical-event backfill could not take its locks after ${attempt} attempts (last blocked on ${error.table}); rerun when member traffic is low`,
        );
      }
      const waitMs = backoffMs * attempt + Math.floor(random() * backoffMs);
      log({
        event: "canonical_event_backfill_lock_retry",
        attempt,
        maxAttempts,
        table: error.table,
        waitMs,
      });
      await sleep(waitMs);
    }
  }
}
