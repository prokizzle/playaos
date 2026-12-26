# PlayaOS

Burning Man camp membership and administration portal.

## Development Setup

### Prerequisites

- Node.js 22.15+ (the OpenAPI export uses synchronous module hooks; CI runs Node 24)
- pnpm
- Supabase CLI
- Docker (for local Supabase)

### Getting Started

```bash
# Install dependencies
pnpm install

# Start local Supabase
supabase start

# Run migrations
supabase db reset

# Start dev server
pnpm dev
```

### Google Sign-In (local dev)

To use **Sign in with Google** locally, configure a Google OAuth client and set the required env vars. Step-by-step: [docs/guides/google-signin-local.md](docs/guides/google-signin-local.md).

### Supabase Auth Hook Configuration

**Required for production:** Enable the custom JWT claims hook to inject user roles into access tokens.

1. Go to [Supabase Dashboard](https://supabase.com/dashboard)
2. Select your project
3. Navigate to **Authentication > Hooks**
4. Enable **Customize Access Token (JWT) Claims**
5. Select the function: `public.custom_access_token_hook`
6. Save changes

This hook adds `user_role` and `user_status` claims to JWT tokens, enabling:
- Role hierarchy checks without DB queries
- Faster middleware execution
- RLS policies that use `get_user_role()` function

**Note:** Role changes take effect when the user's token refreshes (typically within 1 hour) or on re-login.

### Placeholder / default artwork (generic camp content)

The app uses default images for the camp logo, landing hero, and summer-camp hero when no custom assets are set. Generate these with **AWS Bedrock** (Titan or Nova) using the `bedrock` profile:

```bash
# Ensure AWS CLI has a profile named "bedrock" with Bedrock access
AWS_PROFILE=bedrock pnpm run generate:placeholders
# Or with Nova: npx tsx scripts/generate-placeholder-assets.ts --model=nova

# Hero only (pickleball court on playa, Nova via AWS CLI; overwrites hero-playa.webp):
./scripts/generate-hero-nova-cli.sh
# Or: AWS_PROFILE=bedrock ./scripts/generate-hero-nova-cli.sh
```

This writes `icon.webp`, `icon-512.webp`, `apple-icon.webp`, `hero-playa.webp`, and `summer-camp-hero-default.webp` into `public/`. They are used by default for generic camp content (layout, login, landing, summer camp events without a custom hero). The CLI script generates only the landing hero (pickleball court on the playa, no cacti) using Amazon Nova Canvas.

## Self-hosting

PlayaOS runs on a Supabase project (Postgres, Auth, Storage, Realtime) plus several Next.js apps. Production
uses Vercel, but each app is a standard Next.js build (`pnpm --filter <package> run build`).

1. **Supabase.** Create a project, then `supabase link` and `supabase db push` to apply `supabase/migrations/`.
   Enable the access-token hook (see *Supabase Auth Hook Configuration* above). Deploy the edge functions in
   `supabase/functions/` with `supabase functions deploy`.
2. **Apps.** Deploy one project per app: `apps/auth` (sign-in), `apps/portal` (per-camp portal on
   `{slug}.<domain>`), `apps/platform` (camp management on `app.<domain>`) and `services/api` (REST API). The root
   `src/` app is the marketing site and is optional.
3. **Environment.** Start from `apps/auth/.env.example`, `apps/portal/.env.example`,
   `apps/platform/.env.example` and `services/api/.env.example`. Every app needs:
   - `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, pointing at the same Supabase project.
   - `SUPABASE_SECRET_KEY` (server-only).
   - `DATABASE_URL` (privileged role) and `DATABASE_URL_RLS` (the `rls_client` role).
   - `NEXT_PUBLIC_BASE_DOMAIN`, set to your domain so the auth cookie is shared across subdomains.

   Integrations (email, payments, Sentry, Axiom) are optional and listed in each file. The root `.env.example`
   is a superset kept for the root app and is partly out of date.
4. **DNS.** Point `auth.`, `app.` and a wildcard `*.` record for camp subdomains at the matching apps, and add
   the auth app's callback URLs to the Supabase redirect allowlist.

## License

PlayaOS is licensed under the [GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`), unless a
package states otherwise.

These published npm packages are MIT-licensed instead, and each ships its own `LICENSE` file: `@playaos/api-client`,
`@playaos/mcp`, `@playaos/react`, `@playaos/sdk`, `@playaos/ui`, `@playaos/ui-default` and `@playaos/ui-kit`.
`@playaos/embed-sdk` declares no license yet.

## Testing

```bash
# Unit tests
pnpm test

# E2E tests (requires local Supabase running)
pnpm test:e2e
```

### E2E Test Users

Test users are seeded automatically when running `supabase db reset`:

| User Type | Email | Role |
|-----------|-------|------|
| Fresh Applicant | applicant-fresh@camp.local | applicant |
| Draft Applicant | applicant-draft@camp.local | applicant |
| Incomplete Member | member-incomplete@camp.local | member |
| Complete Member | member-complete@camp.local | member |
| Admin | admin@camp.local | admin |
| Super Admin | super-admin@camp.local | super_admin |

## Where to Start

New to the codebase? Here's where to look:

| Resource | What It Covers |
|----------|----------------|
| [CLAUDE.md](./CLAUDE.md) | Project conventions, patterns, and quick reference |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | Branch/PR workflow, definition of done |
| [.cursor/rules/](./.cursor/rules/) | Detailed pattern guides (server actions, testing, caching) |
| [docs/decisions/](./docs/decisions/) | Architecture Decision Records (ADRs) |
| [docs/plans/](./docs/plans/) | Implementation plans for features |
| [docs/runbook.md](./docs/runbook.md) | "When X breaks, check Y" — incident response guide |

### Key Entry Points

```
src/app/
  (portal)/admin/     # Admin pages (require admin role)
  (portal)/member/    # Member pages (require auth)
  (public)/           # Public pages (apply, login)
  api/                # REST API routes + cron jobs

src/lib/
  errors/             # Result<T>, withErrorHandling, error types
  cache/              # invalidate.* helpers (centralized revalidation)
  queries/            # Supabase query helpers (getProfileById, etc.)
  contracts/          # Business rule contracts (dues, shelters, etc.)
  email/              # Resend email client + templates
  cms/                # Payload CMS query helpers
```

## Architecture

### Role Hierarchy

```
super_admin > admin > member > applicant
```

- **super_admin**: Full access including system settings
- **admin**: Member management, application review
- **member**: Personal dashboard, shift signup
- **applicant**: Application wizard only
