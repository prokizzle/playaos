import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { getPlayaos } from "@/lib/playaos/client";
import { globalBackend } from "@/lib/playaos/flag";
import { photoApiError } from "@/lib/playaos/photo-api-error";

const createPhotoExportJobSchema = z.object({
  role: z.enum(["all", "admin", "member", "super_admin"]).nullable().optional(),
  status: z.enum(["all", "active", "inactive"]).nullable().optional(),
  attending: z.enum(["true", "all"]).nullable().optional(),
  q: z.string().nullable().optional(),
});

async function parseOptionalJsonBody(request: NextRequest): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) return {};
  return JSON.parse(text);
}

export async function POST(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, true, true) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const domains = playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "");

    let body: unknown;
    try {
      body = await parseOptionalJsonBody(request);
    } catch {
      return apiError("Malformed JSON body", 400);
    }

    const parsed = createPhotoExportJobSchema.safeParse(body);
    if (!parsed.success) return apiError(parsed.error.issues[0].message, 400);

    const filters: import("@/lib/playaos/domains/photo-exports").PhotoExportFilters = {
      role: parsed.data.role || "all",
      status: parsed.data.status || "all",
      attending: parsed.data.attending === "all" ? "all" : "true",
      q: parsed.data.q?.trim() || "",
    };

    return apiSuccess(await domains.photos.createExport(filters, user.id), 202);
  } catch (err) {
    const handled = photoApiError(err);
    if (handled) return handled;
    logError(err, { action: "POST /api/admin/members/photos/jobs" });
    return apiError("Failed to create photo export job", 500);
  }
}
