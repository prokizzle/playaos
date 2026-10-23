"use server";

import { invalidate } from "@/lib/cache";
import { getDustjunkieCatalog } from "@/lib/dustjunkie/bikes";
import { isStepThroughModel } from "@/lib/dustjunkie/format";
import {
  type CreateMyBikeReservationInput,
  type DustjunkieReservationRequest,
  myBikeReservationSchema,
  submitDustjunkieReservationRequest,
} from "@/lib/dustjunkie/reservation";
import { ActionError, ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import { resolveBackend } from "@/lib/playaos/flag";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { getProfileById, PROFILE_FIELDS } from "@/lib/queries/profiles";
import { createClient } from "@/lib/supabase/server";

// Members always request camp delivery — the only supported option.
const MEMBER_DELIVERY = "camp_delivery" as const;

/**
 * Member self-serve bike reservation request. Resolves the member's identity
 * from their session and the bike_type from the live catalog (not the client),
 * then submits a DustJunkie reservation request. DustJunkie retired hosted
 * checkout, so this no longer returns a payment URL — DustJunkie reviews the
 * request and contacts the member to confirm availability and finalize payment.
 * The member must have accepted DustJunkie's rental agreement + liability waiver
 * (enforced by the schema's `agreementConfirmed` literal). The first/last name
 * are persisted back when the profile was missing them.
 */
export async function createMyBikeReservation(
  input: CreateMyBikeReservationInput,
): Promise<Result<DustjunkieReservationRequest>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("bikes") === "playaos") {
        const { domains } = await requirePlayaosMember();
        const parsed = myBikeReservationSchema.safeParse(input);
        if (!parsed.success) throw new ValidationError("Please fill in the required details");
        const result = await domains.memberBikes.requestReservation(parsed.data);
        invalidate.memberProfile();
        invalidate.memberBikes();
        return result;
      }
      const user = await requireAuth();
      const supabase = await createClient();

      const parsed = myBikeReservationSchema.safeParse(input);
      if (!parsed.success) {
        const fields = Object.fromEntries(
          Object.entries(parsed.error.flatten().fieldErrors).map(([key, msgs]) => [key, msgs?.[0] ?? "Invalid"]),
        );
        throw new ValidationError("Please fill in the required details", fields);
      }

      const { data: profile } = await getProfileById(supabase, user.id, PROFILE_FIELDS.forEmail);
      const email = profile?.email ?? user.email;
      if (!email) {
        throw new ValidationError("Your account has no email address on file.");
      }

      // Backfill ONLY the missing name field(s) with what the member just
      // entered, so they aren't prompted next time and an existing value is never
      // overwritten. Best-effort — never block the reservation.
      const nameBackfill: { first_name?: string; last_name?: string } = {};
      if (!profile?.first_name?.trim()) nameBackfill.first_name = parsed.data.firstName;
      if (!profile?.last_name?.trim()) nameBackfill.last_name = parsed.data.lastName;
      if (Object.keys(nameBackfill).length > 0) {
        const { error: updateError } = await supabase.from("profiles").update(nameBackfill).eq("id", user.id);
        if (updateError) {
          logError(new Error(updateError.message), { action: "createMyBikeReservation.backfillName", userId: user.id });
        } else {
          invalidate.memberProfile();
          invalidate.memberBikes();
        }
      }

      // Authoritative bike_type from the live catalog, not the client. Wrap the
      // vendor fetch so a network/parse error surfaces a friendly message.
      let catalog: Awaited<ReturnType<typeof getDustjunkieCatalog>>;
      try {
        catalog = await getDustjunkieCatalog();
      } catch (err) {
        logError(err, { action: "createMyBikeReservation.catalog" });
        throw new ActionError("Couldn't load the bike catalog right now. Try again.", "UNKNOWN");
      }
      const item = catalog.find((c) => c.model === parsed.data.model);
      if (!item) {
        throw new ValidationError("That bike is no longer available to book", { model: "Unavailable" });
      }
      if (item.ready <= 0) {
        throw new ValidationError("That bike is sold out", { model: "Sold out" });
      }

      try {
        return await submitDustjunkieReservationRequest({
          email,
          firstName: parsed.data.firstName,
          lastName: parsed.data.lastName,
          phone: parsed.data.phone,
          billing: {
            street: parsed.data.billingStreet,
            city: parsed.data.billingCity,
            state: parsed.data.billingState,
            postalCode: parsed.data.billingPostalCode,
            country: parsed.data.billingCountry,
          },
          bikeType: item.bikeType,
          displayName: item.model,
          delivery: MEMBER_DELIVERY,
          framePreference: isStepThroughModel(item.model) ? "step-through" : "standard",
          agreementConfirmed: parsed.data.agreementConfirmed,
        });
      } catch (err) {
        logError(err, { action: "createMyBikeReservation.dustjunkie", extra: { model: item.model } });
        const message =
          err instanceof Error && err.message.includes("unexpected reservation response")
            ? "DustJunkie returned an unexpected response. Try again in a moment."
            : "Couldn't reach DustJunkie to submit your reservation request. Try again.";
        throw new ActionError(message, "UNKNOWN");
      }
    },
    { action: "createMyBikeReservation" },
  );
}
