import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { z } from "zod";

import { encodeRFC5987ValueChars } from "@/lib/admin/photo-export-download";
import { apiError, getAuthenticatedUser } from "@/lib/api/auth";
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

    const { file, filename } = await domains.photos.downloadExport(parsedJobId.data, user.id);
    const escapedFilename = filename.replace(/"/g, '\\"');
    return new NextResponse(file.stream(), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${escapedFilename}"; filename*=UTF-8''${encodeRFC5987ValueChars(
          filename,
        )}`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    const handled = photoApiError(err);
    if (handled) return handled;
    logError(err, { action: "GET /api/admin/members/photos/jobs/[jobId]/download" });
    return apiError("Failed to download photo export", 500);
  }
}
