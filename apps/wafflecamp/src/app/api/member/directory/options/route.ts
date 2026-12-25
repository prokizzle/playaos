import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { readMobileDirectoryOptions } from "@/lib/playaos/domains/mobile-directory-options";
import { globalBackend } from "@/lib/playaos/flag";
import { createServiceClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, false);
    if (auth instanceof Response) return auth;
    try {
      return apiSuccess(await readMobileDirectoryOptions(request.headers.get("authorization")?.slice(7).trim() ?? ""));
    } catch (error) {
      if (error instanceof ApiClientError) return apiError(error.message, error.status, error);
      logError(error, { action: "member/directory/options" });
      return apiError("Failed to fetch directory options", 500);
    }
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);
  try {
    const year = new Date().getFullYear();
    // shelters_read is owner-only; restrict this privileged join to the authenticated member and year.
    const serviceClient = createServiceClient();
    const [assignment, types] = await Promise.all([
      serviceClient
        .from("shelter_assignments")
        .select("shelter_id, shelters!inner(year)")
        .eq("user_id", user.id)
        .eq("status", "confirmed")
        .eq("shelters.year", year)
        .order("id")
        .limit(1)
        .maybeSingle(),
      supabase.from("shift_types").select("id, name").order("name"),
    ]);
    if (assignment.error) throw assignment.error;
    if (types.error) throw types.error;
    return apiSuccess({ year, myShelterId: assignment.data?.shelter_id ?? null, shiftTypes: types.data ?? [] });
  } catch (error) {
    logError(error, { action: "member/directory/options" });
    return apiError("Failed to fetch directory options", 500);
  }
}
