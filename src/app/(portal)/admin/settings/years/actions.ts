"use server";

import { invalidate } from "@/lib/cache";
import { assertValidCampYearTransition, type CampYearStatus, requires } from "@/lib/contracts";
import { NotFoundError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth, unwrapMutation } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { createServiceClient } from "@/lib/supabase/server";

async function getYearStatus(supabase: ReturnType<typeof createServiceClient>, year: number) {
  const { data, error } = await supabase.from("camp_years").select("status").eq("year", year).single();
  if (error || !data) throw new NotFoundError(`Camp year ${year}`);
  return data.status;
}

export async function finalizeYear(year: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const status = await getYearStatus(supabase, year);

      // Contract: validate transition to finalized
      assertValidCampYearTransition(status as CampYearStatus, "finalized");

      unwrapMutation(
        await supabase
          .from("camp_years")
          .update({ status: "finalized", finalized_at: new Date().toISOString() })
          .eq("year", year),
      );

      invalidate.settingsYears();
    },
    { action: "finalizeYear", extra: { year } },
  );
}

export async function beginNewYear(currentYear: number): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const status = await getYearStatus(supabase, currentYear);

      // Contract: rollover requires the source year to be finalized
      requires(
        (status as CampYearStatus) === "finalized",
        `Camp year ${currentYear} must be finalized before starting a new year`,
      );

      // Cast needed: rollover_year is not yet in generated types (migration 00119)
      type RpcFn = (fn: string, params: Record<string, number>) => Promise<{ error: { message: string } | null }>;
      const { error } = await (supabase.rpc as unknown as RpcFn)("rollover_year", {
        from_year: currentYear,
        to_year: currentYear + 1,
      });

      if (error) {
        throw new Error(error.message);
      }

      invalidate.settingsYears();
    },
    { action: "beginNewYear", extra: { currentYear } },
  );
}

export async function saveLessonsLearned(year: number, text: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      unwrapMutation(await supabase.from("camp_years").update({ lessons_learned: text }).eq("year", year));

      invalidate.settingsYears();
    },
    { action: "saveLessonsLearned", extra: { year } },
  );
}
