import type { NextRequest } from "next/server";

import type { z } from "zod";

import { authApiCorsHeaders, getClientIp, oauthJsonResponse, readJsonBody } from "./auth-api-http";
import { type ClientLookupResult, lookupClient } from "./oauth-client";
import { checkAuthApiRateLimit } from "./rate-limit";

export const AUTH_API_POST_CORS_OPTIONS = {
  methods: "POST, OPTIONS",
  allowHeaders: "Content-Type",
} as const;

export type AuthApiCorsOptions = typeof AUTH_API_POST_CORS_OPTIONS;

export function authApiOptionsResponse(
  request: NextRequest,
  corsOptions: AuthApiCorsOptions = AUTH_API_POST_CORS_OPTIONS,
): Response {
  return new Response(null, { status: 204, headers: authApiCorsHeaders(request, corsOptions) });
}

export function authApiPostCors(
  request: NextRequest,
  corsOptions: AuthApiCorsOptions = AUTH_API_POST_CORS_OPTIONS,
): Record<string, string> {
  return authApiCorsHeaders(request, corsOptions);
}

type ClientOk = Extract<ClientLookupResult, { ok: true }>;

export async function parseAuthApiPost<T extends { client_id: string }>(
  request: NextRequest,
  schema: z.ZodType<T>,
  corsOptions: AuthApiCorsOptions = AUTH_API_POST_CORS_OPTIONS,
): Promise<{ ok: true; data: T; cors: Record<string, string>; ip: string } | { ok: false; response: Response }> {
  const cors = authApiPostCors(request, corsOptions);

  const body = await readJsonBody(request);
  if (!body.ok) {
    return { ok: false, response: oauthJsonResponse({ error: "Invalid JSON" }, 400, cors) };
  }

  const parsed = schema.safeParse(body.value);
  if (!parsed.success) {
    return {
      ok: false,
      response: oauthJsonResponse({ error: parsed.error.issues[0]?.message ?? "Invalid body" }, 400, cors),
    };
  }

  const ip = getClientIp(request);
  if (!checkAuthApiRateLimit(parsed.data.client_id, ip)) {
    return { ok: false, response: oauthJsonResponse({ error: "rate_limit_exceeded" }, 429, cors) };
  }

  return { ok: true, data: parsed.data, cors, ip };
}

export async function lookupAuthApiClient(
  clientId: string,
  clientSecret: string | undefined,
  cors: Record<string, string>,
): Promise<{ ok: true; client: ClientOk } | { ok: false; response: Response }> {
  const client = await lookupClient(clientId, clientSecret);
  if (!client.ok) {
    return { ok: false, response: oauthJsonResponse({ error: "invalid_client" }, 401, cors) };
  }
  return { ok: true, client };
}
