import { dbAdmin } from "@playa-os/db/client";
import { PlanLimitError } from "@playa-os/db/plan-limit-error";
import { emailRetries } from "@playa-os/db/schema";
import { and, asc, eq, getTableColumns, gt, isNull, lt, lte, or, sql } from "drizzle-orm";

import { isDemoMode } from "../demo-mode";
import { isCircuitOpen, recordFailure, recordSuccess, tryHalfOpen } from "./circuit-breaker";
import { CIRCUIT_BREAKER_COOLDOWN_MS, getCircuitKey } from "./circuit-breaker-policy";
import { getOrgEmailSender, type OrgEmailSender } from "./providers/resolve";
import {
  getNextRetryAt,
  MAX_RETRIES,
  RETRY_AUTO_WINDOW_MS,
  RETRY_BACKOFF_MS,
  RETRY_CLAIM_TIMEOUT_MS,
  RETRY_SEND_TIMEOUT_MS,
} from "./retry-config";
import { isSuppressed } from "./suppression";

const BATCH_SIZE = 50;

/**
 * Most rows one camp can take from an all-camps run. Rows are also ordered round-robin by camp,
 * so one camp's backlog (or its slow provider) cannot starve the others.
 */
export const PER_ORG_BATCH_CAP = 25;

export interface ProcessDueRetriesOptions {
  /**
   * Epoch ms. No new row is started once `Date.now()` reaches it. A row already started can run
   * past it by up to `RETRY_SEND_TIMEOUT_MS` plus its database writes.
   */
  deadlineAt?: number;
}

export interface ProcessDueRetriesResult {
  /** Rows whose re-send was attempted. Suppressed, deferred and skipped rows are not counted. */
  attempted: number;
  /**
   * Due rows were left for a later run: the deadline, the batch size or the per-camp cap cut the
   * run short, or a row went back after a failed sender lookup.
   */
  moreDue: boolean;
}

type RetryRowUpdate = Partial<typeof emailRetries.$inferInsert>;

/**
 * Re-send due `email_retries` rows through each camp's own provider and sender.
 *
 * Sends are serial to stay inside ESP rate limits, and each is capped at `RETRY_SEND_TIMEOUT_MS`.
 * A timed-out send is not cancelled (providers have no AbortSignal); the run stops starting further
 * rows so a still-in-flight provider call is not overlapped with the next send.
 *
 * - **All camps** (no `orgId`, the scheduled `email-retry` job): only rows that became due within
 *   `RETRY_AUTO_WINDOW_MS`, round-robin by camp, at most `PER_ORG_BATCH_CAP` per camp.
 * - **One camp** (`orgId`): every due row for that camp, including rows with no `next_retry_at`.
 *
 * **Overlap safety.** No lock is held across the run. The scheduled route allows one run at a time
 * through its run-ledger lease, and any other caller is covered by a per-row claim: a row moves
 * `pending → in_progress` in one conditional UPDATE before it is sent, so two overlapping runs can
 * never both send it. Final writes only apply while the row is still `in_progress` at the
 * `retry_count` it was claimed at, so neither a hard bounce or complaint recorded mid-send nor a
 * newer claim is overwritten.
 *
 * **Abandoned claims.** A process that dies mid-send leaves its row `in_progress`. Each run first
 * releases rows claimed more than `RETRY_CLAIM_TIMEOUT_MS` ago: back to `pending` with the attempt
 * counted and the normal backoff, or `dead` once the attempts are used up. Counting the attempt
 * bounds how often a message the provider may already have accepted is sent again. Rows whose
 * original `next_retry_at` was already outside the automatic window (or null) keep that due age so
 * a global release cannot pull admin-only backlog into the scheduled path.
 * `cron_email_retry()` opens its gate for such a claim, so it is released even when nothing else
 * is due. To release one by hand instead, clear the claim token so a late finish cannot match:
 * `UPDATE email_retries SET status = 'pending', claim_token = NULL WHERE id = … AND status = 'in_progress'`.
 */
