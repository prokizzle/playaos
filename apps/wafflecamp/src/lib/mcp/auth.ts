import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@supabase/supabase-js";

import { logError } from "@/lib/errors/logger";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { getSupabasePublishableKey, getSupabaseServiceRoleKey, getSupabaseUrl } from "@/lib/supabase/env";
import type { Database } from "@/types/database";

export interface McpAuthUser {
  id: string;
  email: string | null;
}

export interface McpAuthContext {
  user: McpAuthUser;
  supabase: SupabaseClient<Database>;
}

/**
 * Every MCP tool reaches the legacy database through one of these factories.
 * Waffles' MCP server is hidden under PlayaOS (ADR-103 D6); `/api/mcp` already
 * 404s there, and these refuse as a second line.
 */
const MCP_FEATURE = "Waffles MCP server";

export function createUserSupabaseClient(token: string): SupabaseClient<Database> {
  assertLegacyBackend(MCP_FEATURE);
  return createClient<Database>(getSupabaseUrl(), getSupabasePublishableKey(), {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function createAnonSupabaseClient(): SupabaseClient<Database> {
  assertLegacyBackend(MCP_FEATURE);
  return createClient<Database>(getSupabaseUrl(), getSupabasePublishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Service-role Supabase client for noauth MCP tools that intentionally read public
 * catalog data (e.g. packing_list_items). RLS on those tables requires `auth.uid()`,
 * which is null for anon callers, so an anon client returns zero rows. Service role
 * bypasses RLS — use this only for read-only public-catalog queries, never for
 * member data.
 */
export function createServiceSupabaseClient(): SupabaseClient<Database> {
  assertLegacyBackend(MCP_FEATURE);
  const key = getSupabaseServiceRoleKey();
  if (!key) {
    // Log the precise env-var names server-side for debugging, but throw a
    // sanitized message so an uncaught exception doesn't leak configuration
    // details if the MCP layer ever surfaces it to the client.
    logError(new Error("SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) is required for service-role MCP clients"), {
      action: "createServiceSupabaseClient",
      extra: { source: "mcp" },
    });
    throw new Error("Service role credentials not configured");
  }
  return createClient<Database>(getSupabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function verifyToken(_req: Request, bearerToken?: string): Promise<AuthInfo | undefined> {
  if (!bearerToken) return undefined;

  const supabase = createUserSupabaseClient(bearerToken);
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(bearerToken);

  if (error || !user) return undefined;

  return {
    token: bearerToken,
    clientId: "supabase",
    scopes: [],
    extra: {
      userId: user.id,
      email: user.email ?? null,
    },
  };
}

export function getAuthContext(authInfo: AuthInfo | undefined): McpAuthContext {
  const userId = authInfo?.extra?.userId;
  const token = authInfo?.token;
  const email = authInfo?.extra?.email;
  if (typeof userId !== "string" || typeof token !== "string") {
    throw new Error("Missing auth context");
  }
  return {
    user: { id: userId, email: typeof email === "string" ? email : null },
    supabase: createUserSupabaseClient(token),
  };
}
