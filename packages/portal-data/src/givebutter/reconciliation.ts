/**
 * Givebutter transaction reconciliation (PLA-1212).
 *
 * Hourly ADR-089 job: per active integration, scan recent Givebutter transactions
 * and (1) promote local pending → succeeded via processGivebutterPayment,
 * (2) enqueue givebutter_refund when Givebutter shows a refund on a succeeded local
 * row, (3) alert once on unmatched txns / false refunds / inactive mapped campaigns.
 * Never creates a payment for an unmatched transaction.
 */

import { dbAdmin } from "@playa-os/db/client";
import {
  givebutterIntegrations,
  givebutterTierMappings,
  payments,
  transactionReconciliationSkipped,
} from "@playa-os/db/schema";
import { GivebutterClient } from "@playa-os/portal-data/givebutter/client";
import { resolveGivebutterSecrets } from "@playa-os/portal-data/givebutter/credentials";
import {
  type GivebutterPaymentPayload,
  processGivebutterPayment,
} from "@playa-os/portal-data/givebutter/processors/process-payment";
import type { GivebutterApiTransaction } from "@playa-os/portal-data/givebutter/response-schemas";
import { findRefundedLine } from "@playa-os/portal-data/givebutter/verify-refund";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import type { GivebutterRefundPayload } from "@playa-os/queue";
import { enqueue } from "@playa-os/queue";
import { and, eq, inArray } from "drizzle-orm";

export interface OrgReconciliationStats {
  orgId: string;
  scanned: number;
  promoted: number;
  refundsEnqueued: number;
  unmatched: number;
  falseRefunds: number;
  inactiveCampaigns: number;
  /** Per-txn settle/enqueue failures that should make the job report partial. */
  itemErrors: number;
  truncated: boolean;
  deadlineHit: boolean;
}

export interface GivebutterReconciliationStats {
  orgs: number;
  scanned: number;
  promoted: number;
  refundsEnqueued: number;
  unmatched: number;
  falseRefunds: number;
  inactiveCampaigns: number;
  orgErrors: number;
  itemErrors: number;
  truncated: boolean;
  deadlineHit: boolean;
}

const RECONCILE_PAGE_SIZE = 100;
const RECONCILE_MAX_PAGES = 50;
/** 7-day lookback (AC); `after` is a cursor, so the window is enforced on created_at. */
const RECONCILE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const REASON_NO_LOCAL = "no_local_payment_row";
const REASON_FALSE_REFUND = "false_refund";
const REASON_REFUND_ENQUEUED = "refund_enqueued";
const REASON_INACTIVE_CAMPAIGN = "inactive_campaign";

export interface ReconciliationRunOptions {
  deadlineAt?: number;
  /** Injected for tests. */
  nowMs?: number;
}

const pastDeadline = (deadlineAt: number | undefined): boolean =>
  typeof deadlineAt === "number" && Date.now() >= deadlineAt;

/** True when the list/detail payload has enough fields to settle dues (not just flip payment status). */
export function isSettleableTransaction(tx: GivebutterApiTransaction): boolean {
  const hasEmail = Boolean(tx.email?.trim());
  // processGivebutterPayment only reads transactions[0].line_items — match that gate.
  const firstLine = tx.transactions?.[0];
  const hasLineItems = Array.isArray(firstLine?.line_items) && firstLine.line_items.length > 0;
  return hasEmail && hasLineItems;
}

/**
 * List endpoints often omit email / line_items. Fetch the detail resource before promoting
 * so processGivebutterPayment does not mark pending→succeeded without dues side effects.
 */
async function resolveSettleTransaction(
  client: GivebutterClient,
  txn: GivebutterApiTransaction,
): Promise<GivebutterApiTransaction | null> {
  if (isSettleableTransaction(txn)) return txn;
  const detail = await client.getTransaction(txn.id);
  return isSettleableTransaction(detail) ? detail : null;
}

/** Synthesize a transaction.succeeded payload so processGivebutterPayment can promote pending ACH. */
export function buildSettlePayload(tx: GivebutterApiTransaction): GivebutterPaymentPayload {
  return {
    event: "transaction.succeeded",
    data: {
      id: tx.id,
      amount: tx.amount,
      email: tx.email ?? "",
      first_name: tx.first_name ?? "",
      last_name: tx.last_name ?? "",
      payment_method: tx.payment_method ?? "unknown",
      status: tx.status,
      created_at: tx.created_at,
      campaign_id: tx.campaign_id,
      transactions: (tx.transactions ?? []).map((line) => ({
        id: line.id ?? tx.id,
        amount: line.amount ?? tx.amount,
        line_items: line.line_items ?? [],
        captured_at: line.captured_at ?? null,
        refunded: line.refunded,
      })),
    },
  };
}

