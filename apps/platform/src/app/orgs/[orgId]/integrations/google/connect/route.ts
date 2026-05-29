import { type NextRequest, NextResponse } from "next/server";

import { GOOGLE_CALENDAR_SCOPES } from "@playa-os/portal-data/google/constants";

import { signOrgGoogleState } from "@/lib/google-oauth-state";
import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

const GOOGLE_CALLBACK_PATH = "/api/orgs/google/callback";

function googleAuthUrl(state: string, redirectUri: string): string {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error("GOOGLE_CLIENT_ID is required");
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: [...GOOGLE_CALENDAR_SCOPES].join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function GET(request: NextRequest, ctx: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await ctx.params;
  const origin = new URL(request.url).origin;

  const user = await requirePlatformUser();
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) {
    return NextResponse.redirect(new URL(`/orgs/${orgId}/integrations?error=unauthorized`, request.url));
  }

  const state = signOrgGoogleState({ orgId, connectedByUserId: user.id });
  const redirectUri = `${origin}${GOOGLE_CALLBACK_PATH}`;
  return NextResponse.redirect(googleAuthUrl(state, redirectUri));
}
