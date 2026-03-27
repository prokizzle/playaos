# Supabase Storage Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Cloudflare R2 with Supabase Storage for profile photos and documents, adding image transform support.

**Architecture:** Rewrite `src/lib/storage/client.ts` to use Supabase Storage SDK instead of AWS S3 SDK. Update all consumers (photo route, upload-url route, profile actions, document actions). Remove AWS SDK dependencies.

**Tech Stack:** `@supabase/supabase-js` (already installed), Supabase Storage API, Vitest for testing.

---

## File Structure

### Modified Files
| File | Change |
|------|--------|
| `src/lib/storage/client.ts` | Complete rewrite: S3 → Supabase Storage |
| `src/app/api/member/profile/photo/route.ts` | Direct upload instead of presigned URL relay |
| `src/app/api/member/profile/photo/route.test.ts` | Update mocks for Supabase Storage |
| `src/app/api/storage/upload-url/route.ts` | Supabase signed upload URL |
| `src/app/(app)/(portal)/member/profile/actions.ts` | Direct upload instead of presigned URL relay |
| `src/app/(app)/(portal)/member/documents/actions.ts` | Update import (getPresignedDownloadUrl → getSignedDownloadUrl) |
| `src/app/(app)/(portal)/admin/documents/actions.ts` | Update imports and R2 bucket reference |
| `packages/shared/src/storage.ts` | Rewrite from S3 to Supabase Storage |
| `package.json` | Remove `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner` |

---

### Task 1: Rewrite Storage Client

**Files:**
- Modify: `src/lib/storage/client.ts`

- [ ] **Step 1: Rewrite the storage client**

Replace the entire contents of `src/lib/storage/client.ts` with:

```typescript
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Upload a file to Supabase Storage.
 * Uses upsert to overwrite existing files at the same path.
 */
export async function uploadFile(
  bucket: string,
  path: string,
  file: File | ArrayBuffer | Buffer,
  contentType: string,
): Promise<{ path: string }> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.storage.from(bucket).upload(path, file, {
    contentType,
    upsert: true,
  });

  if (error) {
    throw new Error(`Storage upload failed: ${error.message}`);
  }

  return { path: data.path };
}

/**
 * Delete a file from Supabase Storage.
 */
export async function deleteFile(bucket: string, path: string): Promise<void> {
  const supabase = createServerSupabaseClient();
  const { error } = await supabase.storage.from(bucket).remove([path]);

  if (error) {
    throw new Error(`Storage delete failed: ${error.message}`);
  }
}

/**
 * Get the public URL for a file in a public bucket.
 */
export function getPublicUrl(bucket: string, path: string): string {
  const supabase = createServerSupabaseClient();
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

/**
 * Get a signed download URL for a file in a private bucket.
 */
export async function getSignedDownloadUrl(bucket: string, path: string, expiresIn = 3600): Promise<string> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresIn);

  if (error) {
    throw new Error(`Signed URL creation failed: ${error.message}`);
  }

  return data.signedUrl;
}

/**
 * Get a public URL with image transforms applied (resize, crop).
 * Requires Supabase Pro tier for on-the-fly transforms.
 */
export function getTransformedUrl(
  bucket: string,
  path: string,
  options: { width?: number; height?: number },
): string {
  const supabase = createServerSupabaseClient();
  return supabase.storage.from(bucket).getPublicUrl(path, { transform: options }).data.publicUrl;
}

/**
 * Create a signed upload URL for client-side direct uploads.
 * Returns a URL + token that the client can PUT to.
 */
export async function createSignedUploadUrl(
  bucket: string,
  path: string,
): Promise<{ signedUrl: string; path: string; token: string }> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase.storage.from(bucket).createSignedUploadUrl(path);

  if (error) {
    throw new Error(`Signed upload URL creation failed: ${error.message}`);
  }

  return data;
}
```

- [ ] **Step 2: Run lint**

Run: `npx biome check --write src/lib/storage/client.ts`

- [ ] **Step 3: Commit**

```bash
git add src/lib/storage/client.ts
git commit -m "feat(storage): rewrite storage client from R2/S3 to Supabase Storage"
```

---

### Task 2: Update Profile Photo API Route

**Files:**
- Modify: `src/app/api/member/profile/photo/route.ts`

- [ ] **Step 1: Rewrite the photo route**

Replace the entire contents of `src/app/api/member/profile/photo/route.ts` with:

