import { ApiClientError } from "@playaos/api-client";

import { apiError, apiSuccess } from "@/lib/api/auth";
import { AuthError } from "@/lib/errors/errors";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosMember } from "@/lib/playaos/request";

/** Web cookie endpoint. The server pins recipients to the verified session. */
export async function GET() {
  if (globalBackend() !== "playaos") return apiError("Not found", 404);
  try {
    const { member, domains } = await requirePlayaosMember();
    return apiSuccess(await domains.communications.listInbox(member.id));
  } catch (error) {
    if (error instanceof AuthError) return apiError("Unauthorized", 401);
    if (error instanceof ApiClientError) return apiError(error.message, error.status, error);
    return apiError("Failed to refresh notifications", 500);
  }
}
