import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";
import { isTransientDatabaseError } from "@/lib/supabase/transient";
import { givebutterPaymentSchema, givebutterRefundSchema, givebutterTicketSchema } from "@/lib/webhooks/givebutter";
import type { Json, TablesInsert } from "@/types/database";

import { GivebutterClient } from "./client";

const RESPONSE_SNIPPET_LENGTH = 500;

/** Event types admin replay supports today (see replayWebhookEntry in admin webhooks actions). */
const REPLAYABLE_WEBHOOK_EVENTS = new Set(["ticket.created", "transaction.succeeded", "refund.created"]);

/** Cap pages per cron run to avoid Vercel timeout / Givebutter rate limits on large backlogs. */
const MAX_FAILED_ACTIVITY_SYNC_PAGES = 10;

interface SyncFailedWebhookActivitiesResult {
  scanned: number;
  inserted: number;
  skipped: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const toJson = (value: unknown): Json => (value === undefined ? null : (value as Json));

const normalizeReplayableActivityPayload = (payload: unknown): unknown => {
  if (!isRecord(payload) || !isRecord(payload.data)) return payload;

  const createdAt = payload.data.created_at;
  if (typeof createdAt !== "string") return payload;

  // Space-separated timestamps (e.g. "2026-01-15 14:30:00") are treated as
  // local time by `new Date()`, shifting the hour. Normalize to ISO with Z
  // before creating the Date so the stored value is unambiguous UTC.
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(createdAt) ? `${createdAt.replace(" ", "T")}Z` : createdAt;
  const normalized = new Date(iso);
  if (Number.isNaN(normalized.getTime())) return payload;

  return {
    ...payload,
    data: {
      ...payload.data,
      created_at: normalized.toISOString(),
    },
  };
};

const isReplayablePayload = (event: string, payload: unknown): boolean => {
  if (event === "transaction.succeeded") {
    return givebutterPaymentSchema.safeParse(payload).success;
  }
  if (event === "ticket.created") {
    return givebutterTicketSchema.safeParse(payload).success;
  }
  if (event === "refund.created") {
    return givebutterRefundSchema.safeParse(payload).success;
  }
  return false;
};

const getPayloadDataId = (payload: unknown): string | null => {
  if (!isRecord(payload) || !isRecord(payload.data)) return null;

  const id = payload.data.id;
  if (typeof id === "string" || typeof id === "number") return String(id);

  return null;
};

const stringifySnippet = (value: unknown): string => {
  try {
    return (JSON.stringify(value) ?? String(value)).slice(0, RESPONSE_SNIPPET_LENGTH);
  } catch {
    return "[unserializable response]";
  }
};

export async function syncFailedWebhookActivities(): Promise<SyncFailedWebhookActivitiesResult> {
  const webhookId = process.env.GIVEBUTTER_WEBHOOK_ID?.trim();
  if (!webhookId) throw new Error("GIVEBUTTER_WEBHOOK_ID not configured");

  const client = new GivebutterClient();
  const admin = createServiceClient();

  let scanned = 0;
  let inserted = 0;
  let skipped = 0;

  for (let page = 1; ; page++) {
    const { data, meta } = await client.listWebhookActivities(webhookId, { status: "failed", page });
    scanned += data.length;

    for (const activity of data) {
      if (!REPLAYABLE_WEBHOOK_EVENTS.has(activity.event)) {
        skipped++;
        continue;
      }

      const normalizedPayload = normalizeReplayableActivityPayload(activity.payload);

      const { data: existingByActivity, error: activityDedupeError } = await admin
        .from("webhook_logs")
        .select("id")
        .eq("provider", "givebutter")
        .eq("givebutter_activity_id", activity.id)
        .limit(1);

      if (activityDedupeError) {
        if (isTransientDatabaseError(activityDedupeError)) {
          throw activityDedupeError;
        }
        logError(activityDedupeError, {
          action: "syncFailedWebhookActivities",
          extra: { activity_id: activity.id, stage: "activity_dedupe" },
        });
        skipped++;
        continue;
      }

      if (existingByActivity && existingByActivity.length > 0) {
        skipped++;
        continue;
      }

      const dataId = getPayloadDataId(activity.payload);

      if (dataId) {
        const { data: existingByPayload, error: payloadDedupeError } = await admin
          .from("webhook_logs")
          .select("id")
          .eq("provider", "givebutter")
          .eq("event_type", activity.event)
          .filter("payload->data->>id", "eq", dataId)
          .limit(1);

        if (payloadDedupeError) {
          if (isTransientDatabaseError(payloadDedupeError)) {
            throw payloadDedupeError;
          }
          logError(payloadDedupeError, {
            action: "syncFailedWebhookActivities",
            extra: { activity_id: activity.id, data_id: dataId, stage: "payload_dedupe" },
          });
          skipped++;
          continue;
        }

        if (existingByPayload && existingByPayload.length > 0) {
          skipped++;
          continue;
        }
      } else {
        logWarning("Givebutter activity payload missing data.id", {
          action: "syncFailedWebhookActivities",
          extra: { activity_id: activity.id, tag: "gb.activity.unknown_event_shape" },
        });
      }

      if (!isReplayablePayload(activity.event, normalizedPayload)) {
        logWarning("Givebutter activity payload failed replay schema validation", {
          action: "syncFailedWebhookActivities",
          extra: { activity_id: activity.id, event: activity.event, tag: "gb.activity.invalid_payload" },
        });
        skipped++;
        continue;
      }

      const row: TablesInsert<"webhook_logs"> = {
        provider: "givebutter",
        event_type: activity.event,
        payload: toJson(normalizedPayload),
        processing_status: "failed",
        givebutter_activity_id: activity.id,
        error_message: `Pulled from Givebutter activity ${activity.id}. Response: ${stringifySnippet(
          activity.response,
        )}`,
        created_at: activity.created_at,
        processed_at: null,
      };

      const { error: insertError } = await admin.from("webhook_logs").insert(row);
      if (insertError) {
        if (insertError.code === "23505" || insertError.message.includes("duplicate")) {
          skipped++;
          continue;
        }
        if (isTransientDatabaseError(insertError)) {
          throw insertError;
        }
        logError(insertError, { action: "syncFailedWebhookActivities", extra: { activity_id: activity.id } });
        skipped++;
        continue;
      }

      inserted++;
    }

    if (meta.current_page >= meta.last_page) break;
    if (page >= MAX_FAILED_ACTIVITY_SYNC_PAGES) {
      logInfo("Givebutter failed activity sync reached page cap; remaining pages deferred to next run", {
        action: "syncFailedWebhookActivities",
        extra: { pages_synced: page, last_page: meta.last_page },
      });
      break;
    }
  }

  return { scanned, inserted, skipped };
}
