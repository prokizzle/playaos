import { type NextRequest, NextResponse } from "next/server";

import { getCrowdedClient } from "@playa-os/portal-data/crowded/client";
import { logError, logInfo, logWarning } from "@playa-os/portal-infra/errors/logger";
import { and, eq, isNotNull } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { duesCollections, organizations, payments } from "@/lib/drizzle/schema/schema";

const DISCREPANCY_ALERT_THRESHOLD = 5;

/**
 * Crowded Reconciliation — Hourly Cron
 * Catches webhooks that failed or were never delivered.
 * Secondary reliability layer: webhooks are primary.
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const client = getCrowdedClient();
  let totalDiscrepancies = 0;
  let totalPatched = 0;

  try {
    const activeOrgs = await db
      .select()
      .from(organizations)
      .where(
        and(
          eq(organizations.financialProvider, "crowded"),
          eq(organizations.crowdedStatus, "active"),
          isNotNull(organizations.crowdedChapterId),
        ),
      );

    for (const org of activeOrgs) {
      if (!org.crowdedChapterId) continue;

      const collections = await db
        .select()
        .from(duesCollections)
        .where(
          and(
            eq(duesCollections.orgId, org.id),
            eq(duesCollections.status, "active"),
            isNotNull(duesCollections.crowdedCollectionId),
          ),
        );

      for (const coll of collections) {
        if (!coll.crowdedCollectionId) continue;

        try {
          let cursor: string | undefined;
          do {
            const page = await client.listIntents(org.crowdedChapterId, coll.crowdedCollectionId, cursor);

            for (const intent of page.intents) {
              const localPayments = await db.select().from(payments).where(eq(payments.crowdedIntentId, intent.id));

              const localPayment = localPayments[0];
              if (!localPayment) continue;

              const crowdedStatus = intent.status === "paid" ? "succeeded" : intent.status;
              if (localPayment.paymentStatus === crowdedStatus) continue;

              totalDiscrepancies++;
              await db.update(payments).set({ paymentStatus: crowdedStatus }).where(eq(payments.id, localPayment.id));

              totalPatched++;
              logInfo("Reconciled payment status", {
                action: "cron:crowded-reconcile.patched",
                extra: {
                  paymentId: localPayment.id,
                  from: localPayment.paymentStatus,
                  to: crowdedStatus,
                  intentId: intent.id,
                },
              });
            }

            cursor = page.hasMore ? page.cursor : undefined;
          } while (cursor);
        } catch (err) {
          logError(err, {
            action: "cron:crowded-reconcile.collection",
            extra: { orgId: org.id, collectionId: coll.id },
          });
        }
      }

      if (org.crowdedStatus === "pending_application" && org.crowdedChapterId) {
        try {
          const chapter = await client.getChapter(org.crowdedChapterId);
          if (chapter.status === "active") {
            await db.update(organizations).set({ crowdedStatus: "active" }).where(eq(organizations.id, org.id));
            logInfo("Reconciled org status to active", {
              action: "cron:crowded-reconcile.org",
              extra: { orgId: org.id },
            });
          }
        } catch (err) {
          logError(err, { action: "cron:crowded-reconcile.org", extra: { orgId: org.id } });
        }
      }
    }

    if (totalDiscrepancies > DISCREPANCY_ALERT_THRESHOLD) {
      logWarning(`Crowded reconcile: ${totalDiscrepancies} discrepancies found — check Crowded dashboard`, {
        action: "cron:crowded-reconcile.alert",
        extra: { totalDiscrepancies, totalPatched },
      });
    }

    return NextResponse.json({ success: true, discrepancies: totalDiscrepancies, patched: totalPatched });
  } catch (error) {
    logError(error, { action: "cron:crowded-reconcile" });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
