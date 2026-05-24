import { type NextRequest, NextResponse } from "next/server";

import { auth } from "@clerk/nextjs/server";
import { createSignedUploadUrl } from "@playa-os/portal-infra/storage/client";
import { z } from "zod";

const schema = z.object({
  bucket: z.enum(["photos", "documents"]),
  filename: z.string(),
  contentType: z.string(),
});

export async function POST(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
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

    const key = `${userId}/${folder}${Date.now()}-${basename}`;

    const { signedUrl, token } = await createSignedUploadUrl(bucket, key);

    return NextResponse.json({ url: signedUrl, key, token });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create upload URL";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