export async function processDueRetries(
  orgId?: string,
  options: ProcessDueRetriesOptions = {},
): Promise<ProcessDueRetriesResult> {
  if (isDemoMode()) return { attempted: 0, moreDue: false };
  const { deadlineAt } = options;

  await releaseAbandonedClaims(orgId);

  // Let recovered circuits probe on this pass before selecting due rows, so every caller
  // (scheduled + per-org admin path) gets consistent recovery. A per-camp call touches only that
  // camp's breakers.
  await tryHalfOpen(orgId ? `${orgId}:` : undefined);

  const now = Date.now();
  const due = orgId
    ? and(
        eq(emailRetries.orgId, orgId),
        eq(emailRetries.status, "pending"),
        or(lte(emailRetries.nextRetryAt, new Date(now).toISOString()), isNull(emailRetries.nextRetryAt)),
        sql`${emailRetries.retryCount} < ${MAX_RETRIES}`,
      )
    : and(
        eq(emailRetries.status, "pending"),
        lte(emailRetries.nextRetryAt, new Date(now).toISOString()),
        gt(emailRetries.nextRetryAt, new Date(now - RETRY_AUTO_WINDOW_MS).toISOString()),
        sql`${emailRetries.retryCount} < ${MAX_RETRIES}`,
      );

  // Rank each camp's due rows oldest first, then take rank 1 of every camp, rank 2, and so on.
  const ranked = dbAdmin
    .select({
      id: emailRetries.id,
      orgRank:
        sql<number>`row_number() over (partition by ${emailRetries.orgId} order by ${emailRetries.nextRetryAt})`.as(
          "org_rank",
        ),
    })
    .from(emailRetries)
    .where(due)
    .as("ranked");

  const dueRows = await dbAdmin
    .select(getTableColumns(emailRetries))
    .from(emailRetries)
    .innerJoin(ranked, eq(ranked.id, emailRetries.id))
    .where(lte(ranked.orgRank, orgId ? BATCH_SIZE : PER_ORG_BATCH_CAP))
    .orderBy(asc(ranked.orgRank), asc(emailRetries.nextRetryAt))
    .limit(BATCH_SIZE);

  // One sender lookup (DB + Vault) per camp per run. A failed lookup is dropped from the cache, so
  // the camp's next row looks again instead of failing on the same rejected promise.
  const senders = new Map<string, Promise<OrgEmailSender>>();
  const senderFor = (id: string) => {
    let sender = senders.get(id);
    if (!sender) {
      sender = getOrgEmailSender(id);
      senders.set(id, sender);
      sender.catch(() => senders.delete(id));
    }
    return sender;
  };

  let attempted = 0;
  let stoppedAtDeadline = false;
  let stoppedAfterSendTimeout = false;
  /** Provider accepted the message but finish() failed — surface to the job ledger. */
  let unpersistedDelivery = false;

  for (const row of dueRows) {
    if (deadlineAt !== undefined && Date.now() >= deadlineAt) {
      stoppedAtDeadline = true;
      break;
    }

    try {
      // Claim the row. Matching retry_count too means a row another run already attempted
      // (and put back to pending with a new count) is not picked up from this stale read.
      // claimToken versions the claim: updated_at cannot — moddatetime overwrites it on every UPDATE.
      const claimToken = crypto.randomUUID();
      const claimed = await dbAdmin
        .update(emailRetries)
        .set({ status: "in_progress", claimToken, updatedAt: new Date().toISOString() })
        .where(
          and(
            eq(emailRetries.id, row.id),
            eq(emailRetries.status, "pending"),
            eq(emailRetries.retryCount, row.retryCount),
          ),
        )
        .returning({ id: emailRetries.id });
      if (claimed.length === 0) continue;

      // Only while this run still holds the claim (same claimToken). Abandoned release bumps
      // retry_count and clears the token; hand recovery must clear claim_token too.
      const finish = (values: RetryRowUpdate) =>
        dbAdmin
          .update(emailRetries)
          .set({ ...values, claimToken: null, updatedAt: new Date().toISOString() })
          .where(
            and(
              eq(emailRetries.id, row.id),
              eq(emailRetries.status, "in_progress"),
              eq(emailRetries.claimToken, claimToken),
            ),
          );

      // Legacy rows (pre-PLA-801) carry no stored content — nothing to re-send.
      if (!row.html) {
        await finish({ status: "dead" });
        continue;
      }

      if (await isSuppressed(row.recipientAddress, row.orgId)) {
        await finish({ status: "suppressed" });
        continue;
      }

      // Skip a camp's recipient domain whose breaker is open. Defer the row past the breaker
      // cooldown (rather than leaving it due) so a backlog of open-circuit rows isn't
      // re-selected at the front of every batch. tryHalfOpen() lets probe traffic through after
      // the same cooldown, so the deferred row gets its chance then.
      const circuitKey = getCircuitKey(row.orgId, row.recipientAddress);
      if (await isCircuitOpen(circuitKey)) {
        await finish({
          status: "pending",
          nextRetryAt: new Date(Date.now() + CIRCUIT_BREAKER_COOLDOWN_MS).toISOString(),
        });
        continue;
      }

      // A failed sender lookup (a database or Vault error) sends nothing. It is not an attempt and
      // says nothing about the recipient's domain, so the row goes back to pending as it was.
      let sender: OrgEmailSender;
      try {
        sender = await senderFor(row.orgId);
      } catch (lookupErr) {
        // biome-ignore lint/suspicious/noConsole: structured error log
        console.error("[email-retry-executor] sender lookup failed", lookupErr);
        await finish({ status: "pending", lastSmtpMessage: `sender lookup failed: ${errorMessage(lookupErr)}` });
        continue;
      }

      // Re-check after the lookup: a slow Vault/DB fetch must not start a send past the
      // route budget (lookup + RETRY_SEND_TIMEOUT_MS can exceed maxDuration and leave
      // the row in_progress when Vercel kills the request).
      if (deadlineAt !== undefined && Date.now() >= deadlineAt) {
        await finish({ status: "pending" });
        stoppedAtDeadline = true;
        break;
      }

      // Re-send the stored content through the camp's provider as the camp's sender.
      // Delivered → terminal; a re-failure (including the send cap) advances the backoff.
      let delivered = false;
      let terminal = false;
      let timedOut = false;
      let lastMessage: string | null = null;
      try {
        await withTimeout(
          sender.provider.sendEmail({
            from: sender.from,
            to: row.recipientAddress,
            subject: row.subject ?? "",
            html: row.html,
            ...(row.replyTo ? { replyTo: row.replyTo } : {}),
          }),
          RETRY_SEND_TIMEOUT_MS,
        );
        delivered = true;
      } catch (sendErr) {
        // A plan-limit failure means the org can't send at all — retrying is futile.
        if (sendErr instanceof PlanLimitError) terminal = true;
        timedOut = isSendTimeout(sendErr);
        lastMessage = errorMessage(sendErr);
        // biome-ignore lint/suspicious/noConsole: structured error log
        console.error("[email-retry-executor] retry send failed", sendErr);
      }

      // Mark before finish so a DB error on the timed-out write still stops the batch —
      // withTimeout does not cancel the provider call, so we must not start another send.
      if (timedOut) {
        stoppedAfterSendTimeout = true;
      }

      try {
        if (delivered) {
          recordSuccess(circuitKey);
          await finish({ status: "delivered" });
        } else if (terminal) {
          await finish({ status: "dead" });
        } else {
          recordFailure(circuitKey);
          const nextCount = row.retryCount + 1;
          const nextAt = getNextRetryAt(nextCount);
          await finish({
            status: nextAt ? "pending" : "dead",
            lastSmtpMessage: lastMessage,
            retryCount: nextCount,
            nextRetryAt: nextAt,
          });
        }
      } catch (persistErr) {
        // Provider may already have accepted the message; do not treat as a normal skip.
        if (delivered) {
          unpersistedDelivery = true;
        }
        throw persistErr;
      }

      attempted++;
      if (stoppedAfterSendTimeout) {
        break;
      }
    } catch (err) {
      // A DB error on one row shouldn't block the batch. A claimed row stays in_progress
      // until a later run releases it as abandoned — unless we already timed out a send,
      // in which case continuing would overlap the still-in-flight provider call.
      // biome-ignore lint/suspicious/noConsole: structured error log
      console.error("[email-retry-executor]", err);
      if (stoppedAfterSendTimeout || unpersistedDelivery) break;
    }
  }

  if (unpersistedDelivery) {
    throw new Error("email retry send succeeded but claim release failed to persist");
  }

  // Rebuild the due predicate with a fresh clock so rows that crossed their
  // next_retry_at while this run was sending are not missed for the next tick.
  const stillDueNow = Date.now();
  const stillDue = orgId
    ? and(
        eq(emailRetries.orgId, orgId),
        eq(emailRetries.status, "pending"),
        or(lte(emailRetries.nextRetryAt, new Date(stillDueNow).toISOString()), isNull(emailRetries.nextRetryAt)),
        sql`${emailRetries.retryCount} < ${MAX_RETRIES}`,
      )
    : and(
        eq(emailRetries.status, "pending"),
        lte(emailRetries.nextRetryAt, new Date(stillDueNow).toISOString()),
        gt(emailRetries.nextRetryAt, new Date(stillDueNow - RETRY_AUTO_WINDOW_MS).toISOString()),
        sql`${emailRetries.retryCount} < ${MAX_RETRIES}`,
      );

  const moreDue =
    stoppedAtDeadline ||
    stoppedAfterSendTimeout ||
    (await dbAdmin.select({ id: emailRetries.id }).from(emailRetries).where(stillDue).limit(1)).length > 0;

  return { attempted, moreDue };
}

