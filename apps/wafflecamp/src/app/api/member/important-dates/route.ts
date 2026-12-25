import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";

export async function GET(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, false, false);
    if (auth instanceof Response) return auth;
    try {
      const year = await auth.domains.mobileImportantDates.getActiveYear();
      const dates = await auth.domains.mobileImportantDates.list({ year });
      return apiSuccess({ year, dates });
    } catch (error) {
      if (error instanceof ApiClientError) return apiError(error.message, error.status, error);
      logError(error, { action: "member/important-dates" });
      return apiError("Failed to fetch camp dates", 500);
    }
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error ?? "Unauthorized", 401);
  try {
    const year = new Date().getFullYear();
    const result = await supabase
      .from("important_dates")
      .select("id,title,description,date,end_date,category")
      .eq("year", year)
      .eq("is_visible", true)
      .order("date");
    if (result.error) throw result.error;
    return apiSuccess({
      year,
      dates: (result.data ?? []).map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        date: row.date,
        endDate: row.end_date,
        category: row.category,
      })),
    });
  } catch (error) {
    logError(error, { action: "member/important-dates" });
    return apiError("Failed to fetch camp dates", 500);
  }
}
