# Runbook — Profile photo image transforms (PLA-333)

## What shipped

| Piece | Location |
|-------|----------|
| URL rewrite helper | `packages/portal-infra/src/storage/image-transform.ts` |
| Avatar wiring | `packages/portal-ui/src/ui/avatar.tsx` → `avatarImageUrl(..., size)` |
| Bucket + policies | `supabase/migrations/20260810060000_pla333_photos_bucket.sql` |

Avatars request:

```
…/storage/v1/render/image/public/photos/<key>?width=N&height=N&resize=cover&format=webp&quality=75
```

Requires **Supabase Pro** (imgproxy transforms). On Free tier, the render endpoint
404s/errors and Avatar falls back to Gravatar / initials via `onError`.

## Measuring members-list LCP

1. Deploy or run portal against a camp with many profile photos.
2. Open `/member/directory` (or admin members) in Chrome.
3. DevTools → Lighthouse → Mobile → Performance.
4. Record **LCP** before/after enabling transforms (compare full JPEG vs WebP 96px).
5. Optional: Network panel — image transfer size should drop substantially for avatars.

Transforms shrink decoded payload (square crop + WebP) without changing upload quality.

## Storage access model

- Bucket `photos` is **public** so the render CDN path works without a signed URL per tile.
- Portal directory pages remain auth-gated; policies allow `authenticated` SELECT/INSERT/UPDATE/DELETE on the bucket.
- Documents/exports stay on separate private buckets (`documents`, `signed-pdfs`).

## Original-photo uploads and request limits

The member profile UI uploads originals directly to storage through a signed URL.
Public API clients should use the same flow for originals up to 15 MiB (avatars up
to 5 MiB), using JPEG, PNG or WebP:

1. `POST /api/v1/members/me/photo/upload-url` with `contentType` and
   `kind: "original"` (`client.members.createPhotoUploadUrl` in the SDK).
2. PUT the image bytes directly to the returned `uploadUrl`, using that content type.
3. `POST /api/v1/members/me/photo` with `{ "originalKey": "<returned key>" }`
   (`client.members.setPhoto`). This preserves the existing avatar; an avatar must
   already exist. The server checks the stored object's ownership, type and size.

The older portal `/api/member/profile/photo` multipart endpoint is a small-file
compatibility route. Keep its **entire serialized request below 4 MB**, including
both images and multipart overhead. This is the supported client transport budget,
not an additional runtime validator. Its per-object checks do not make larger
request bodies deployable: [Vercel limits function request bodies to 4.5 MB](https://vercel.com/docs/functions/limitations#request-body-size)
and rejects oversized requests before the route runs. Use signed uploads for larger
images rather than sending originals through this endpoint.
