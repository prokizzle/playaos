"use server";
import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

function invalidateYears() {
  invalidate.bookkeepingActiveYear();
  invalidate.bookkeepingArchive();
}
export async function closeYear(year: number) {
  return withErrorHandling(
    async () => {
      await (await requirePlayaosAdmin()).bookkeeping.adminOperation({ action: "close", year });
      invalidateYears();
    },
    { action: "closeYear" },
  );
}
export async function startPlanningNextYear(year: number) {
  return withErrorHandling(
    async () => {
      await (await requirePlayaosAdmin()).bookkeeping.adminOperation({ action: "rollover", year });
      invalidateYears();
    },
    { action: "startPlanningNextYear" },
  );
}
export async function saveLessonsLearned(year: number, text: string) {
  return withErrorHandling(
    async () => {
      await (await requirePlayaosAdmin()).bookkeeping.adminOperation({ action: "lessons", year, text });
      invalidateYears();
    },
    { action: "saveLessonsLearned" },
  );
}
