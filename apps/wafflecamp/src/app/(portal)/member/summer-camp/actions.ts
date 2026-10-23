"use server";

import { z } from "zod";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { ActionError, NotFoundError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { createClient } from "@/lib/supabase/server";

export async function submitRSVP(eventId: string, formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        const { domains } = await requirePlayaosMember();
        let nights: unknown;
        try {
          nights = JSON.parse(String(formData.get("nights_attending")));
        } catch {
          throw new ActionError("Invalid nights_attending format", "VALIDATION");
        }
        const parsed = z.array(z.string().date()).safeParse(nights);
        if (!parsed.success) throw new ActionError("Invalid nights_attending format", "VALIDATION");
        await domains.summerCamp.submit(eventId, {
          nightsAttending: parsed.data,
          isDayTripOnly: formData.get("is_day_trip_only") === "true",
          dietaryRestrictions: String(formData.get("dietary_restrictions") ?? "") || null,
          notes: String(formData.get("notes") ?? "") || null,
        });
        invalidate.memberSummerCamp();
        return;
      }
      const user = await requireAuth();
      const supabase = await createClient();

      let nightsAttending: string[];
      try {
        nightsAttending = JSON.parse(formData.get("nights_attending") as string) as string[];
      } catch {
        throw new ActionError("Invalid nights_attending format", "VALIDATION");
      }
      const isDayTripOnly = formData.get("is_day_trip_only") === "true";
      const dietaryRestrictions = formData.get("dietary_restrictions") as string;
      const notes = formData.get("notes") as string;

      const data = {
        user_id: user.id,
        event_id: eventId,
        status: "confirmed",
        nights_attending: nightsAttending,
        is_day_trip_only: isDayTripOnly,
        dietary_restrictions: dietaryRestrictions || null,
        notes: notes || null,
        owes_food: true,
        updated_at: new Date().toISOString(),
      } as Record<string, unknown>;

      // Check if RSVP exists
      const { data: existing } = await supabase
        .from("summer_camp_rsvps")
        .select("id")
        .eq("user_id", user.id)
        .eq("event_id", eventId)
        .single();

      let error: { message: string } | null = null;
      if (existing) {
        const result = await supabase
          .from("summer_camp_rsvps")
          .update(data as never)
          .eq("id", existing.id);
        error = result.error;
      } else {
        const result = await supabase.from("summer_camp_rsvps").insert(data as never);
        error = result.error;
      }

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.memberSummerCamp();
      identifyFromDb(user.id);
      track(user.id, EVENTS.SUMMER_CAMP_RSVP_SUBMITTED, { eventId });
    },
    { action: "submitRSVP" },
  );
}

export async function cancelRSVP(rsvpId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        const { domains } = await requirePlayaosMember();
        await domains.summerCamp.cancel(rsvpId);
        invalidate.memberSummerCamp();
        return;
      }
      await requireAuth();
      const supabase = await createClient();

      // Fetch user_id before updating so we can sync contact properties
      const { data: rsvp, error: fetchError } = await supabase
        .from("summer_camp_rsvps")
        .select("user_id")
        .eq("id", rsvpId)
        .single();

      if (fetchError || !rsvp) {
        throw new NotFoundError("RSVP");
      }

      const { error } = await supabase
        .from("summer_camp_rsvps")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("id", rsvpId);

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.memberSummerCamp();
      identifyFromDb(rsvp.user_id);
    },
    { action: "cancelRSVP" },
  );
}