```typescript
import type { NextRequest } from "next/server";

import { and, eq } from "drizzle-orm";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
import { deleteFile, getPublicUrl, uploadFile } from "@/lib/storage/client";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const BUCKET = "photos";

/**
 * POST /api/member/profile/photo
 * Uploads a profile photo for the authenticated member.
 * Accepts multipart/form-data with a "photo" field.
 * Returns { avatarUrl } — the public URL of the uploaded photo.
 */
export async function POST(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const formData = await request.formData();
    const file = formData.get("photo");

    if (!file || typeof file === "string" || file.size === 0) {
      return apiError("No file provided. Send a 'photo' field with multipart/form-data.", 400);
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return apiError(`Invalid file type '${file.type}'. Allowed: JPEG, PNG, WebP.`, 400);
    }

    if (file.size > MAX_FILE_SIZE) {
      return apiError("File size exceeds 5MB limit", 400);
    }

    // Derive extension from MIME type
    const mimeToExt: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
    const fileExt = mimeToExt[file.type] || "jpg";
    const key = `${user.id}.${fileExt}`;

    // Upload directly to Supabase Storage
    await uploadFile(BUCKET, key, file, file.type);
    const publicUrl = getPublicUrl(BUCKET, key);

    // Update profile with the new photo URL
    await db
      .update(profiles)
      .set({ profilePhotoPath: publicUrl })
      .where(and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)));

    return apiSuccess({ avatarUrl: publicUrl });
  } catch (err) {
    logError(err, { action: "member/profile/photo" });
    const message = err instanceof Error ? err.message : "Failed to upload photo";
    return apiError(message, 500);
  }
}

/**
 * DELETE /api/member/profile/photo
 * Removes the authenticated member's profile photo.
 */
export async function DELETE(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    // Get current photo path to determine filename
    const profile = await db.query.profiles.findFirst({
      columns: { profilePhotoPath: true },
      where: and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)),
    });

    if (profile?.profilePhotoPath) {
      // Extract key from the public URL (everything after the bucket path)
      const url = new URL(profile.profilePhotoPath);
      const pathParts = url.pathname.split("/storage/v1/object/public/photos/");
      const key = pathParts[1];

      if (key) {
        await deleteFile(BUCKET, key);
      }
    }

    // Clear the profile photo path
    await db
      .update(profiles)
      .set({ profilePhotoPath: null })
      .where(and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)));

    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "member/profile/photo" });
    const message = err instanceof Error ? err.message : "Failed to delete photo";
    return apiError(message, 500);
  }
}
```

- [ ] **Step 2: Run lint**

Run: `npx biome check --write src/app/api/member/profile/photo/route.ts`

- [ ] **Step 3: Commit**

```bash
git add src/app/api/member/profile/photo/route.ts
git commit -m "feat(storage): update photo route to use Supabase Storage direct upload"
```

---

### Task 3: Update Photo Route Tests

**Files:**
- Modify: `src/app/api/member/profile/photo/route.test.ts`

- [ ] **Step 1: Update the storage mock**

The test currently mocks `getPresignedUploadUrl`, `getPublicUrl`, and `deleteFile` with R2 signatures. Update to match the new Supabase Storage signatures.

Replace the storage mock section (around lines 26-34):

```typescript
const mockUploadFile = vi.fn();
const mockGetPublicUrl = vi.fn();
const mockDeleteFile = vi.fn();

vi.mock("@/lib/storage/client", () => ({
  uploadFile: (...args: unknown[]) => mockUploadFile(...args),
  getPublicUrl: (...args: unknown[]) => mockGetPublicUrl(...args),
  deleteFile: (...args: unknown[]) => mockDeleteFile(...args),
}));
```

Remove the global fetch mock (lines 48-50) — no longer needed since uploads go directly to Supabase:

```typescript
// Remove these lines:
// const mockFetch = vi.fn();
// vi.stubGlobal("fetch", mockFetch);
```

- [ ] **Step 2: Update the success test**

Replace the success test (around line 145) to match the new upload flow:

```typescript
  it("uploads photo and returns avatarUrl on success", async () => {
    mockMemberAuth();
    setupUpdateMock();

    mockUploadFile.mockResolvedValue({ path: "user-1.jpg" });
    mockGetPublicUrl.mockReturnValue("https://storage.example.com/photos/user-1.jpg");

    const file = createTestFile("photo.jpg", "image/jpeg", 2048);
    const res = await POST(makeUploadRequest(file));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.avatarUrl).toBe("https://storage.example.com/photos/user-1.jpg");

    // Verify uploadFile called with correct args
    expect(mockUploadFile).toHaveBeenCalledWith("photos", "user-1.jpg", expect.any(File), "image/jpeg");
    expect(mockGetPublicUrl).toHaveBeenCalledWith("photos", "user-1.jpg");
  });
```

- [ ] **Step 3: Update the delete test**

Find the delete success test and update the mock setup. The delete path now parses a Supabase URL instead of an R2 URL. Update `mockFindFirstProfile` to return a Supabase-style URL:

```typescript
  it("deletes photo and clears profile path", async () => {
    mockMemberAuth();
    setupUpdateMock();

    mockFindFirstProfile.mockResolvedValue({
      profilePhotoPath: "https://example.supabase.co/storage/v1/object/public/photos/user-1.jpg",
    });
    mockDeleteFile.mockResolvedValue(undefined);

    const res = await DELETE(makeDeleteRequest());
    expect(res.status).toBe(200);

    expect(mockDeleteFile).toHaveBeenCalledWith("photos", "user-1.jpg");
  });
```

- [ ] **Step 4: Run tests**

Run: `pnpm test -- src/app/api/member/profile/photo/route.test.ts`
Expected: All tests pass

- [ ] **Step 5: Commit**

```bash
git add src/app/api/member/profile/photo/route.test.ts
git commit -m "test(storage): update photo route tests for Supabase Storage"
```

---

### Task 4: Update Upload URL Route

**Files:**
- Modify: `src/app/api/storage/upload-url/route.ts`

- [ ] **Step 1: Rewrite the upload URL route**

Replace the entire contents:

```typescript
import { type NextRequest, NextResponse } from "next/server";

import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

import { createSignedUploadUrl } from "@/lib/storage/client";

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

  const { bucket, filename } = parsed.data;
  const key = `${userId}/${Date.now()}-${filename}`;

  const { signedUrl, token } = await createSignedUploadUrl(bucket, key);

  return NextResponse.json({ url: signedUrl, key, token });
}
```

- [ ] **Step 2: Run lint**

Run: `npx biome check --write src/app/api/storage/upload-url/route.ts`

- [ ] **Step 3: Commit**

```bash
git add src/app/api/storage/upload-url/route.ts
git commit -m "feat(storage): update upload-url route to use Supabase signed uploads"
```

---

### Task 5: Update Profile Actions

**Files:**
- Modify: `src/app/(app)/(portal)/member/profile/actions.ts`

- [ ] **Step 1: Update imports and upload logic**

Change the storage import (line 15) from:

```typescript
import { getPresignedUploadUrl, getPublicUrl } from "@/lib/storage/client";
```

to:

```typescript
import { getPublicUrl, uploadFile } from "@/lib/storage/client";
```

Find the photo upload section (around lines 338-355) and replace the R2 presigned URL upload with direct Supabase upload:

Replace:
```typescript
      const bucket = process.env.R2_BUCKET_PHOTOS ?? "";

      // Upload to R2 via presigned URL
      const uploadUrl = await getPresignedUploadUrl(bucket, key, file.type);
      const arrayBuffer = await file.arrayBuffer();
      const uploadRes = await fetch(uploadUrl, {
        method: "PUT",
        body: arrayBuffer,
        headers: { "Content-Type": file.type },
      });

      if (!uploadRes.ok) {
        throw new Error("Photo upload failed. Please try again.");
      }

      const publicUrl = getPublicUrl(key);
```

With:
```typescript
      const bucket = "photos";

      // Upload directly to Supabase Storage
      await uploadFile(bucket, key, file, file.type);
      const publicUrl = getPublicUrl(bucket, key);
```

- [ ] **Step 2: Run tests**

Run: `pnpm test -- src/app/(app)/(portal)/member/profile/`
Expected: Tests pass (storage client is mocked in tests)

- [ ] **Step 3: Commit**

```bash
git add src/app/(app)/(portal)/member/profile/actions.ts
git commit -m "feat(storage): update profile actions to use Supabase Storage direct upload"
```

---

### Task 6: Update Document Actions

**Files:**
- Modify: `src/app/(app)/(portal)/member/documents/actions.ts`
- Modify: `src/app/(app)/(portal)/admin/documents/actions.ts`

- [ ] **Step 1: Update member documents actions**

In `src/app/(app)/(portal)/member/documents/actions.ts`, change the import (line 15):

From:
```typescript
import { getPresignedDownloadUrl } from "@/lib/storage/client";
```

To:
```typescript
import { getSignedDownloadUrl } from "@/lib/storage/client";
```

Find any calls to `getPresignedDownloadUrl(bucket, path)` and replace with `getSignedDownloadUrl("documents", path)`.

- [ ] **Step 2: Update admin documents actions**

In `src/app/(app)/(portal)/admin/documents/actions.ts`, change the import (line 10):

From:
```typescript
import { deleteFile, getPresignedDownloadUrl } from "@/lib/storage/client";
```

To:
```typescript
import { deleteFile, getSignedDownloadUrl } from "@/lib/storage/client";
```

Replace `process.env.R2_BUCKET_DOCUMENTS ?? ""` with `"documents"`.

Replace any calls to `getPresignedDownloadUrl(bucket, path)` with `getSignedDownloadUrl("documents", path)`.

