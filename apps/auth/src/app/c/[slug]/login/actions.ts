"use server";

import { dbAdmin, oauthClients, organizations, profiles } from "@playa-os/db";
import { and, eq, or } from "drizzle-orm";

import { issueExchangeCode } from "../../../../lib/exchange";
import { isRegisteredRedirectUri, normalizeOAuthReturnTo } from "../../../../lib/oauth-redirect-uri";
import { getSupabaseUser } from "../../../../lib/supabase/server";

interface CompleteLoginParams {
  slug: string;
  returnTo: string | null;
  state: string | null;
  codeChallenge: string | null;
  clientId: string | null;
}

export type CompleteLoginResult = { ok: true; redirectTo: string } | { ok: false; error: string };

export async function completeLogin(params: CompleteLoginParams): Promise<CompleteLoginResult> {
  if (!params.codeChallenge || !params.clientId) {
    return { ok: false, error: "missing_params" };
  }
  const returnToNormalized = params.returnTo != null ? normalizeOAuthReturnTo(params.returnTo) : null;
  if (!returnToNormalized) {
    // `null` (or never sent) → missing. Anything else (incl. empty string)
    // → explicitly provided but invalid (bad URL, wrong scheme, blank, etc.).
    return { ok: false, error: params.returnTo == null ? "missing_params" : "invalid_return_to" };
  }

  const user = await getSupabaseUser();
  if (!user) {
    return { ok: false, error: "not_signed_in" };
  }

  // Look up the camp org by slug.
  const org = await dbAdmin.query.organizations.findFirst({
    columns: { id: true },
    where: eq(organizations.slug, params.slug),
  });
  if (!org) {
    // biome-ignore lint/suspicious/noConsole: server-side ops log
    console.error("[completeLogin] unknown camp", { slug: params.slug });
    return { ok: false, error: "sign_in_failed" };
  }

  // Validate the OAuth client + redirect_uri allowlist before we touch
  // anything else. Mirrors E5/E7 from the PLA-490 threat model.
  const client = await dbAdmin.query.oauthClients.findFirst({
    columns: { clientId: true, orgId: true, redirectUris: true, revokedAt: true },
    where: or(eq(oauthClients.clientId, params.clientId), eq(oauthClients.supabaseClientId, params.clientId)),
  });
  if (!client || client.revokedAt) {
    // biome-ignore lint/suspicious/noConsole: server-side ops log
    console.error("[completeLogin] unknown or revoked client", { clientId: params.clientId });
    return { ok: false, error: "sign_in_failed" };
  }
  if (client.orgId !== org.id) {
    // biome-ignore lint/suspicious/noConsole: server-side ops log
    console.error("[completeLogin] client does not belong to this camp", {
      clientId: params.clientId,
      clientOrgId: client.orgId,
      orgId: org.id,
    });
    return { ok: false, error: "sign_in_failed" };
  }
  if (!isRegisteredRedirectUri(returnToNormalized, client.redirectUris)) {
    // biome-ignore lint/suspicious/noConsole: server-side ops log
    console.error("[completeLogin] redirect_uri not in client allowlist", {
      clientId: params.clientId,
      returnTo: returnToNormalized,
    });
    return { ok: false, error: "sign_in_failed" };
  }

  // Resolve the profile for (supabaseUserId, orgId).
  const profile = await dbAdmin.query.profiles.findFirst({
    columns: { id: true },
    where: and(eq(profiles.supabaseUserId, user.id), eq(profiles.orgId, org.id)),
  });
  if (!profile) {
    // biome-ignore lint/suspicious/noConsole: server-side ops log
    console.error("[completeLogin] no profile in this camp", { supabaseUserId: user.id, orgId: org.id });
    return { ok: false, error: "sign_in_failed" };
  }

  const code = await issueExchangeCode({
    orgId: org.id,
    profileId: profile.id,
    clientId: client.clientId,
    codeChallenge: params.codeChallenge,
    returnTo: returnToNormalized,
  });

  let redirectTo: string;
  try {
    const url = new URL(returnToNormalized);
    url.searchParams.set("code", code);
    if (params.state) url.searchParams.set("state", params.state);
    redirectTo = url.toString();
  } catch {
    return { ok: false, error: "invalid_redirect_uri" };
  }

  return { ok: true, redirectTo };
}
