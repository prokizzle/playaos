import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { encodeRFC5987ValueChars } from "@/lib/admin/photo-export-download";
import { apiError, getAuthenticatedUser } from "@/lib/api/auth";
import { ActionError } from "@/lib/errors/errors";
import { logError } from "@/lib/errors/logger";
import { getPlayaos } from "@/lib/playaos";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";

const memberIdSchema = z.string().uuid();

export async function GET(request: NextRequest, { params }: { params: Promise<{ memberId: string }> }) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, true, true) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const { memberId } = await params;
    const parsedMemberId = memberIdSchema.safeParse(memberId);
    if (!parsedMemberId.success) return apiError("Invalid member ID format", 400);

    const token = request.headers.get("authorization")?.substring(7) ?? "";
    const { photo, fileName: filename } = await (playaosAuth?.domains ?? getPlayaos(token)).photos.download(
      parsedMemberId.data,
      user.id,
    );

    return new NextResponse(photo.stream(), {
      headers: {
        "Content-Type": photo.type || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeRFC5987ValueChars(
          filename,
        )}`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    if (err instanceof ApiClientError) return apiError(err.message, err.status, err);
    if (err instanceof ActionError && err.code === "FORBIDDEN") return apiError(err.message, 403);
    if (err instanceof ActionError && err.code === "NOT_FOUND") return apiError(err.message, 404);
    logError(err, { action: "GET /api/admin/members/photos/[memberId]" });
    return apiError("Failed to download profile photo", 500);
  }
}
