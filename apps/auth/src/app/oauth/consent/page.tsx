import { redirect } from "next/navigation";

import { getGlobalAccountById, getOAuthClientOrgName } from "@playa-os/db";

import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * OAuth 2.1 consent screen (PLA-961 / ADR-055 — the deferred consent UI).
 *
 * Supabase's OAuth Server hands the authorize step off to this app via
 * `authorization_url_path = "/oauth/consent"` (supabase/config.toml). It
 * redirects the user here with an `authorization_id`; we resolve the request,
 * show what's being granted, and POST the decision to `/api/oauth/decision`,
 * which calls `approveAuthorization` / `denyAuthorization` and redirects back to
 * the OAuth client (e.g. the ChatGPT connector) with the authorization code.
 */
export const dynamic = "force-dynamic";

const SCOPE_LABELS: Record<string, string> = {
  openid: "Confirm your identity",
  profile: "Read your basic profile",
  email: "Read your email address",
  phone: "Read your phone number",
};

/** The host a grant sends the user to, or the raw value when it is not a parseable URL. */
function redirectHost(redirectUri: string): string {
  try {
    return new URL(redirectUri).host;
  } catch {
    return redirectUri;
  }
}

function ConsentShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-base-200 p-4">
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body">{children}</div>
      </div>
    </main>
  );
}

export default async function OAuthConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ authorization_id?: string }>;
}) {
  const authorizationId = (await searchParams).authorization_id;

  if (!authorizationId) {
    return (
      <ConsentShell>
        <h1 className="card-title text-error">Invalid request</h1>
        <p className="text-base-content/70">This authorization request is missing an authorization id.</p>
      </ConsentShell>
    );
  }

  // One client for the whole page — avoids duplicate cookie reads.
  const supabase = await createServerSupabaseClient();

  // Must be signed in to consent — bounce to login, returning here afterward.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(`/login?return_to=${encodeURIComponent(`/oauth/consent?authorization_id=${authorizationId}`)}`);
  }

  // Apple account-delete marks global_accounts inactive; do not approve new OAuth grants.
  const account = await getGlobalAccountById(user.id);
  if (account?.status !== "active") {
    redirect(`/login?return_to=${encodeURIComponent(`/oauth/consent?authorization_id=${authorizationId}`)}`);
  }

  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);

  if (error || !data) {
    return (
      <ConsentShell>
        <h1 className="card-title text-error">Authorization failed</h1>
        <p className="text-base-content/70">{error?.message ?? "This authorization request is no longer valid."}</p>
      </ConsentShell>
    );
  }

  // Consent already granted for these scopes → Supabase returns only a
  // redirect_url; send the user straight back to the client with the code.
  if (!("authorization_id" in data)) {
    redirect(data.redirect_url);
  }

  const campName = await getOAuthClientOrgName(data.client.id);
  const host = <strong>{redirectHost(data.redirect_uri)}</strong>;

  const scopes = data.scope
    .split(" ")
    .map((s) => s.trim())
    .filter(Boolean);

  return (
    <ConsentShell>
      <h1 className="card-title">{campName ? `Sign in to ${campName}` : `Authorize ${data.client.name}`}</h1>
      <p className="text-base-content/70">
        <span className="font-medium">{data.client.name}</span> wants to access your PlayaOS account.
      </p>

      {campName ? (
        <p className="mt-2 text-sm">
          This app is registered to {campName} and sends you to {host}. If you manage a camp, it will also be able to
          read your camp roster and approve members with your camp role. Only approve if you started this from {host}.
        </p>
      ) : (
        <div role="alert" className="alert alert-warning mt-2 block text-sm">
          <p className="font-medium">Unverified application</p>
          <p className="mt-1">
            This application is not registered to a camp and PlayaOS has not reviewed it. Anyone can pick the name it
            shows. If you manage a camp, it will also be able to read your camp roster and approve members with your
            camp role. Only approve if you started this from an app you trust, and it redirects to {host}.
          </p>
        </div>
      )}

      {scopes.length > 0 && (
        <div className="mt-2">
          <p className="font-medium text-sm">It will be able to:</p>
          <ul className="mt-1 space-y-1 text-base-content/80 text-sm">
            {scopes.map((scope) => (
              <li key={scope}>• {SCOPE_LABELS[scope] ?? scope}</li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-3 text-base-content/60 text-xs">
        Signed in as {user.email}. Redirects to <span className="break-all">{data.redirect_uri}</span>.
      </p>

      <form action="/api/oauth/decision" method="POST" className="card-actions mt-4 justify-end gap-2">
        <input type="hidden" name="authorization_id" value={authorizationId} />
        <button type="submit" name="decision" value="deny" className="btn btn-ghost">
          Deny
        </button>
        <button type="submit" name="decision" value="approve" className="btn btn-primary">
          Approve
        </button>
      </form>
    </ConsentShell>
  );
}
