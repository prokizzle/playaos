import { type NextRequest, NextResponse } from "next/server";

import { removeScopes, revokeAllScopes } from "@playa-os/portal-data/google/scopes";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { z } from "zod";

import { requireOrgContext } from "@/lib/auth/clerk";

const disconnectSchema = z
  .object({
    scopes: z.array(z.string()).optional(),
  })
  .optional();

export async function POST(request: NextRequest) {
  let profileId: string;
  try {
    const ctx = await requireOrgContext();
    profileId = ctx.profileId;
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    // If scopes are provided, remove only those; otherwise revoke everything
    const rawBody = await request.json().catch(() => null);
    const validated = disconnectSchema.safeParse(rawBody);
    const scopesToRemove = validated.success ? (validated.data?.scopes ?? null) : null;

    if (scopesToRemove) {
      await removeScopes(profileId, scopesToRemove);
    } else {
      await revokeAllScopes(profileId);
    }
  } catch (error) {
    logError(error, { action: "disconnectGoogle" });
    return NextResponse.json({ error: "Failed to disconnect" }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
