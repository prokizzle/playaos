# Sanity CMS

Sanity is the current CMS for Waffles marketing pages. The external Storyblok CMS integration has been removed; the `src/lib/storyblok/*` namespace is legacy in-repo default content for portal/auth/email flows and does not fetch from Storyblok.

## What Sanity Powers

- Marketing routes under `src/app/(marketing)/*`.
- Embedded Studio at `/admin/studio`.
- Live preview and draft mode through `/api/sanity/preview` and `/api/sanity/disable-draft`.
- Signed webhook revalidation through `POST /api/sanity/revalidate`.

Portal pages such as apply, login, pay dues, and email templates still use in-repo default content. They are future candidates for Sanity, but are not edited in Sanity today.

## Environment Variables

| Variable | Required | Notes |
|---|---:|---|
| `NEXT_PUBLIC_SANITY_PROJECT_ID` | Production yes | Public Sanity project id. The code has a canonical fallback for builds, but production should set it explicitly. |
| `NEXT_PUBLIC_SANITY_DATASET` | Optional (default: `production`) | Dataset name. Set explicitly in production when using a non-default dataset. |
| `SANITY_API_READ_TOKEN` | Preview/live yes | Read/viewer token used by draft mode, Presentation, and Sanity Live. |
| `SANITY_WEBHOOK_SECRET` | Webhooks yes | Secret used by Sanity's signed webhook for `/api/sanity/revalidate`. |
| `NEXT_PUBLIC_MARKETING_SITE_ENABLED` | Yes (default: `false`) | Set to `true` to serve Sanity-backed marketing pages. When `false`, marketing routes may fall back to static content. |
| `NEXT_PUBLIC_SANITY_SHOW_VISION` | Optional | Set to `true` to show the GROQ query tool in production Studio builds. |
| `SANITY_STUDIO_BASE_PATH` | Hosted Studio only | Use `/` for `pnpm sanity:deploy` hosted Studio builds; embedded Studio defaults to `/admin/studio`. |
| `NEXT_PUBLIC_APP_URL` | Hosted Studio/preview | Used for absolute Presentation preview URLs when Studio is hosted separately. |

## Local Editing

1. Set the Sanity env vars in `.env.local`.
2. Start the app with `pnpm dev`.
3. Open `/admin/studio`.
4. Edit marketing documents and use Live preview to inspect changes.

The Studio schema lives under `src/sanity/schemas`. The custom Studio structure is in `src/sanity/deskStructure.ts`, and Presentation URL resolution is in `src/sanity/presentation/resolve.ts`.

## Fetching Content

Marketing page queries live in `src/lib/sanity/queries.ts`. Fetching is centralized through:

- `src/lib/sanity/client.ts` for regular server fetches.
- `src/lib/sanity/live.ts` for Sanity Live / Presentation-aware fetches.
- `src/lib/sanity/image.ts` for image URL generation.

Unauthorized Sanity responses are logged as warnings and return `null` marketing data so preview/draft misconfiguration does not break production rendering.

## Webhook Revalidation

Configure a Sanity webhook in Sanity Manage -> API -> Webhooks:

- URL: `https://<app-domain>/api/sanity/revalidate`
- Dataset: match `NEXT_PUBLIC_SANITY_DATASET`, usually `production`
- Secret: same value as `SANITY_WEBHOOK_SECRET`
- Trigger: document publish, unpublish, and delete

The route validates the signed webhook with `next-sanity/webhook` `parseBody`, then invalidates the configured marketing paths through `invalidate.marketingPaths()`.

## Hosted Studio

The embedded Studio runs at `/admin/studio`. If you deploy a hosted Studio with `pnpm sanity:deploy`, set:

```bash
SANITY_STUDIO_BASE_PATH=/
NEXT_PUBLIC_APP_URL=https://<app-domain>
```

This makes Presentation preview point back to the app instead of relative paths inside the hosted `*.sanity.studio` domain.
