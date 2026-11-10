# PlayaOS SDK — consumer example

A standalone Next.js app that demonstrates the `@playaos/sdk` drop-in components: `DuesStatusBadge` and `GivebutterPaymentWidget`. Deploy it to Vercel in one click to see the SDK running against your own camp.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Ffeeling-mindful%2Fplaya-os%2Ftree%2Fmain%2Fexamples%2Fsdk-consumer&env=NEXT_PUBLIC_PLAYAOS_API_KEY,NEXT_PUBLIC_PLAYAOS_ORG&envDescription=Get%20your%20API%20key%20from%20the%20PlayaOS%20admin%20portal%20under%20Settings%20%E2%86%92%20Integrations%20%E2%86%92%20API%20Keys&project-name=playaos-sdk-consumer&repository-name=playaos-sdk-consumer)

## What it shows

- `<PlayaOSProvider>` wired in `app/layout.tsx` — reads env vars; renders a friendly setup guide when they're missing
- `<DuesStatusBadge memberId={…} eventId={…}>` — live dues status pill for one event
- `<GivebutterPaymentWidget memberId={…}>` — modal checkout button

## Local setup

```bash
cp .env.example .env.local
# Fill in your values in .env.local

pnpm install
pnpm dev        # → http://localhost:3200
```

### Environment variables

| Variable | Description |
|---|---|
| `NEXT_PUBLIC_PLAYAOS_API_KEY` | Per-camp API key (`pk_live_*`). Find it under **Settings → Integrations → API Keys** in the PlayaOS admin portal. |
| `NEXT_PUBLIC_PLAYAOS_ORG` | Camp slug (e.g. `my-camp`). Same value you use for the PlayaOS subdomain. |

## Running inside the monorepo

This example is a pnpm workspace member. Build the SDK before starting the dev server:

```bash
pnpm build:packages
cd examples/sdk-consumer && pnpm dev
```

## SDK docs

Full API reference: [playaos.app/docs/sdks/sdk](https://playaos.app/docs/sdks/sdk)
