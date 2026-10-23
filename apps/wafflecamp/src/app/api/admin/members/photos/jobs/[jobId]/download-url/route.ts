import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { getPlayaos } from "@/lib/playaos/client";
import { globalBackend } from "@/lib/playaos/flag";
import { photoApiError } from "@/lib/playaos/photo-api-error";

const jobIdSchema = z.string().uuid();

export async function GET(request: NextRequest, { params }: { params: Promise<{ jobId: string }> }) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, true, true) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const domains = playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "");

    const { jobId } = await params;
    const parsedJobId = jobIdSchema.safeParse(jobId);
    if (!parsedJobId.success) return apiError("Invalid job ID format", 400);

    const response = apiSuccess(await domains.photos.downloadExportUrl(parsedJobId.data, user.id));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (err) {
    const handled = photoApiError(err);
    if (handled) return handled;
    logError(err, { action: "GET /api/admin/members/photos/jobs/[jobId]/download-url" });
    return apiError("Failed to prepare photo export download", 500);
  }
}
