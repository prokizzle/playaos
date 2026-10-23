"use server";

import { redirect } from "next/navigation";

import { logError } from "@/lib/errors/logger";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { createClient } from "@/lib/supabase/server";

export async function handleOAuthDecision(formData: FormData) {
  // Waffles' own OAuth server is hidden under PlayaOS; the hosted PlayaOS MCP replaces it (ADR-103).
  assertLegacyBackend("Waffles OAuth consent");
  const decision = formData.get("decision");
  const authorizationId = formData.get("authorization_id");

  if (typeof authorizationId !== "string" || authorizationId.length === 0) {
    logError("OAuth decision: missing authorization_id in form submission", {
      action: "oauthDecision.validation",
    });
    throw new Error("Missing authorization_id");
  }
  if (typeof decision !== "string" || !["approve", "deny"].includes(decision)) {
    logError("OAuth decision: invalid decision value in form submission", {
      action: "oauthDecision.validation",
      extra: { decision: String(decision) },
    });
    throw new Error("Invalid decision");
  }

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?redirect=${encodeURIComponent(`/oauth/consent?authorization_id=${authorizationId}`)}`);
  }

  let redirectUrl: string;

  if (decision === "approve") {
    const { data, error } = await supabase.auth.oauth.approveAuthorization(authorizationId);

    if (error) {
      logError(error, {
        action: "oauthDecision.approve",
        userId: user.id,
        extra: { authorizationId },
      });
      throw new Error((error as { message?: string }).message ?? "Failed to approve authorization");
    }

    if (!data.redirect_url) {
      logError("OAuth decision: missing redirect URL from approval response", {
        action: "oauthDecision.approve",
        userId: user.id,
        extra: { authorizationId },
      });
      throw new Error("Missing redirect URL from authorization approval");
    }

    redirectUrl = data.redirect_url;
  } else {
    const { data, error } = await supabase.auth.oauth.denyAuthorization(authorizationId);

    if (error) {
      logError(error, {
        action: "oauthDecision.deny",
        userId: user.id,
        extra: { authorizationId },
      });
      throw new Error((error as { message?: string }).message ?? "Failed to deny authorization");
    }

    if (!data.redirect_url) {
      logError("OAuth decision: missing redirect URL from denial response", {
        action: "oauthDecision.deny",
        userId: user.id,
        extra: { authorizationId },
      });
      throw new Error("Missing redirect URL from authorization denial");
    }

    redirectUrl = data.redirect_url;
  }

  redirect(redirectUrl);
}
