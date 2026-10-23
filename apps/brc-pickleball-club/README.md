This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

> Workspace app: run `pnpm --filter @playa-os/brc-pickleball-club dev` from the PlayaOS root (localhost:3300). See [scoped agent/development guidance](AGENTS.md) and the [workspace rollout plan](../../docs/plans/camp-sites-workspace-rollout.md).


## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## PlayaOS integration development

The current integration plan is [Beads `playa-j7g` and the route/credential audit](docs/plans/playaos-api-integration.md). [ADR-121](../../docs/decisions/121-brc-current-oauth-and-member-identity.md) replaces the imported custom-IdP assumptions with server-side current OAuth and API-resolved camp identity.

Use the workspace commands in [AGENTS.md](AGENTS.md), including the isolated app test runner. Copy `.env.example` to a local ignored environment file. Local sign-in uses port 3300 and requires that exact callback to be registered; production uses the existing apex `/auth/callback`. Provision server-only session key material before deploying this flow. Existing sensitive Vercel entries are not proof of working credentials. Member/admin workflow completion and authenticated staged/live verification remain release prerequisites; do not infer readiness from the public site or a successful build.