async function markAlertOnce(params: {
  orgId: string;
  markerKey: string;
  reason: string;
  alert: () => void;
}): Promise<boolean> {
  const { orgId, markerKey, reason, alert } = params;
  const now = new Date().toISOString();

  // Insert wins the first-alert race; concurrent runners that conflict only bump last_seen_at.
  const inserted = await dbAdmin
    .insert(transactionReconciliationSkipped)
    .values({
      orgId,
      markerKey,
      reason,
      firstSeenAt: now,
      lastSeenAt: now,
      alertSent: true,
    })
    .onConflictDoNothing({
      target: [transactionReconciliationSkipped.orgId, transactionReconciliationSkipped.markerKey],
    })
    .returning({ markerKey: transactionReconciliationSkipped.markerKey });

  if (inserted.length > 0) {
    alert();
    return true;
  }

  await dbAdmin
    .update(transactionReconciliationSkipped)
    .set({ lastSeenAt: now })
    .where(
      and(eq(transactionReconciliationSkipped.orgId, orgId), eq(transactionReconciliationSkipped.markerKey, markerKey)),
    );
  return false;
}

/** Claim the refund-enqueue marker before calling the queue (prevents double enqueue). */
async function claimRefundEnqueue(orgId: string, transactionId: string): Promise<boolean> {
  const now = new Date().toISOString();
  const markerKey = `refund:${transactionId}`;
  const inserted = await dbAdmin
    .insert(transactionReconciliationSkipped)
    .values({
      orgId,
      markerKey,
      reason: REASON_REFUND_ENQUEUED,
      firstSeenAt: now,
      lastSeenAt: now,
      alertSent: true,
    })
    .onConflictDoNothing({
      target: [transactionReconciliationSkipped.orgId, transactionReconciliationSkipped.markerKey],
    })
    .returning({ markerKey: transactionReconciliationSkipped.markerKey });
  return inserted.length > 0;
}

async function releaseRefundClaim(orgId: string, transactionId: string): Promise<void> {
  await dbAdmin
    .delete(transactionReconciliationSkipped)
    .where(
      and(
        eq(transactionReconciliationSkipped.orgId, orgId),
        eq(transactionReconciliationSkipped.markerKey, `refund:${transactionId}`),
        eq(transactionReconciliationSkipped.reason, REASON_REFUND_ENQUEUED),
      ),
    );
}

async function fetchWindowTransactions(
  client: GivebutterClient,
  cutoffMs: number,
  opts: ReconciliationRunOptions = {},
): Promise<{ transactions: GivebutterApiTransaction[]; truncated: boolean; deadlineHit: boolean }> {
  const inWindow: GivebutterApiTransaction[] = [];
  let after: string | undefined;
  let truncated = false;
  let deadlineHit = false;

  for (let page = 0; page < RECONCILE_MAX_PAGES; page++) {
    if (pastDeadline(opts.deadlineAt)) {
      deadlineHit = true;
      break;
    }

    const response = await client.getTransactions({
      limit: RECONCILE_PAGE_SIZE,
      ...(after ? { after } : {}),
    });
    if (response.data.length === 0) break;

    // Collect every in-window row on the page. Stop further pages only when the
    // last parseable row is past the cutoff (newest-first cursor ordering).
    let lastCreatedMs = Number.NaN;
    for (const txn of response.data) {
      const createdMs = Date.parse(txn.created_at);
      // Malformed timestamps are skipped without stopping pagination — a bad row
      // must not hide later in-window pages.
      if (Number.isNaN(createdMs)) continue;
      lastCreatedMs = createdMs;
      if (createdMs < cutoffMs) continue;
      inWindow.push(txn);
    }

    const lastPastCutoff = !Number.isNaN(lastCreatedMs) && lastCreatedMs < cutoffMs;
    if (lastPastCutoff || response.data.length < RECONCILE_PAGE_SIZE) break;

    const last = response.data[response.data.length - 1];
    if (!last || last.id === after) break;
    after = last.id;

    if (page === RECONCILE_MAX_PAGES - 1) {
      truncated = true;
    }
  }

  return { transactions: inWindow, truncated, deadlineHit };
}

