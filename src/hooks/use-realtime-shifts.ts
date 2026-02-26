"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { SupabaseClient } from "@supabase/supabase-js";

import { useRealtimeChannel } from "./use-realtime-channel";

interface ShiftSignup {
  id: string;
  user_id?: string;
  member_name: string;
  status: string;
  role?: string;
  force_assigned?: boolean;
  dietary_restrictions?: string[] | null;
}

interface Shift {
  id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  max_slots: number;
  shift_type_name: string;
  signups: ShiftSignup[];
  notes?: string;
  is_published?: boolean;
}

interface UseRealtimeShiftsOptions {
  initialShifts: Shift[];
}

/**
 * Subscribes to shift_signups changes via Supabase Realtime.
 * Merges INSERT/DELETE/UPDATE events into local shift state
 * so the calendar, staffing matrix, and roster stay current
 * without router.refresh().
 */
export function useRealtimeShifts({ initialShifts }: UseRealtimeShiftsOptions) {
  const [shifts, setShifts] = useState<Shift[]>(initialShifts);
  const initialRef = useRef(initialShifts);

  // Sync when SSR data changes (e.g., after a server action that revalidates)
  useEffect(() => {
    if (initialShifts !== initialRef.current) {
      setShifts(initialShifts);
      initialRef.current = initialShifts;
    }
  }, [initialShifts]);

  const createChannel = useCallback(
    (supabase: SupabaseClient) =>
      supabase
        .channel("shifts-realtime")
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "shift_signups" }, async (payload) => {
          const row = payload.new as {
            id: string;
            shift_id: string;
            user_id: string;
            status: string | null;
            role: string | null;
            force_assigned: boolean | null;
          };

          // Fetch member name for the new signup
          const { data: profile } = await supabase
            .from("profiles")
            .select("name, dietary_restrictions")
            .eq("id", row.user_id)
            .single();

          const newSignup: ShiftSignup = {
            id: row.id,
            user_id: row.user_id,
            member_name: profile?.name ?? "Unknown",
            status: row.status ?? "signed_up",
            role: row.role ?? "volunteer",
            force_assigned: row.force_assigned ?? false,
            dietary_restrictions: profile?.dietary_restrictions ?? null,
          };

          setShifts((prev) =>
            prev.map((shift) => {
              if (shift.id !== row.shift_id) return shift;
              // Avoid duplicates
              if (shift.signups.some((s) => s.id === newSignup.id)) return shift;
              return { ...shift, signups: [...shift.signups, newSignup] };
            }),
          );
        })
        .on("postgres_changes", { event: "DELETE", schema: "public", table: "shift_signups" }, (payload) => {
          const row = payload.old as { id: string; shift_id: string };

          setShifts((prev) =>
            prev.map((shift) => {
              if (shift.id !== row.shift_id) return shift;
              const filtered = shift.signups.filter((s) => s.id !== row.id);
              if (filtered.length === shift.signups.length) return shift;
              return { ...shift, signups: filtered };
            }),
          );
        })
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "shift_signups" }, (payload) => {
          const row = payload.new as {
            id: string;
            shift_id: string;
            status: string | null;
            role: string | null;
            force_assigned: boolean | null;
          };

          setShifts((prev) =>
            prev.map((shift) => {
              if (shift.id !== row.shift_id) return shift;
              const updatedSignups = shift.signups.map((s) => {
                if (s.id !== row.id) return s;
                return {
                  ...s,
                  status: row.status ?? s.status,
                  role: row.role ?? s.role,
                  force_assigned: row.force_assigned ?? s.force_assigned,
                };
              });
              return { ...shift, signups: updatedSignups };
            }),
          );
        }),
    [],
  );

  useRealtimeChannel({
    name: "shifts-realtime",
    createChannel,
  });

  // Optimistic helpers for immediate UI feedback before Realtime fires
  function addSignup(shiftId: string, signup: ShiftSignup) {
    setShifts((prev) =>
      prev.map((shift) => {
        if (shift.id !== shiftId) return shift;
        if (shift.signups.some((s) => s.id === signup.id)) return shift;
        return { ...shift, signups: [...shift.signups, signup] };
      }),
    );
  }

  function removeSignup(signupId: string) {
    setShifts((prev) =>
      prev.map((shift) => {
        const filtered = shift.signups.filter((s) => s.id !== signupId);
        if (filtered.length === shift.signups.length) return shift;
        return { ...shift, signups: filtered };
      }),
    );
  }

  function updateSignup(signupId: string, updates: Partial<ShiftSignup>) {
    setShifts((prev) =>
      prev.map((shift) => ({
        ...shift,
        signups: shift.signups.map((s) => (s.id === signupId ? { ...s, ...updates } : s)),
      })),
    );
  }

  function updateShift(shiftId: string, updates: Partial<Omit<Shift, "signups">>) {
    setShifts((prev) => prev.map((shift) => (shift.id === shiftId ? { ...shift, ...updates } : shift)));
  }

  function removeShift(shiftId: string) {
    setShifts((prev) => prev.filter((s) => s.id !== shiftId));
  }

  return { shifts, addSignup, removeSignup, updateSignup, updateShift, removeShift };
}
