"use client";

import { useCallback, useRef, useState } from "react";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { CheckinType, PresenceMember } from "@/app/(portal)/admin/checkin/types";

import { useRealtimeChannel } from "./use-realtime-channel";

interface MemberInfo {
  name: string;
  email: string;
}

interface UseRealtimeCheckinOptions {
  initialPresence: PresenceMember[];
  memberLookup: Map<string, MemberInfo>;
}

export function useRealtimeCheckin({ initialPresence, memberLookup }: UseRealtimeCheckinOptions) {
  const [presence, setPresence] = useState<PresenceMember[]>(initialPresence);
  const lookupRef = useRef(memberLookup);
  lookupRef.current = memberLookup;

  const createChannel = useCallback(
    (supabase: SupabaseClient) =>
      supabase
        .channel("checkin-realtime")
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "checkin_log" }, (payload) => {
          const row = payload.new as {
            id: string;
            user_id: string;
            type: string | null;
            checked_in_at: string;
            notes: string | null;
          };

          const member = lookupRef.current.get(row.user_id);

          const newEntry: PresenceMember = {
            checkinId: row.id,
            userId: row.user_id,
            name: member?.name ?? "Unknown",
            email: member?.email ?? "",
            type: (row.type as CheckinType) ?? null,
            checkedInAt: row.checked_in_at,
            notes: row.notes,
          };

          setPresence((prev) => {
            // Avoid duplicates (e.g., from optimistic + realtime both firing)
            if (prev.some((p) => p.checkinId === newEntry.checkinId)) return prev;
            return [newEntry, ...prev];
          });
        })
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "checkin_log" }, (payload) => {
          const row = payload.new as {
            id: string;
            checked_out_at: string | null;
          };

          // If checked_out_at was set, remove from presence
          if (row.checked_out_at) {
            setPresence((prev) => prev.filter((p) => p.checkinId !== row.id));
          }
        }),
    [],
  );

  useRealtimeChannel({
    name: "checkin-realtime",
    createChannel,
  });

  function addCheckin(entry: PresenceMember) {
    setPresence((prev) => {
      if (prev.some((p) => p.checkinId === entry.checkinId)) return prev;
      return [entry, ...prev];
    });
  }

  function removeCheckin(checkinId: string) {
    setPresence((prev) => prev.filter((p) => p.checkinId !== checkinId));
  }

  return { presence, addCheckin, removeCheckin };
}
