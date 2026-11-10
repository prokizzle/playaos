import { ApiClientError } from "@playaos/api-client";

import { apiError } from "@/lib/api/auth";
import { AuthError } from "@/lib/errors/errors";

import { apiClientErrorResponse } from "./api-client-error-response";

/** Cookie access is deliberately limited to explicitly opted-in browser adapters. */
export async function authenticatePlayaosApi(
  request: Request,
  admin = false,
  browserSession = false,
  access: "member" | "account" = "member",
) {
  try {
    const identity = await import("./request");
    const hasAuthorization = request.headers.has("authorization");
    if (!hasAuthorization && browserSession && !["GET", "HEAD"].includes(request.method)) {
      if (request.headers.get("origin") !== new URL(request.url).origin) return apiError("Forbidden origin", 403);
    }
    const auth =
      !hasAuthorization && browserSession
        ? await identity.requirePlayaosMember()
        : await identity.getPlayaosBearerMember(request);
    if (!auth) return apiError("Unauthorized", 401);
    if (admin && auth.member.role !== "admin" && auth.member.role !== "super_admin") {
      return apiError("Admin access required", 403);
    }
    if (
      access === "member" &&
      auth.member.role !== "member" &&
      auth.member.role !== "admin" &&
      auth.member.role !== "super_admin"
    ) {
      return apiError("Member access required", 403);
    }
    return auth;
  } catch (error) {
    if (error instanceof AuthError) return apiError("Unauthorized", 401);
    if (error instanceof ApiClientError) return apiClientErrorResponse(error);
    return apiError("Failed to authenticate member", 500);
  }
}
