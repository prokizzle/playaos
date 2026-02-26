"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

import type { CheckinHistoryEntry, CheckinType, PresenceMember } from "./types";

export async function getPresenceList(): Promise<PresenceMember[]> {
  const supabase = await createServiceClient();

  const { data, error } = await supabase
    .from("checkin_log")
    .select("id, user_id, type, checked_in_at, notes, profile:profiles!user_id(id, name, email)")
    .is("checked_out_at", null)
    .order("checked_in_at", { ascending: false });

  if (error || !data) return [];

  return data.map((row) => {
    const profile = row.profile as { id: string; name: string | null; email: string } | null;
    return {
      checkinId: row.id,
      userId: row.user_id,
      name: profile?.name ?? "Unknown",
      email: profile?.email ?? "",
      type: row.type as CheckinType | null,
      checkedInAt: row.checked_in_at,
      notes: row.notes,
    };
  });
}

export async function getActiveMembers() {
  const supabase = await createServiceClient();

  const { data } = await supabase.from("profiles").select("id, name, email").eq("status", "active").order("name");

  return (data ?? []).map((m) => ({ id: m.id, name: m.name ?? "Unknown", email: m.email }));
}

export async function getCheckinHistory(limit = 50): Promise<CheckinHistoryEntry[]> {
  const supabase = await createServiceClient();

  const { data, error } = await supabase
    .from("checkin_log")
    .select("id, user_id, type, checked_in_at, checked_out_at, notes, profile:profiles!user_id(id, name, email)")
    .order("checked_in_at", { ascending: false })
    .limit(limit);

  if (error || !data) return [];

  return data.map((row) => {
    const profile = row.profile as { id: string; name: string | null; email: string } | null;
    return {
      id: row.id,
      userId: row.user_id,
      name: profile?.name ?? "Unknown",
      email: profile?.email ?? "",
      type: row.type as CheckinType | null,
      checkedInAt: row.checked_in_at,
      checkedOutAt: row.checked_out_at,
      notes: row.notes,
    };
  });
}

export async function checkIn(userId: string, type: string, notes: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createServiceClient();

      const { error } = await supabase.from("checkin_log").insert({
        user_id: userId,
        type: type || "general",
        notes: notes || null,
      });

      if (error) throw error;
      invalidate.adminCheckin();
      track(userId, EVENTS.MEMBER_CHECKED_IN, { type });
    },
    { action: "checkIn" },
  );
}

export async function checkOut(checkinId: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createServiceClient();

      const { error } = await supabase
        .from("checkin_log")
        .update({ checked_out_at: new Date().toISOString() })
        .eq("id", checkinId);

      if (error) throw error;
      invalidate.adminCheckin();
      track(checkinId, EVENTS.MEMBER_CHECKED_OUT);
    },
    { action: "checkOut" },
  );
}
