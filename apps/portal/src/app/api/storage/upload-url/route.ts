import { type NextRequest, NextResponse } from "next/server";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { createSignedUploadUrl } from "@playa-os/portal-infra/storage/client";
import { z } from "zod";

const schema = z.object({
  bucket: z.enum(["photos", "documents"]),
  filename: z.string(),
  contentType: z.string(),
});

export async function POST(request: NextRequest) {
  try {
    const { profileId } = await requireOrgContext();
    const body = await request.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.message }, { status: 400 });

    const { bucket, filename } = parsed.data;

    const cleaned = filename.replace(/\.\./g, "").replace(/^\/+/, "");
    if (!cleaned) return NextResponse.json({ error: "Invalid filename" }, { status: 400 });

    const lastSlash = cleaned.lastIndexOf("/");
    const folder = lastSlash >= 0 ? cleaned.slice(0, lastSlash + 1) : "";
    const basename = (lastSlash >= 0 ? cleaned.slice(lastSlash + 1) : cleaned).replace(/[^\w.-]/g, "_");

    if (!basename) return NextResponse.json({ error: "Invalid filename" }, { status: 400 });

    const key = `${profileId}/${folder}${Date.now()}-${basename}`;

    const { signedUrl, token } = await createSignedUploadUrl(bucket, key);

    return NextResponse.json({ url: signedUrl, key, token });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: 401 });

    const message = err instanceof Error ? err.message : "Failed to create upload URL";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
