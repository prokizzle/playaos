import type { TransactionSql } from "postgres";

/**
 * The canonical-event backfill locks every org row, then seven legacy tables IN SHARE MODE. A member
 * write that holds ROW EXCLUSIVE on one of those tables and then writes a second one closes a cycle
 * with it, and Postgres's deadlock detector cancels whichever waiter checks first (40P01). Left to the
 * detector, that can be the member's request (playa-0i3qp.11.44).
 *
 * So the backfill never waits long for a lock while it holds one, in two ways.
 * - Acquisition takes every lock NOWAIT. A conflict fails the attempt at once (55P03). A lock_timeout
 *   would not be enough here: it bounds each wait separately, and a member write can start waiting on
 *   a table the backfill already holds while the backfill is still waiting on others, so the member's
 *   deadlock detector can fire first.
 * - After acquisition the backfill still waits on rows: events, mappings, details, and the profile an
 *   event_participations insert checks through its foreign key. A row lock takes only ROW SHARE on its
 *   table, which SHARE does not conflict with, so NOWAIT acquisition cannot see a writer holding such
 *   a row. If that writer then writes a SHARE-locked table, the cycle closes after acquisition
 *   (playa-0i3qp.11.5.15). The whole run therefore executes under BACKFILL_ROW_LOCK_TIMEOUT, below
 *   deadlock_timeout, so the backfill's wait fails (55P03) before the writer's detector fires.
 *
 * Each attempt (acquisition plus the run) is one savepoint. Rolling it back releases everything the
 * attempt took, so the member write finishes during the backoff, and the next attempt starts from
 * nothing. 55P03 and 40P01 are both retried; any other error ends the run.
 */

/**
 * The backfill's lock_timeout after acquisition. It must stay below the server's deadlock_timeout
 * (Postgres default 1s, unchanged on Supabase). A writer that starts waiting on the backfill then
 * runs its deadlock check only after the backfill has given up and released its locks. One window
 * remains: a writer that has already waited more than deadlock_timeout minus this value when the
 * backfill starts waiting on it can still be the victim, and gets a retryable 409.
 */
export const BACKFILL_ROW_LOCK_TIMEOUT = "200ms";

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
const DEADLOCK_DETECTED = "40P01";
const RETRYABLE = new Set([LOCK_NOT_AVAILABLE, DEADLOCK_DETECTED]);
/** Named when Postgres reports no relation for the wait, e.g. a wait on another transaction's id. */
const UNKNOWN_RELATION = "a row lock";
const DEFAULT_MAX_ATTEMPTS = 8;
const DEFAULT_BACKOFF_MS = 250;

export interface BackfillLockRetry {
  event: "canonical_event_backfill_lock_retry";
  attempt: number;
  maxAttempts: number;
  /** 55P03 (lock not available or lock_timeout) or 40P01 (deadlock victim). */
  sqlstate: string;
  /** The relation the attempt was blocked on, when Postgres names it. */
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
  readonly code = LOCK_NOT_AVAILABLE;
  constructor(readonly table: string) {
    super(`lock not available on ${table}`);
  }
}

function codeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = Reflect.get(error, "code");
  return typeof code === "string" ? code : undefined;
}

/** The relation a 55P03 or 40P01 waited on, from the error's context ("… in relation "events""). */
function blockedRelation(error: unknown): string {
  if (error instanceof LockNotAvailable) return error.table;
  if (typeof error !== "object" || error === null) return UNKNOWN_RELATION;
  const context = [Reflect.get(error, "where"), Reflect.get(error, "message")].filter(
    (part) => typeof part === "string",
  );
  const match = context.join("\n").match(/in relation "([^"]+)"/);
  return match?.[1] ?? UNKNOWN_RELATION;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
// stderr: the backfill writes its report to stdout.
const defaultLog = (retry: BackfillLockRetry) => process.stderr.write(`${JSON.stringify(retry)}\n`);

async function lockStep(table: string, statement: () => Promise<unknown>) {
  try {
    await statement();
  } catch (error) {
    if (codeOf(error) === LOCK_NOT_AVAILABLE) throw new LockNotAvailable(table);
    throw error;
  }
}

/** One acquisition: every org row, then each legacy table, all NOWAIT. */
async function lockOnce(sp: TransactionSql) {
  // NO KEY UPDATE, not UPDATE: see backfillCanonicalEvents.
  await lockStep(ORG_ROWS, () => sp`SELECT id FROM public.organizations ORDER BY id FOR NO KEY UPDATE NOWAIT`);
  for (const table of BACKFILL_LOCK_TABLES) {
    await lockStep(table, () => sp`LOCK TABLE ${sp(`public.${table}`)} IN SHARE MODE NOWAIT`);
  }
}

/** One attempt in a savepoint: the locks, then `run` under the row lock timeout. */
async function attemptOnce<T>(tx: TransactionSql, run: (sp: TransactionSql) => Promise<T>): Promise<T> {
  return (await tx.savepoint(async (sp) => {
    await lockOnce(sp);
    const [previous] = await sp<{ value: string }[]>`SELECT current_setting('lock_timeout') AS value`;
    await sp`SELECT set_config('lock_timeout', ${BACKFILL_ROW_LOCK_TIMEOUT}, true)`;
    const result = await run(sp);
    // A rolled-back attempt reverts the setting with its savepoint; a finished one restores it here.
    await sp`SELECT set_config('lock_timeout', ${previous?.value ?? "0"}, true)`;
    return result;
  })) as T;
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

/**
 * Takes the backfill's locks and runs `run` holding them, retrying the whole attempt on a lock
 * conflict (55P03) or a deadlock (40P01) instead of waiting while it holds them. `run` must start
 * from nothing on each attempt: a retry sees none of a failed attempt's writes. After the last
 * attempt it throws, and the caller's transaction commits nothing.
 */
export async function withBackfillLocks<T>(
  tx: TransactionSql,
  run: (sp: TransactionSql) => Promise<T>,
  options: BackfillLockOptions = {},
): Promise<{ result: T; attempts: number }> {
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
      return { result: await attemptOnce(tx, run), attempts: attempt };
    } catch (error) {
      const sqlstate = codeOf(error);
      if (sqlstate === undefined || !RETRYABLE.has(sqlstate)) throw error;
      const table = blockedRelation(error);
      if (attempt >= maxAttempts) {
        throw new Error(
          `Canonical-event backfill could not take its locks after ${attempt} attempts (last blocked on ${table}, SQLSTATE ${sqlstate}); nothing was committed; rerun when member traffic is low`,
          { cause: error },
        );
      }
      const waitMs = backoffMs * attempt + Math.floor(random() * backoffMs);
      log({ event: "canonical_event_backfill_lock_retry", attempt, maxAttempts, sqlstate, table, waitMs });
      await sleep(waitMs);
    }
  }
}

/** Takes the backfill's org and table locks and keeps them, retrying instead of letting a member write deadlock. */
export async function acquireBackfillLocks(tx: TransactionSql, options: BackfillLockOptions = {}) {
  const { attempts } = await withBackfillLocks(tx, async () => undefined, options);
  return { attempts };
}
