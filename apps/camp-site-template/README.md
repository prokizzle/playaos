# Camp site template

A small camp website built only on the published PlayaOS contracts. Fork it, rename it, and point it
at your camp. It ships as **Example Camp**; nothing in it belongs to a real camp.

What you get:

- **Home**: your camp's name, tagline and description from PlayaOS, and the next published event.
- **Events**: published events with their camp dates, as a list and a month calendar.
- **Apply**: the PlayaOS apply form, embedded with your camp key.
- **Member sign-in**: PlayaOS accounts through OAuth with PKCE, in a sealed, httpOnly cookie.
- **Members**: a signed-in member's dashboard for one event (documents to sign, shifts, shelter,
  dates, meetings), with links to the full camp portal for everything else.
- **Mobile backend**: `/api/app/v1/{camp,events,me,dashboard}` for the camp mobile template. A native
  app cannot hold the org API key, so it sends the member's own token and this site makes the call.

It uses `@playaos/api-client`, `@playaos/embed-sdk` and `@playaos/ui-kit` only. It never reads the
PlayaOS database or any internal package.

## 1. Get credentials from PlayaOS

Ask platform staff (or your camp admin, in the PlayaOS platform console) for:

| Credential | Looks like | Where it is used |
|---|---|---|
| Org API key | `pk_live_…` | Server only (`PLAYAOS_API_KEY`). Needs `org:read` and `members:read`. |
| Camp key | `pk_live_…` | Browser (`NEXT_PUBLIC_PLAYAOS_CAMP_KEY`). Add this site's origin to its allowlist. |
| OAuth client | a client id | `PLAYAOS_OAUTH_CLIENT_ID`. Register `<your site>/auth/callback` as its redirect URI. |

The org API key acts for your whole camp. Never put it in a `NEXT_PUBLIC_*` variable, a client
component or a mobile app. `lib/playaos.ts` imports `server-only`, so importing it from client code
fails the build.

## 2. Configure

```bash
cp .env.example .env.local
```

| Variable | Required for | Notes |
|---|---|---|
| `NEXT_PUBLIC_CAMP_NAME` | branding | Defaults to "Example Camp". |
| `NEXT_PUBLIC_CAMP_SLUG` | branding | Lowercase letters, digits and hyphens. |
| `NEXT_PUBLIC_CAMP_ACCENT` | branding | Six-digit hex. Text on it is black or white, whichever reads better. |
| `NEXT_PUBLIC_SITE_URL` | sign-in | This site's origin, `https://` (plain `http://` only on localhost). |
| `PLAYAOS_API_URL` | camp data | Defaults to `https://api.playaos.app`. |
| `PLAYAOS_API_KEY` | camp data | Org API key. Server only. |
| `NEXT_PUBLIC_PLAYAOS_CAMP_KEY` | apply | Camp key. |
| `NEXT_PUBLIC_PLAYAOS_AUTH_URL` | sign-in | Defaults to `https://auth.playaos.app`. |
| `PLAYAOS_OAUTH_CLIENT_ID` | sign-in | |
| `PLAYAOS_OAUTH_CLIENT_SECRET` | sign-in | Only for a confidential client. |
| `SESSION_SECRET` | sign-in | At least 32 random characters: `openssl rand -base64 48`. |

Every variable is read per request, so `next build` works with none set. A page whose variables are
missing shows a "Configure your camp" notice that names them. When PlayaOS cannot answer, pages say
so; they never show an outage as an empty list.

## 3. Rebrand

- Colours: `NEXT_PUBLIC_CAMP_ACCENT`, plus the `camp` theme in `app/globals.css`.
- Mark: replace `public/mark.svg`.
- Words: the home page copy in `app/page.tsx` and the apply page intro in `app/apply/page.tsx`.

## 4. Run and deploy

```bash
pnpm --filter @playa-os/camp-site-template dev     # http://localhost:3400
pnpm --filter @playa-os/camp-site-template test
pnpm --filter @playa-os/camp-site-template build
```

Deploy anywhere that runs Next.js 16. Set the same variables there.

## Moving out of the monorepo

The `@playaos/*` packages resolve from this workspace (`workspace:*`) until they are published to
npm. In a fork outside the monorepo, replace each `workspace:*` with the published version and keep
`transpilePackages` in `next.config.ts` only if a package ships TypeScript source.
