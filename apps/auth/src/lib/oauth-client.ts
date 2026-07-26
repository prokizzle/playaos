import { dbAdmin, oauthClients } from "@playa-os/db";
import bcrypt from "bcryptjs";
import { eq, or } from "drizzle-orm";

export type ClientLookupResult =
  | {
      ok: true;
      clientId: string;
      type: "public" | "confidential";
      orgId: string;
      redirectUris: string[];
      requiresShortSession: boolean;
    }
  | { ok: false; reason: "not_found" | "revoked" | "bad_secret" | "missing_secret" | "unexpected_secret" };

export async function lookupClient(clientId: string, providedSecret?: string): Promise<ClientLookupResult> {
  const row = await dbAdmin.query.oauthClients.findFirst({
    columns: {
      type: true,
      clientId: true,
      orgId: true,
      redirectUris: true,
      requiresShortSession: true,
      clientSecretHash: true,
      revokedAt: true,
    },
    where: or(eq(oauthClients.clientId, clientId), eq(oauthClients.supabaseClientId, clientId)),
  });
  if (!row) return { ok: false, reason: "not_found" };
  if (row.revokedAt) return { ok: false, reason: "revoked" };
  // `mcp_personal` clients are served by Supabase's OAuth server, not this camp
  // lookup path — reject by kind (and defensively by a null org). Never cast a
  // personal row into a public/confidential result.
  if (row.type === "mcp_personal" || row.orgId === null) return { ok: false, reason: "not_found" };

  const secretProvided = providedSecret !== undefined && providedSecret !== "";

  if (row.type === "confidential") {
    if (!secretProvided) return { ok: false, reason: "missing_secret" };
    if (!row.clientSecretHash) return { ok: false, reason: "not_found" }; // shouldn't happen given the CHECK constraint
    const ok = await bcrypt.compare(providedSecret, row.clientSecretHash);
    if (!ok) return { ok: false, reason: "bad_secret" };
  } else if (row.type === "public") {
    // PKCE-only. Reject silently-passed secrets — surface the misuse to the integrator.
    if (secretProvided) return { ok: false, reason: "unexpected_secret" };
  }

  return {
    ok: true,
    clientId: row.clientId,
    type: row.type as "public" | "confidential",
    orgId: row.orgId,
    redirectUris: row.redirectUris ?? [],
    requiresShortSession: row.requiresShortSession,
  };
}
