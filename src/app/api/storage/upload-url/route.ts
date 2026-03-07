import { type NextRequest, NextResponse } from "next/server";

import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

import { getPresignedUploadUrl } from "@/lib/storage/client";

const schema = z.object({
  bucket: z.enum(["photos", "documents"]),
  filename: z.string(),
  contentType: z.string(),
});

export async function POST(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.message }, { status: 400 });

  const { bucket, filename, contentType } = parsed.data;
  const bucketName =
    bucket === "photos" ? (process.env.R2_BUCKET_PHOTOS ?? "") : (process.env.R2_BUCKET_DOCUMENTS ?? "");
  const key = `${userId}/${Date.now()}-${filename}`;

  const url = await getPresignedUploadUrl(bucketName, key, contentType);

  return NextResponse.json({ url, key });
}