async function alertInactiveMappedCampaigns(
  orgId: string,
  client: GivebutterClient,
  stats: OrgReconciliationStats,
): Promise<void> {
  const mappings = await dbAdmin.query.givebutterTierMappings.findMany({
    where: eq(givebutterTierMappings.orgId, orgId),
    columns: { campaignId: true },
  });
  if (mappings.length === 0) return;

  const campaigns = await client.getCampaigns();
  const activeIds = new Set(campaigns.data.filter((c) => c.is_active !== false).map((c) => String(c.id)));

  for (const mapping of mappings) {
    const campaignId = String(mapping.campaignId);
    if (activeIds.has(campaignId)) continue;

    const sent = await markAlertOnce({
      orgId,
      markerKey: `campaign:${campaignId}`,
      reason: REASON_INACTIVE_CAMPAIGN,
      alert: () =>
        logWarning("Givebutter campaign in tier mappings is no longer active", {
          action: "givebutterReconciliation.inactiveCampaign",
          extra: { orgId, campaignId, tag: "gb.campaign.inactive_mapped" },
        }),
    });
    if (sent) stats.inactiveCampaigns++;
  }
}

/** Reconcile one camp. Throws on hard API failures so the multi-org runner can catch. */
export async function reconcileOrgGivebutter(
  orgId: string,
  apiKey: string,
  opts: ReconciliationRunOptions = {},
): Promise<OrgReconciliationStats> {
  const client = new GivebutterClient(apiKey);
  const cutoffMs = (opts.nowMs ?? Date.now()) - RECONCILE_WINDOW_MS;
  const stats: OrgReconciliationStats = {
    orgId,
    scanned: 0,
    promoted: 0,
    refundsEnqueued: 0,
    unmatched: 0,
    falseRefunds: 0,
    inactiveCampaigns: 0,
    itemErrors: 0,
    truncated: false,
    deadlineHit: false,
  };

  await alertInactiveMappedCampaigns(orgId, client, stats);

  const { transactions: txns, truncated, deadlineHit } = await fetchWindowTransactions(client, cutoffMs, opts);
  stats.truncated = truncated;
  stats.deadlineHit = deadlineHit;
  if (truncated) {
    logWarning("Givebutter reconciliation hit page cap before lookback cutoff", {
      action: "givebutterReconciliation.truncatedWindow",
      extra: { orgId, maxPages: RECONCILE_MAX_PAGES, scanned: txns.length },
    });
  }
  stats.scanned = txns.length;
  if (txns.length === 0) return stats;

  const transactionIds = txns.map((t) => t.id);
  const localPayments = await dbAdmin.query.payments.findMany({
    where: and(inArray(payments.givebutterTransactionId, transactionIds), eq(payments.orgId, orgId)),
    columns: { id: true, givebutterTransactionId: true, paymentStatus: true },
  });

  const localsByTxn = new Map<string, Array<(typeof localPayments)[number]>>();
  for (const row of localPayments) {
    if (!row.givebutterTransactionId) continue;
    const list = localsByTxn.get(row.givebutterTransactionId) ?? [];
    list.push(row);
    localsByTxn.set(row.givebutterTransactionId, list);
  }

  for (const txn of txns) {
    if (pastDeadline(opts.deadlineAt)) {
      stats.deadlineHit = true;
      break;
    }

    const locals = localsByTxn.get(txn.id) ?? [];

    if (locals.length === 0) {
      const sent = await markAlertOnce({
        orgId,
        markerKey: `unmatched:${txn.id}`,
        reason: REASON_NO_LOCAL,
        alert: () =>
          logWarning("Givebutter transaction has no local payment row", {
            action: "givebutterReconciliation.unmatched",
            extra: { orgId, transactionId: txn.id, tag: "gb.transaction.no_local_payment" },
          }),
      });
      if (sent) stats.unmatched++;
      continue;
    }

    let activeTxn = txn;
    let refundedLine = findRefundedLine(txn);
    const hasSucceededLocal = locals.some((p) => p.paymentStatus === "succeeded");
    const hasPendingLocal = locals.some((p) => p.paymentStatus === "pending");
    const hasRefundedLocal = locals.some((p) => p.paymentStatus === "refunded");

    // Promote pending → succeeded when Givebutter reports succeeded and no refund line.
    if (!refundedLine && txn.status === "succeeded" && hasPendingLocal) {
      try {
        const resolved = await resolveSettleTransaction(client, txn);
        if (!resolved) {
          stats.itemErrors++;
          logWarning("Skipping pending promotion — transaction lacks email or line_items", {
            action: "givebutterReconciliation.incompleteSettlePayload",
            extra: { orgId, transactionId: txn.id },
          });
          continue;
        }
        activeTxn = resolved;
        refundedLine = findRefundedLine(resolved);
      } catch (err) {
        stats.itemErrors++;
        logError(err, {
          action: "givebutterReconciliation.fetchSettleDetail",
          extra: { orgId, transactionId: txn.id },
        });
        continue;
      }

      // Detail may reveal a refund the list payload omitted — fall through to enqueue.
      if (!refundedLine) {
        const payload = buildSettlePayload(activeTxn);
        const result = await processGivebutterPayment({ db: dbAdmin }, payload, orgId);
        if (result.success && !result.skipped) {
          stats.promoted++;
        } else if (!result.success) {
          stats.itemErrors++;
          logError(new Error(result.error ?? "processGivebutterPayment failed"), {
            action: "givebutterReconciliation.promote",
            extra: { orgId, transactionId: txn.id, error: result.error },
          });
        }
        continue;
      }
    }

    // False refund: local refunded, Givebutter has line items and none refunded.
    if (Array.isArray(activeTxn.transactions) && !refundedLine && hasRefundedLocal) {
      const sent = await markAlertOnce({
        orgId,
        markerKey: `false_refund:${txn.id}`,
        reason: REASON_FALSE_REFUND,
        alert: () =>
          logWarning(`Payment marked refunded locally but Givebutter transaction ${txn.id} shows no refund`, {
            action: "givebutterReconciliation.falseRefund",
            extra: {
              orgId,
              transactionId: txn.id,
              paymentId: locals.find((p) => p.paymentStatus === "refunded")?.id,
              tag: "gb.transaction.false_refund",
            },
          }),
      });
      if (sent) stats.falseRefunds++;
    }

    if (!refundedLine || !(hasSucceededLocal || hasPendingLocal)) continue;

    const claimed = await claimRefundEnqueue(orgId, activeTxn.id);
    if (!claimed) continue;

    try {
      const refundPayload: GivebutterRefundPayload = {
        type: "givebutter_refund",
        transactionId: activeTxn.id,
        orgId,
        retryCount: 0,
      };
      await enqueue("givebutter_refund", refundPayload);
      stats.refundsEnqueued++;
    } catch (err) {
      stats.itemErrors++;
      try {
        await releaseRefundClaim(orgId, activeTxn.id);
      } catch (releaseErr) {
        logError(releaseErr, {
          action: "givebutterReconciliation.releaseRefundClaim",
          extra: { orgId, transactionId: activeTxn.id },
        });
      }
      logError(err, {
        action: "givebutterReconciliation.enqueueRefund",
        extra: { orgId, transactionId: activeTxn.id },
      });
    }
  }

  return stats;
}

