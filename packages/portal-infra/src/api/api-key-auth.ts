import type { NextRequest } from "next/server";

import { type ApiKeyScope, InsufficientScopeError, InvalidApiKeyError, validateApiKey } from "@playa-os/db";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { getApiKeyBearer } from "./auth-headers";
import type { ApiKeyAuthResult } from "./auth-types";

export async function authenticateApiKeyRequest(
  request: NextRequest,
  requiredScope: ApiKeyScope,
): Promise<ApiKeyAuthResult> {
  const rawKey = getApiKeyBearer(request.headers);
  if (!rawKey) {
    return { ctx: null, error: "Missing or invalid authorization header", status: 401 };
  }
  try {
    const ctx = await validateApiKey(rawKey);
    if (!ctx.scopes.includes(requiredScope)) throw new InsufficientScopeError(requiredScope);
    return { ctx, error: null };
  } catch (err) {
    if (err instanceof InvalidApiKeyError) return { ctx: null, error: err.message, status: 401 };
    if (err instanceof InsufficientScopeError) return { ctx: null, error: err.message, status: 403 };
    logError(err, { action: "authenticateApiKeyRequest" });
    return { ctx: null, error: "Authentication error", status: 500 };
  }
}
