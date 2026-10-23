import { redirect } from "next/navigation";

import { logError, logInfo } from "@/lib/errors/logger";
import { notFoundUnderPlayaos } from "@/lib/playaos/dispositions";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import { handleOAuthDecision } from "./actions";

/**
 * When both getAuthorizationDetails and approveAuthorization fail (e.g. Supabase
 * auto-approved and the authorization was already consumed), try reading the
 * authorization record directly from the DB to construct the redirect URL.
 *
 * Uses a security-definer Postgres function (lookup_oauth_authorization) to
 * bridge from PostgREST's public schema to the auth schema. Only the service
 * role can call this function.
 *
 * Returns the redirect URL if the authorization is approved and has a valid code,
 * or null if we can't recover.
 */
async function tryDirectDbRedirect(authorizationId: string, userId: string): Promise<string | null> {
  try {
    const serviceClient = createServiceClient();
    const { data, error } = await serviceClient.rpc("lookup_oauth_authorization", {
      p_authorization_id: authorizationId,
      p_user_id: userId,
    });

    if (error) {
      logError(error, {
        action: "oauthConsent.dbFallback",
        userId,
        extra: { authorizationId, phase: "rpc_error" },
      });
      return null;
    }

    if (!data || data.length === 0) return null;

    const record = data[0];

    // Must be approved with a valid authorization code
    if (record.status !== "approved" || !record.authorization_code || !record.redirect_uri) return null;

    // Build the redirect URL: redirect_uri + code + state
    const url = new URL(record.redirect_uri);
    url.searchParams.set("code", record.authorization_code);
    if (record.state) {
      url.searchParams.set("state", record.state);
    }

    logInfo("OAuth consent: recovered redirect from DB for auto-approved authorization", {
      action: "oauthConsent.dbFallback",
      userId,
      extra: { authorizationId, status: record.status, redirectUri: record.redirect_uri },
    });

    return url.toString();
  } catch (err) {
    logError(err, {
      action: "oauthConsent.dbFallback",
      userId,
      extra: { authorizationId },
    });
    return null;
  }
}

interface ConsentPageProps {
  searchParams: Promise<{ authorization_id?: string }>;
}

export default async function OAuthConsentPage({ searchParams }: ConsentPageProps) {
  notFoundUnderPlayaos();
  const { authorization_id: authorizationId } = await searchParams;

  if (!authorizationId) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-base-200 p-4">
        <div className="alert alert-error max-w-md">
          <p>Invalid request: missing authorization ID.</p>
        </div>
      </div>
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    const consentUrl = `/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`;
    redirect(`/login?redirect=${encodeURIComponent(consentUrl)}`);
  }

  const { data: authDetails, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);

  // If getAuthorizationDetails fails, the authorization may have been auto-approved by Supabase
  // (observed behavior: Supabase skips the consent UI when oauth_consents already exists for this
  // user+client, but still redirects to authorization_url_path). Only attempt the approve fallback
  // for non-server errors to avoid silently approving on transient/network failures.
  if (error) {
    const typedError = error as { message?: string; code?: string; status?: number } | null;
    const errorStatus = typedError?.status;
    const isServerError = typeof errorStatus === "number" && errorStatus >= 500;

    logError(error, {
      action: "oauthConsent.getAuthorizationDetails",
      userId: user.id,
      extra: {
        authorizationId,
        errorMessage: typedError?.message,
        errorCode: typedError?.code,
        errorStatus,
      },
    });

    // Only attempt auto-approve fallback for client-side errors (e.g., 404/409 "already approved"),
    // not server errors (5xx) which could indicate transient failures.
    if (!isServerError) {
      const { data: approveData, error: approveError } =
        await supabase.auth.oauth.approveAuthorization(authorizationId);

      if (!approveError && approveData?.redirect_url) {
        redirect(approveData.redirect_url);
      }

      // Approve fallback also failed — try reading directly from the DB
      // (handles auto-approved authorizations that the SDK can't process)
      const dbRedirectUrl = await tryDirectDbRedirect(authorizationId, user.id);
      if (dbRedirectUrl) {
        redirect(dbRedirectUrl);
      }

      logError(approveError ?? "OAuth consent: approve fallback also failed", {
        action: "oauthConsent.approveFallback",
        userId: user.id,
        extra: {
          authorizationId,
          approveErrorMessage: (approveError as { message?: string } | null)?.message,
        },
      });
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-base-200 p-4">
        <div className="alert alert-error max-w-md">
          <p>This authorization request has expired or is invalid.</p>
          <p className="mt-2 text-sm">Please go back to Camp List and try signing in again.</p>
        </div>
      </div>
    );
  }

  if (!authDetails || !("client" in authDetails) || !authDetails.client?.name) {
    // When getAuthorizationDetails returns data but no client, the authorization is likely
    // already approved (e.g. Supabase auto-approved it because oauth_consents exists).
    // Try approveAuthorization to get the redirect_url and send the user back to Camp List.
    const { data: approveData, error: approveError } = await supabase.auth.oauth.approveAuthorization(authorizationId);

    if (!approveError && approveData?.redirect_url) {
      redirect(approveData.redirect_url);
    }

    // Approve fallback also failed — try reading directly from the DB
    const dbRedirectUrl = await tryDirectDbRedirect(authorizationId, user.id);
    if (dbRedirectUrl) {
      redirect(dbRedirectUrl);
    }

    logError("OAuth consent: authDetails missing client name and approve fallback failed", {
      action: "oauthConsent.missingClientName",
      userId: user.id,
      extra: {
        authorizationId,
        hasAuthDetails: !!authDetails,
        hasClient: !!(authDetails && "client" in authDetails && authDetails.client),
        authDetailsKeys: authDetails ? Object.keys(authDetails) : [],
        authDetailsJson: JSON.stringify(authDetails, null, 2)?.slice(0, 500),
        approveErrorMessage: (approveError as { message?: string } | null)?.message,
      },
    });
    return (
      <div className="flex min-h-screen items-center justify-center bg-base-200 p-4">
        <div className="alert alert-error max-w-md">
          <p>Invalid authorization request.</p>
          <p className="mt-2 text-sm">Please go back to Camp List and try signing in again.</p>
        </div>
      </div>
    );
  }

  const clientName = authDetails.client.name ?? "Unknown app";
  const scopes = authDetails.scope?.trim() ? authDetails.scope.split(" ") : [];

  return (
    <div className="flex min-h-screen items-center justify-center bg-base-200 p-4">
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body gap-4">
          <h1 className="card-title text-xl">Authorize {clientName}</h1>

          <p className="text-base-content/70 text-sm">
            <strong>{clientName}</strong> is requesting access to your Waffles &amp; House account.
          </p>

          {scopes.length > 0 && (
            <div>
              <p className="mb-1 font-medium text-sm">Requested permissions:</p>
              <ul className="list-inside list-disc space-y-1">
                {scopes.map((scope) => (
                  <li key={scope} className="text-base-content/70 text-sm">
                    {scope}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-base-content/50 text-xs">
            Signed in as <span className="font-medium">{user.email}</span>
          </p>

          <form action={handleOAuthDecision} className="flex gap-2 pt-2">
            <input type="hidden" name="authorization_id" value={authorizationId} />
            <button type="submit" name="decision" value="approve" className="btn btn-primary flex-1">
              Allow
            </button>
            <button type="submit" name="decision" value="deny" className="btn btn-outline flex-1">
              Deny
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
