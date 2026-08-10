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
