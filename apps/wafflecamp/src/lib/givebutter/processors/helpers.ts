import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, Json } from "@/types/database";

export const getGivebutterActivityId = (payload: Json): string | null => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  return typeof payload.id === "string" ? payload.id : null;
};

export function parseGivebutterRawPayload(rawPayload: string): Json {
  try {
    return JSON.parse(rawPayload) as unknown as Json;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    throw new Error(`Invalid JSON payload: ${message}`);
  }
}

const pendingWebhookLogUpdate = {
  processing_status: "pending" as const,
  error_message: null,
  processed_at: null,
};

const getDatabaseErrorMessage = (error: { message?: string }, fallback: string): string => error.message ?? fallback;

/** Reuse an existing Givebutter webhook log row when activity id collides on retry. */
export async function beginGivebutterWebhookLog(
  admin: SupabaseClient<Database>,
  options: {
    existingLogId?: string;
    eventType: string;
    parsedPayload: Json;
    givebutterActivityId: string | null;
  },
): Promise<string | undefined> {
  if (options.existingLogId) {
    const { error } = await admin.from("webhook_logs").update(pendingWebhookLogUpdate).eq("id", options.existingLogId);
    if (error) {
      throw new Error(
        `Failed to update webhook log ${options.existingLogId}: ${getDatabaseErrorMessage(error, "unknown error")}`,
      );
    }
    return options.existingLogId;
  }

  if (options.givebutterActivityId) {
    const { data: existing, error: lookupError } = await admin
      .from("webhook_logs")
      .select("id")
      .eq("provider", "givebutter")
      .eq("givebutter_activity_id", options.givebutterActivityId)
      .maybeSingle();
    if (lookupError) {
      throw new Error(
        `Failed to look up webhook log for activity ${options.givebutterActivityId}: ${getDatabaseErrorMessage(
          lookupError,
          "unknown error",
        )}`,
      );
    }
    if (existing?.id) {
      const { error } = await admin.from("webhook_logs").update(pendingWebhookLogUpdate).eq("id", existing.id);
      if (error) {
        throw new Error(
          `Failed to update webhook log ${existing.id}: ${getDatabaseErrorMessage(error, "unknown error")}`,
        );
      }
      return existing.id;
    }
  }

  const { data: log, error } = await admin
    .from("webhook_logs")
    .insert({
      provider: "givebutter",
      event_type: options.eventType,
      payload: options.parsedPayload,
      processing_status: "pending",
      givebutter_activity_id: options.givebutterActivityId,
    })
    .select("id")
    .maybeSingle();

  // Concurrent duplicate on givebutter_activity_id produces a unique-violation (23505).
  // Suppress it and fall through to the refresh-lookup below rather than crashing the handler.
  if (error) {
    const isUniqueViolation = "code" in error && (error as { code?: string }).code === "23505";
    if (!isUniqueViolation) {
      throw new Error(`Failed to insert webhook log: ${getDatabaseErrorMessage(error, "unknown error")}`);
    }
  }

  if (log?.id) {
    return log.id;
  }

  if (!options.givebutterActivityId) {
    return undefined;
  }

  const { data: existingAfterInsert, error: refreshError } = await admin
    .from("webhook_logs")
    .select("id")
    .eq("provider", "givebutter")
    .eq("givebutter_activity_id", options.givebutterActivityId)
    .maybeSingle();
  if (refreshError) {
    throw new Error(
      `Failed to refresh webhook log for activity ${options.givebutterActivityId}: ${getDatabaseErrorMessage(
        refreshError,
        "unknown error",
      )}`,
    );
  }

  return existingAfterInsert?.id;
}
