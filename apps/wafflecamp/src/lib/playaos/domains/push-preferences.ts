import type { PlayaOSClient } from "@playaos/api-client";

import { createServiceClient } from "@/lib/supabase/server";

import type { PlayaosBackend } from "../flag";

export interface PushPreferences {
  shift_reminders: boolean;
  event_updates: boolean;
  camp_announcements: boolean;
  payment_reminders: boolean;
  document_requests: boolean;
}
const DEFAULTS: PushPreferences = {
  shift_reminders: true,
  event_updates: true,
  camp_announcements: true,
  payment_reminders: true,
  document_requests: true,
};
export interface PushPreferenceOperations {
  getPush(userId: string): Promise<PushPreferences>;
  updatePush(userId: string, input: Partial<PushPreferences>): Promise<PushPreferences>;
}
export class PushPreferencesNotFound extends Error {}
function normalize(raw: unknown): PushPreferences {
  const value = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(
    Object.entries(DEFAULTS).map(([key, fallback]) => [key, typeof value[key] === "boolean" ? value[key] : fallback]),
  ) as unknown as PushPreferences;
}
export function buildPushPreferences(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend,
): PushPreferenceOperations {
  if (backend === "playaos")
    return {
      getPush: () => getClient().members.getPushPreferences(),
      updatePush: (_userId, input) => getClient().members.updatePushPreferences(input),
    };
  return {
    async getPush(userId) {
      const { data, error } = await createServiceClient()
        .from("profiles")
        .select("push_notification_prefs")
        .eq("id", userId)
        .single();
      if (error || !data) throw new PushPreferencesNotFound("Profile not found");
      return normalize(data.push_notification_prefs);
    },
    async updatePush(userId, input) {
      const client = createServiceClient();
      const { data, error: readError } = await client
        .from("profiles")
        .select("push_notification_prefs")
        .eq("id", userId)
        .single();
      // Without this, a failed read merged the input into the defaults and wrote that back,
      // silently resetting every other preference (and "succeeded" for a missing profile).
      if (readError || !data) throw new PushPreferencesNotFound("Profile not found");
      const merged = { ...normalize(data.push_notification_prefs), ...input };
      const { error } = await client.from("profiles").update({ push_notification_prefs: merged }).eq("id", userId);
      if (error) throw error;
      return merged;
    },
  };
}
