"use client";

import { useEffect, useState } from "react";

import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/client";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

/**
 * Subscribe to Supabase Realtime for a dues_payments INSERT matching the current user.
 * Returns `true` once a payment row appears — used to swap the wizard for a success screen.
 */
export function usePaymentSuccess(userId: string, year: number) {
  const [paid, setPaid] = useState(false);

  useEffect(() => {
    // In Storyblok Visual Editor preview (and any other non-auth contexts), userId
    // can be a sentinel like "preview" instead of a real UUID. Using that value in
    // a Realtime filter against a uuid column causes Postgres 22P02 errors.
    //
    // Guard here so we only subscribe when we have a real Supabase user ID.
    if (!isValidUuid(userId)) {
      return;
    }

    const supabase = createClient();

    const channel = supabase
      .channel(`dues-paid-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "dues_payments",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new as { year: number | null };
          if (row.year === year) {
            setPaid(true);
          }
        },
      )
      .subscribe((status, err) => {
        if (err) {
          logError(err, { action: "usePaymentSuccess.subscribe", extra: { status, userId } });
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, year]);

  return paid;
}
