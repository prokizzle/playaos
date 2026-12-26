# Camp mobile template

A small Expo (React Native) app for a camp's members. Fork it, rename it, and point it at your camp.
It ships as **Example Camp**; nothing in it belongs to a real camp.

What you get:

- **Events**: your camp's published events and their dates.
- **Member sign-in**: PlayaOS accounts through OAuth with PKCE, as a public client. Tokens are kept
  in the device's secure store (Keychain or Keystore) and refreshed before they expire.
- **Profile**: the signed-in member's name and their dashboard for one event (documents to sign,
  shifts, shelter, meetings, important dates). When the camp runs several events, the member picks one.

## How it fits together

```
phone app ──(member's access token)──▶ your camp site ──(org API key)──▶ PlayaOS API
          ◀── OAuth with PKCE ────────▶ PlayaOS auth app
```

A phone app cannot keep a secret, so it never holds the org API key or an OAuth client secret. It
reads camp data through a deployment of the **camp site template** (`apps/camp-site-template`),
which serves `/api/app/v1/{camp,events,me,dashboard}`. The site checks the member's token with
PlayaOS and confirms the member belongs to its camp before it answers. Deploy the site first.

The app has no internal PlayaOS dependency at all. It validates every response itself (`lib/schemas.ts`),
so a backend it does not understand shows "unavailable" instead of crashing a screen.

## 1. Get credentials from PlayaOS

Ask platform staff (or your camp admin, in the PlayaOS platform console) for a **public** OAuth
client (PKCE, no client secret). Register exactly one redirect URI on it:
`<your scheme>://auth/callback`, for example `examplecamp://auth/callback`.

## 2. Configure

```bash
cp .env.example .env
```

| Variable | Required | Notes |
|---|---|---|
| `EXPO_PUBLIC_CAMP_NAME` | no | Defaults to "Example Camp". Also the app's display name. |
| `EXPO_PUBLIC_CAMP_ACCENT` | no | Six-digit hex for buttons and highlights. |
| `EXPO_PUBLIC_APP_SCHEME` | no | Deep-link scheme, defaults to `examplecamp`. Lowercase. |
| `EXPO_PUBLIC_BUNDLE_ID` | no | iOS bundle id and Android package, defaults to `org.example.camp`. |
| `EXPO_PUBLIC_CAMP_SITE_URL` | yes | Origin of your camp site deployment. `https://`; `http://` only for `localhost`, `127.0.0.1` and `10.0.2.2`. |
| `EXPO_PUBLIC_PLAYAOS_AUTH_URL` | no | Defaults to `https://auth.playaos.app`. |
| `EXPO_PUBLIC_PLAYAOS_CLIENT_ID` | yes | The public OAuth client's id. |

`EXPO_PUBLIC_*` values are compiled into the app, so none of them may be secret
(`lib/no-secrets.test.ts` fails if a server credential appears in the source). When a required value
is missing, the screens show a "Configure your camp" notice that names it.

## 3. Rebrand

- Name, colour, scheme and bundle id: the variables above.
- Icon: replace `assets/icon.png` (1024 × 1024) and `assets/splash-icon.png`; `assets/favicon.png`
  is the web favicon. The shipped images are plain generated placeholders.
- Screens live in `app/`; shared pieces in `components/`.

## 4. Run and test

From the repository root:

```bash
pnpm --filter @playa-os/camp-mobile-template start      # Expo dev server
pnpm --filter @playa-os/camp-mobile-template lint
pnpm --filter @playa-os/camp-mobile-template typecheck
pnpm --filter @playa-os/camp-mobile-template test
pnpm --filter @playa-os/camp-mobile-template check:expo # dependency versions match the Expo SDK
pnpm --filter @playa-os/camp-mobile-template build      # expo export for iOS, Android and web
```

Unit tests cover the logic in `lib/` (configuration, PKCE, token refresh, the API client, secure
storage). Screens need a simulator or device.

## 5. Ship it

This template has no EAS project, release workflow or store metadata; add your own with
`eas init` and `eas build` in your fork. Set the `EXPO_PUBLIC_*` variables in your EAS environment.

## Moving out of the monorepo

The app depends on no `@playaos/*` package, so a fork can copy this directory on its own. Keep the
Expo SDK versions together (`expo install --check` tells you when they drift).
