import { AUTH_APP_URL } from "./auth-app-url";

export interface ProvisionOAuthClientInput {
  orgId: string;
  label: string;
  clientType: "public" | "confidential";
  redirectUris: string[];
  requiresShortSession: boolean;
  clientSecretRef?: string;
}

export interface ProvisionedOAuthClient {
  id: string;
  clientId: string;
  supabaseClientId: string | null;
  clientSecret?: string | null;
  clientSecretRef: string | null;
  name: string;
  type: string;
  redirectUris: string[];
  requiresShortSession: boolean;
  createdAt: string | null;
}

export async function provisionOAuthClient(input: ProvisionOAuthClientInput): Promise<ProvisionedOAuthClient> {
  const token = process.env.AUTH_ADMIN_API_TOKEN;
  if (!token) {
    throw new Error("AUTH_ADMIN_API_TOKEN is required to provision OAuth clients");
  }

  const baseUrl = (process.env.AUTH_APP_INTERNAL_URL || AUTH_APP_URL).replace(/\/+$/, "");
  const response = await fetch(`${baseUrl}/api/admin/oauth/clients`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Auth app OAuth client provisioning failed (${response.status}): ${detail}`);
  }

  const body = (await response.json()) as { client?: ProvisionedOAuthClient };
  if (!body.client) {
    throw new Error("Auth app OAuth client provisioning response did not include a client");
  }

  return body.client;
}
