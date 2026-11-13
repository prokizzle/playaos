"use server";

import { z } from "zod";

import { invalidate } from "@/lib/cache";
import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { BIKE_TYPES } from "@/lib/queries/bike-interest";
import { upsertCampYear } from "@/lib/queries/camp-years";
import { createClient } from "@/lib/supabase/server";

import { type BikeInterestScope, bikeInterestScopeSchema, isEventBikeScope, isYearBikeScope } from "./scope";

const bikeInterestSchema = z
  .object({
    wants_bike_rental: z.boolean(),
    bike_type_preference: z.enum(BIKE_TYPES).optional(),
  })
  .refine((d) => !(d.wants_bike_rental === true && !d.bike_type_preference), {
    message: "Pick ebike or pedal when you want a bike rental",
    path: ["bike_type_preference"],
  })
  .refine((d) => !(d.wants_bike_rental === false && d.bike_type_preference), {
    message: "Clear the bike type when you don't want a bike rental",
    path: ["bike_type_preference"],
  });

export type BikeInterestInput = z.infer<typeof bikeInterestSchema>;

/** `year` is null when the answer was saved to an event (the API resolves that event's year). */
export async function submitBikeInterest(
  input: BikeInterestInput,
  scope: BikeInterestScope = {},
): Promise<Result<{ year: number | null }>> {
  return withErrorHandling(
    async () => {
      const parsed = bikeInterestSchema.safeParse(input);
      if (!parsed.success) {
        throw new ActionError(parsed.error.issues[0]?.message ?? "Invalid input", "VALIDATION");
      }
      const parsedScope = bikeInterestScopeSchema.safeParse(scope);
      if (!parsedScope.success) throw new ActionError("Invalid bike interest scope", "VALIDATION");

      if (globalBackend() === "playaos") {
        const { domains, member } = await requirePlayaosMember();
        const target = parsedScope.data;
        // The link's or shell's scope unchanged; the configured year only when it names none (r4560678056).
        const where: { eventId: string; year?: number } | { year: number } =
          isEventBikeScope(target) || isYearBikeScope(target)
            ? target
            : { year: await domains.importantDates.getActiveYear() };
        await domains.members.patchSelfProfile(member.id, {
          ...where,
          campYear: {
            wantsBikeRental: parsed.data.wants_bike_rental,
            bikeTypePreference: parsed.data.wants_bike_rental ? parsed.data.bike_type_preference : null,
          },
        });
        invalidate.bikeInterest();
        return { year: "eventId" in where ? null : where.year };
      }
      const year = new Date().getFullYear();
      const user = await requireAuth();
      const supabase = await createClient();

      const { error } = await upsertCampYear(supabase, user.id, year, {
        wants_bike_rental: parsed.data.wants_bike_rental,
        bike_type_preference: parsed.data.wants_bike_rental ? parsed.data.bike_type_preference : null,
      });
      if (error) {
        logError(new Error(error.message), {
          action: "submitBikeInterest.upsert",
          userId: user.id,
          extra: { year, code: (error as { code?: string }).code },
        });
        throw new ActionError("Couldn't save your bike preference. Please try again.", "DATABASE");
      }

      invalidate.bikeInterest();
      return { year };
    },
    { action: "submitBikeInterest" },
  );
}
