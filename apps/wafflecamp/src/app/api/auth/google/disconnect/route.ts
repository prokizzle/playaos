import { type NextRequest, NextResponse } from "next/server";

import { z } from "zod";

import { logError } from "@/lib/errors/logger";
import { removeScopes, revokeAllScopes } from "@/lib/google/scopes";
import { hiddenUnderPlayaos } from "@/lib/playaos/dispositions";
import { createClient, createServiceClient } from "@/lib/supabase/server";

const disconnectSchema = z
  .object({
    scopes: z.array(z.string()).optional(),
  })
  .optional();

export async function POST(request: NextRequest) {
  const hidden = hiddenUnderPlayaos();
  if (hidden) return hidden;
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const serviceClient = createServiceClient();

  try {
    // If scopes are provided, remove only those; otherwise revoke everything
    const rawBody = await request.json().catch(() => null);
    const validated = disconnectSchema.safeParse(rawBody);
    const scopesToRemove = validated.success ? (validated.data?.scopes ?? null) : null;

    if (scopesToRemove) {
      await removeScopes(serviceClient, user.id, scopesToRemove);
    } else {
      await revokeAllScopes(serviceClient, user.id);
    }
  } catch (error) {
    logError(error, { action: "disconnectGoogle" });
    return NextResponse.json({ error: "Failed to disconnect" }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
