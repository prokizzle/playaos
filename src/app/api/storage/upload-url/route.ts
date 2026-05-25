import { type NextRequest, NextResponse } from "next/server";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { createSignedUploadUrl } from "@playa-os/portal-infra/storage/client";
import { z } from "zod";

import { createServerSupabaseClient } from "@/lib/supabase-server";

const schema = z.object({
  bucket: z.enum(["photos", "documents"]),
  filename: z.string(),
  contentType: z.string(),
});

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error) {
      if (isMissingSessionError(error)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      logError(error, { action: "storage/upload-url.auth" });
      return NextResponse.json({ error: "Failed to authenticate" }, { status: 500 });
    }
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await request.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.message }, { status: 400 });

    const { bucket, filename } = parsed.data;

    // Sanitize filename: reject path traversal, preserve folder separators
    const cleaned = filename.replace(/\.\./g, "").replace(/^\/+/, "");
    if (!cleaned) return NextResponse.json({ error: "Invalid filename" }, { status: 400 });

    // Split into folder prefix and basename, sanitize basename only
    const lastSlash = cleaned.lastIndexOf("/");
    const folder = lastSlash >= 0 ? cleaned.slice(0, lastSlash + 1) : "";
    const basename = (lastSlash >= 0 ? cleaned.slice(lastSlash + 1) : cleaned).replace(/[^\w.-]/g, "_");

    if (!basename) return NextResponse.json({ error: "Invalid filename" }, { status: 400 });

    const key = `${user.id}/${folder}${Date.now()}-${crypto.randomUUID()}-${basename}`;

    const { signedUrl, token } = await createSignedUploadUrl(bucket, key);

    return NextResponse.json({ url: signedUrl, key, token });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create upload URL";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function isMissingSessionError(error: Error): boolean {
  return error.name === "AuthSessionMissingError" || error.message.toLowerCase().includes("auth session missing");
}