- [ ] **Step 3: Run lint**

Run: `npx biome check --write src/app/(app)/(portal)/member/documents/actions.ts src/app/(app)/(portal)/admin/documents/actions.ts`

- [ ] **Step 4: Commit**

```bash
git add src/app/(app)/(portal)/member/documents/actions.ts src/app/(app)/(portal)/admin/documents/actions.ts
git commit -m "feat(storage): update document actions to use Supabase Storage"
```

---

### Task 7: Update Shared Package Storage

**Files:**
- Modify: `packages/shared/src/storage.ts`

- [ ] **Step 1: Rewrite shared storage**

Replace the entire contents of `packages/shared/src/storage.ts`:

```typescript
import { createClient } from "@supabase/supabase-js";

function getSupabaseClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  }

  return createClient(url, key, { auth: { persistSession: false } });
}

export async function getPresignedUploadUrl(key: string, contentType: string, expiresIn = 300): Promise<string> {
  const supabase = getSupabaseClient();
  const bucket = process.env.STORAGE_BUCKET || "documents";
  const { data, error } = await supabase.storage.from(bucket).createSignedUploadUrl(key);

  if (error) throw new Error(`Signed upload URL failed: ${error.message}`);
  return data.signedUrl;
}

export async function getPresignedDownloadUrl(key: string, expiresIn = 3600): Promise<string> {
  const supabase = getSupabaseClient();
  const bucket = process.env.STORAGE_BUCKET || "documents";
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(key, expiresIn);

  if (error) throw new Error(`Signed download URL failed: ${error.message}`);
  return data.signedUrl;
}

export async function deleteFile(key: string): Promise<void> {
  const supabase = getSupabaseClient();
  const bucket = process.env.STORAGE_BUCKET || "documents";
  const { error } = await supabase.storage.from(bucket).remove([key]);

  if (error) throw new Error(`Storage delete failed: ${error.message}`);
}

export function getPublicUrl(key: string): string {
  const supabase = getSupabaseClient();
  const bucket = process.env.STORAGE_BUCKET || "photos";
  return supabase.storage.from(bucket).getPublicUrl(key).data.publicUrl;
}
```

- [ ] **Step 2: Commit**

```bash
git add packages/shared/src/storage.ts
git commit -m "feat(storage): rewrite shared storage package from S3 to Supabase"
```

---

### Task 8: Remove AWS SDK Dependencies

**Files:**
- Modify: `package.json` (root or relevant workspace)

- [ ] **Step 1: Check which packages use AWS SDK**

Run: `grep -r "@aws-sdk/client-s3\|@aws-sdk/s3-request-presigner" package.json packages/*/package.json`

- [ ] **Step 2: Remove AWS SDK packages**

Run: `pnpm remove @aws-sdk/client-s3 @aws-sdk/s3-request-presigner` (from the appropriate workspace root or package)

If they're only in `packages/shared/package.json`:
Run: `cd packages/shared && pnpm remove @aws-sdk/client-s3 @aws-sdk/s3-request-presigner`

If they're in the root `package.json`:
Run: `pnpm remove @aws-sdk/client-s3 @aws-sdk/s3-request-presigner`

- [ ] **Step 3: Verify no remaining imports**

Run: `grep -r "from.*@aws-sdk/client-s3\|from.*@aws-sdk/s3-request-presigner" src/ packages/`
Expected: No matches

- [ ] **Step 4: Run full test suite**

Run: `pnpm test`
Expected: All tests pass

- [ ] **Step 5: Commit**

```bash
git add package.json pnpm-lock.yaml packages/shared/package.json
git commit -m "chore(storage): remove @aws-sdk/client-s3 and s3-request-presigner"
```

---

### Task 9: Final Integration — Lint, Typecheck, Build

**Files:** All modified files

- [ ] **Step 1: Run lint**

Run: `npx biome check`
Expected: No errors

- [ ] **Step 2: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 3: Run full test suite**

Run: `pnpm test`
Expected: All tests pass

- [ ] **Step 4: Run build**

Run: `pnpm run build`
Expected: Build succeeds

- [ ] **Step 5: Commit any fixes**

```bash
git add -A
git commit -m "fix: lint and type fixes for storage migration"
```

---

## Rollout Checklist (Post-Merge)

1. Create `photos` bucket in Supabase Dashboard (Settings → Storage → New bucket → **Public**)
2. Create `documents` bucket in Supabase Dashboard (Settings → Storage → New bucket → **Private**)
3. Deploy code changes
4. Remove R2 env vars from Vercel: `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_URL`, `R2_BUCKET_PHOTOS`, `R2_BUCKET_DOCUMENTS`
5. Test photo upload/delete flow
6. Test document download flow
