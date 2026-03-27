# Supabase Storage Migration — Design Spec

**Issue:** PLA-164
**Date:** 2026-03-27
**Status:** Approved

## Goal

Replace Cloudflare R2 with Supabase Storage for profile photos and documents. Clean swap — no existing files in R2 to migrate. Adds image transform support for thumbnails.

## Supabase Storage Buckets

- `photos` — **public** bucket for profile photos. Public URLs served via Supabase CDN.
- `documents` — **private** bucket for waivers/docs. Access via signed download URLs.

## Storage Client: `src/lib/storage/client.ts`

Replace S3/R2 client with Supabase Storage. Functions:

- `uploadFile(bucket, path, file, contentType)` — server-side upload via `supabase.storage.from(bucket).upload()`
- `deleteFile(bucket, path)` — `supabase.storage.from(bucket).remove([path])`
- `getPublicUrl(bucket, path)` — `supabase.storage.from(bucket).getPublicUrl(path)`
- `getSignedDownloadUrl(bucket, path, expiresIn?)` — `supabase.storage.from(bucket).createSignedUrl(path, expiresIn)`
- `getTransformedUrl(bucket, path, options)` — `supabase.storage.from(bucket).getPublicUrl(path, { transform: { width, height } })` for thumbnails
- `createSignedUploadUrl(bucket, path)` — `supabase.storage.from(bucket).createSignedUploadUrl(path)` for client-side document uploads

All functions use `createServerSupabaseClient()` (service_role key) from `src/lib/supabase/server.ts`.

## Profile Photo Upload Flow (Avatar Crop)

1. Client: user selects photo, crop tool produces a cropped blob
2. Client: `POST /api/member/profile/photo` with FormData containing cropped blob
3. Server: validates file type (JPEG, PNG, WebP) and size (5MB max)
4. Server: `uploadFile('photos', key, file, contentType)` where key is `{userId}.{ext}`
5. Server: `getPublicUrl('photos', key)` → stores URL in `profiles.profilePhotoPath`
6. Server: if previous photo existed, `deleteFile('photos', oldKey)` to clean up
7. Server: returns `{ avatarUrl }` to client

## Presigned Upload URL Route

`POST /api/storage/upload-url` — for client-side document uploads (non-photo).

- Validates bucket name (`photos` or `documents`)
- Calls `createSignedUploadUrl(bucket, key)` instead of S3 presigned URL
- Returns `{ url, key, token }` for client-side PUT

## Shared Package: `packages/shared/src/storage.ts`

Update to use Supabase Storage with the same pattern. This is used by the API service (`services/api`). Uses `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` env vars directly (no `createServerSupabaseClient` since it's outside Next.js).

## Files to Modify

- `src/lib/storage/client.ts` — complete rewrite from S3 to Supabase Storage
- `src/app/api/member/profile/photo/route.ts` — simplify upload (no presigned URL relay)
- `src/app/api/storage/upload-url/route.ts` — use Supabase signed upload URL
- `src/app/(app)/(portal)/member/profile/actions.ts` — update any storage references
- `src/app/(app)/(portal)/member/documents/actions.ts` — update storage references
- `src/app/(app)/(portal)/admin/documents/actions.ts` — update storage references
- `packages/shared/src/storage.ts` — rewrite from S3 to Supabase
- `src/app/api/member/profile/photo/route.test.ts` — update mocks

## Dependencies to Remove

- `@aws-sdk/client-s3`
- `@aws-sdk/s3-request-presigner`

## Env Vars

**Remove:** `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_URL`, `R2_BUCKET_PHOTOS`, `R2_BUCKET_DOCUMENTS`

**Already set:** `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`

## Image Transforms

`getTransformedUrl(bucket, path, { width, height })` returns a Supabase transform URL. Use cases:

- 150x150 avatar thumbnails in member list
- 400x400 profile page avatar
- Original size for full-screen view

Transforms are computed on-the-fly by Supabase CDN (Pro tier feature).

## Testing

- Mock `createServerSupabaseClient` with a fake `storage.from()` chain
- Photo route tests: verify upload, delete, public URL generation
- Existing test patterns preserved (FormData upload, auth mocking)

## Rollout

1. Create `photos` and `documents` buckets in Supabase dashboard (photos = public, documents = private)
2. Deploy code changes
3. Remove R2 env vars from Vercel
4. Remove `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` from package.json
