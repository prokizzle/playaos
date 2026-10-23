"use server";

import { invalidate } from "@/lib/cache";
import {
  assertValidCampYearTransition,
  type CampYearStatus,
  describeCampYearTransitionError,
  requires,
} from "@/lib/contracts";
import { ActionError, NotFoundError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth, unwrapMutation } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { requireAdminProfile } from "@/lib/queries/profiles";
import { createServiceClient } from "@/lib/supabase/server";

async function getYearStatus(supabase: ReturnType<typeof createServiceClient>, year: number) {
  const { data, error } = await supabase.from("camp_years").select("status").eq("year", year).single();
  if (error || !data) throw new NotFoundError(`Camp year ${year}`);
  return data.status;
}

export async function closeYear(year: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Legacy bookkeeping writes");
      const user = await requireAuth();
      const supabase = createServiceClient();
      await requireAdminProfile(supabase, user.id);
      const status = await getYearStatus(supabase, year);

      try {
        assertValidCampYearTransition(status as CampYearStatus, "finalized");
      } catch {
        throw new ActionError(
          describeCampYearTransitionError(status as CampYearStatus, "finalized", year),
          "VALIDATION",
        );
      }

      unwrapMutation(
        await supabase
          .from("camp_years")
          .update({ status: "finalized", finalized_at: new Date().toISOString() })
          .eq("year", year),
      );

      invalidate.bookkeepingActiveYear();
      invalidate.bookkeepingArchive();
    },
    { action: "closeYear", extra: { year } },
  );
}

export async function startPlanningNextYear(currentYear: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Legacy bookkeeping writes");
      const user = await requireAuth();
      const supabase = createServiceClient();
      await requireAdminProfile(supabase, user.id);
      const status = await getYearStatus(supabase, currentYear);
      const nextYear = currentYear + 1;

      requires(
        (status as CampYearStatus) === "finalized",
        describeCampYearTransitionError(status as CampYearStatus, "planning", currentYear),
      );

      const { data: existingYear, error: existingYearError } = await supabase
        .from("camp_years")
        .select("year")
        .eq("year", nextYear)
        .maybeSingle();
      if (existingYearError) {
        throw new ActionError(existingYearError.message, "DATABASE");
      }
      if (existingYear) {
        throw new ActionError(
          `Year ${nextYear} already exists. Use Year Archive or Active Year to continue planning.`,
          "CONFLICT",
        );
      }

      const { error } = await supabase.rpc("rollover_year", {
        from_year: currentYear,
        to_year: nextYear,
      });

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.bookkeepingActiveYear();
      invalidate.bookkeepingArchive();
    },
    { action: "startPlanningNextYear", extra: { currentYear } },
  );
}

export async function saveLessonsLearned(year: number, text: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Legacy bookkeeping writes");
      const user = await requireAuth();
      const supabase = createServiceClient();
      await requireAdminProfile(supabase, user.id);
      unwrapMutation(await supabase.from("camp_years").update({ lessons_learned: text }).eq("year", year));
      invalidate.bookkeepingActiveYear();
      invalidate.bookkeepingArchive();
    },
    { action: "saveLessonsLearned", extra: { year } },
  );
}
