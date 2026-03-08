# OG Tags Design — Marketing + Camp Pages

## Goal

Update Open Graph tags for both the static PlayaOS landing page and dynamic camp subdomain pages, so social shares render proper titles, descriptions, and images.

## Marketing Page OG (Static)

Generate a 1200x630 OG image with Nova Canvas + ImageMagick, committed as `public/marketing/og-playaos.png`.

Update `generateMetadata()` in `src/app/(external)/page.tsx` to branch on org resolution:
- No org (marketing page): title "PlayaOS — The operating system for Burning Man theme camps", hero copy as description, `/marketing/og-playaos.png` image, `summary_large_image` twitter card.
- Org resolved (camp landing): camp-branded title, dynamic OG image from sibling route.

## Dynamic Camp OG Image

`src/app/(external)/opengraph-image.tsx` — Next.js `ImageResponse` route (Node.js runtime).

- Resolves org from `x-org-host` header via `resolveOrgFromHost()`.
- No org → returns static PlayaOS marketing OG image (read from disk via dynamic `import("node:fs/promises")`).
- Org found → renders 1200x630 PNG: warm sunset gradient, camp name large white bold text, `{slug}.playaos.app` subtitle, "Powered by PlayaOS" small bottom-right.
- `force-dynamic` since it varies by hostname.
- Uses `runtime = "nodejs"` because it reads files from disk for the marketing fallback.
- Future: check CMS for override image before falling back to generated.

## Camp Page Metadata

Pages that get tailored OG metadata:
- **Camp landing** (`(external)/page.tsx`): camp name + type, dynamic OG image.
- **Apply page**: "Apply to join {camp name}" title.
- **Login page** (`(auth)/login/`): host-aware title (camp vs PlayaOS).
- **Booking pages** (`(public)/book/[slug]/`): existing dynamic title + OG image inheritance.

## Root Layout Cleanup

Strip camp-specific OG tags from root `metadata` in `layout.tsx`. Keep generic defaults: robots, icons, title template. Page-level `generateMetadata` handles OG content.

## Implementation Order

1. Generate PlayaOS marketing OG image (Nova Canvas + ImageMagick).
2. Clean up root layout metadata.
3. Create dynamic OG image route.
4. Update page-level metadata across key pages.
5. Validate with curl / OG debugger.
