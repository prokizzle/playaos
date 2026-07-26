import "server-only";

import { dbAdmin, oauthClients } from "@playa-os/db";
import bcrypt from "bcryptjs";

import { getSupabaseUrl } from "./env";

/**
 * `mcp_personal` is the org-less gift-layer MCP client (PLA-961 / ADR-055 Slice 1):
 * secret-less like `public`, but may carry a null `orgId`. Every other client
 * type is org-scoped.
 */
export type OAuthClientType = "public" | "confidential" | "mcp_personal";

export interface ProvisionSupabaseOAuthClientInput {
  orgId: string | null;
  label: string;
  clientType: OAuthClientType;
  redirectUris: string[];
  requiresShortSession: boolean;
  clientSecretRef?: string | null;
}

export interface ProvisionedOAuthClient {
  id: string;
  clientId: string;
  supabaseClientId: string | null;
  clientSecret: string | null;
  clientSecretRef: string | null;
  name: string;
  type: OAuthClientType;
  redirectUris: string[];
  requiresShortSession: boolean;
  createdAt: string | null;
}

export interface ProvisionSupabaseOAuthClientResult {
  client: ProvisionedOAuthClient;
}

interface SupabaseOAuthClientResponse {
  client_id?: string;
  client_secret?: string;
  client_name?: string;
  redirect_uris?: string[];
}

function getSupabaseSecretKey(): string {
  const value = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!value) throw new Error("SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY is required");
  return value;
}

function tokenEndpointAuthMethod(clientType: OAuthClientType): "none" | "client_secret_post" {
  // Only confidential clients authenticate with a secret; public + mcp_personal are secret-less.
  return clientType === "confidential" ? "client_secret_post" : "none";
}

export async function createSupabaseOAuthClient(params: {
  label: string;
  clientType: OAuthClientType;
  redirectUris: string[];
}): Promise<SupabaseOAuthClientResponse> {
  const secretKey = getSupabaseSecretKey();
  const response = await fetch(`${getSupabaseUrl()}/auth/v1/admin/oauth/clients`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      apikey: secretKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_name: params.label,
      redirect_uris: params.redirectUris,
      token_endpoint_auth_method: tokenEndpointAuthMethod(params.clientType),
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Supabase OAuth client creation failed (${response.status}): ${detail}`);
  }

  return response.json() as Promise<SupabaseOAuthClientResponse>;
}

export async function deleteSupabaseOAuthClient(clientId: string): Promise<void> {
  const secretKey = getSupabaseSecretKey();
  const response = await fetch(`${getSupabaseUrl()}/auth/v1/admin/oauth/clients/${encodeURIComponent(clientId)}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      apikey: secretKey,
    },
  });

  if (!response.ok && response.status !== 404) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Supabase OAuth client cleanup failed (${response.status}): ${detail}`);
  }
}

export async function provisionSupabaseOAuthClient(
  input: ProvisionSupabaseOAuthClientInput,
): Promise<ProvisionSupabaseOAuthClientResult> {
  if (input.clientType === "confidential" && !input.clientSecretRef) {
    throw new Error("clientSecretRef is required for confidential OAuth clients");
  }
  if (input.clientType !== "confidential" && input.clientSecretRef) {
    throw new Error("clientSecretRef is only valid for confidential OAuth clients");
  }
  // Bind org-nullness to the client kind exactly: personal MCP clients are
  // org-less; every other kind is org-scoped.
  if (input.clientType !== "mcp_personal" && input.orgId == null) {
    throw new Error("orgId is required for public and confidential OAuth clients");
  }
  if (input.clientType === "mcp_personal" && input.orgId != null) {
    throw new Error("mcp_personal OAuth clients must be org-less (orgId must be null)");
  }

  const supabaseClient = await createSupabaseOAuthClient({
    label: input.label,
    clientType: input.clientType,
    redirectUris: input.redirectUris,
  });
  if (!supabaseClient.client_id) {
    throw new Error("Supabase OAuth client creation response did not include client_id");
  }
  let clientSecretHash: string | null = null;
  if (input.clientType === "confidential") {
    const rawClientSecret = supabaseClient.client_secret;
    if (!rawClientSecret) {
      await deleteSupabaseOAuthClient(supabaseClient.client_id);
      throw new Error("Supabase OAuth client creation response did not include client_secret");
    }
    try {
      clientSecretHash = await bcrypt.hash(rawClientSecret, 12);
    } catch (err) {
      await deleteSupabaseOAuthClient(supabaseClient.client_id).catch(() => undefined);
      throw err;
    }
  }

  let inserted: (Omit<ProvisionedOAuthClient, "clientSecret" | "type"> & { type: string }) | undefined;
  try {
    [inserted] = await dbAdmin
      .insert(oauthClients)
      .values({
        orgId: input.orgId,
        clientId: supabaseClient.client_id,
        supabaseClientId: supabaseClient.client_id,
        clientSecretHash,
        clientSecretRef: input.clientSecretRef ?? null,
        type: input.clientType,
        redirectUris: supabaseClient.redirect_uris ?? input.redirectUris,
        name: supabaseClient.client_name ?? input.label,
        requiresShortSession: input.requiresShortSession,
      })
      .returning({
        id: oauthClients.id,
        clientId: oauthClients.clientId,
        supabaseClientId: oauthClients.supabaseClientId,
        clientSecretRef: oauthClients.clientSecretRef,
        name: oauthClients.name,
        type: oauthClients.type,
        redirectUris: oauthClients.redirectUris,
        requiresShortSession: oauthClients.requiresShortSession,
        createdAt: oauthClients.createdAt,
      });
  } catch (err) {
    await deleteSupabaseOAuthClient(supabaseClient.client_id).catch(() => undefined);
    throw err;
  }

  if (!inserted) {
    await deleteSupabaseOAuthClient(supabaseClient.client_id).catch(() => undefined);
    throw new Error("Failed to persist Supabase OAuth client mapping");
  }

  return {
    client: {
      ...inserted,
      clientSecret: supabaseClient.client_secret ?? null,
      type: inserted.type as OAuthClientType,
    },
  };
}