/**
 * Release rows whose claim is older than `RETRY_CLAIM_TIMEOUT_MS` (see `processDueRetries`). The
 * lost attempt backs off like a failed send (`getNextRetryAt`, jitter included), so a message the
 * provider may already have accepted is not sent straight back out. Claims that were already outside
 * `RETRY_AUTO_WINDOW_MS` (or had a null `next_retry_at`) keep that due age so a global release
 * cannot move admin-only backlog into the scheduled auto window.
 */
async function releaseAbandonedClaims(orgId: string | undefined): Promise<void> {
  const exhausted = sql`${emailRetries.retryCount} + 1 >= ${MAX_RETRIES}`;
  // RETRY_BACKOFF_MS[retry_count + 1] is element retry_count + 2 of this 1-based Postgres array.
  const backoffMs = sql.raw(`(ARRAY[${RETRY_BACKOFF_MS.join(", ")}]::bigint[])`);
  const outsideAutoWindow = sql`${emailRetries.nextRetryAt} IS NULL OR ${emailRetries.nextRetryAt} <= now() - (${RETRY_AUTO_WINDOW_MS}::bigint * interval '1 millisecond')`;
  await dbAdmin
    .update(emailRetries)
    .set({
      status: sql`CASE WHEN ${exhausted} THEN 'dead'::email_retry_status ELSE 'pending'::email_retry_status END`,
      retryCount: sql`${emailRetries.retryCount} + 1`,
      nextRetryAt: sql`CASE
        WHEN ${exhausted} THEN NULL
        WHEN ${outsideAutoWindow} THEN ${emailRetries.nextRetryAt}
        ELSE now() + ${backoffMs}[${emailRetries.retryCount} + 2] * (0.5 + random()) * interval '1 millisecond'
      END`,
      claimToken: null,
      lastSmtpMessage: "retry claim abandoned mid-send; released by a later run",
      updatedAt: new Date().toISOString(),
    })
    .where(
      and(
        eq(emailRetries.status, "in_progress"),
        lt(emailRetries.updatedAt, new Date(Date.now() - RETRY_CLAIM_TIMEOUT_MS).toISOString()),
        orgId ? eq(emailRetries.orgId, orgId) : undefined,
      ),
    );
}

/** `promise`, or a rejection once `ms` pass. The losing send is not cancelled; its outcome is ignored. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`send timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function isSendTimeout(err: unknown): boolean {
  return err instanceof Error && err.message.startsWith("send timed out after");
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