/** Multi-camp runner for the ADR-089 `givebutter-reconciliation` job. */
export async function runGivebutterReconciliation(
  opts: ReconciliationRunOptions = {},
): Promise<GivebutterReconciliationStats> {
  const totals: GivebutterReconciliationStats = {
    orgs: 0,
    scanned: 0,
    promoted: 0,
    refundsEnqueued: 0,
    unmatched: 0,
    falseRefunds: 0,
    inactiveCampaigns: 0,
    orgErrors: 0,
    itemErrors: 0,
    truncated: false,
    deadlineHit: false,
  };

  const rows = await dbAdmin.query.givebutterIntegrations.findMany({
    where: eq(givebutterIntegrations.isActive, true),
    columns: {
      orgId: true,
      apiKey: true,
      webhookSecret: true,
      credentialsVaultId: true,
      isActive: true,
    },
    orderBy: (t, { asc }) => [asc(t.orgId)],
  });

  for (const row of rows) {
    if (pastDeadline(opts.deadlineAt)) {
      totals.deadlineHit = true;
      break;
    }
    totals.orgs++;
    try {
      const secrets = await resolveGivebutterSecrets(row);
      if (!secrets.apiKey) {
        totals.orgErrors++;
        logWarning("Active Givebutter integration has empty API key; skipping", {
          action: "givebutterReconciliation.skipEmptyKey",
          extra: { orgId: row.orgId },
        });
        continue;
      }
      const orgStats = await reconcileOrgGivebutter(row.orgId, secrets.apiKey, opts);
      totals.scanned += orgStats.scanned;
      totals.promoted += orgStats.promoted;
      totals.refundsEnqueued += orgStats.refundsEnqueued;
      totals.unmatched += orgStats.unmatched;
      totals.falseRefunds += orgStats.falseRefunds;
      totals.inactiveCampaigns += orgStats.inactiveCampaigns;
      totals.itemErrors += orgStats.itemErrors;
      totals.truncated = totals.truncated || orgStats.truncated;
      totals.deadlineHit = totals.deadlineHit || orgStats.deadlineHit;
    } catch (err) {
      totals.orgErrors++;
      logError(err, {
        action: "givebutterReconciliation.orgFailed",
        extra: { orgId: row.orgId },
      });
    }
  }

  return totals;
}
