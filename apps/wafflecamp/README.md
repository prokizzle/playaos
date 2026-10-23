# Waffles Admin

> Workspace app: run `pnpm --filter @playa-os/wafflecamp dev` from the PlayaOS root (localhost:3200). See [scoped agent/development guidance](AGENTS.md) and the [workspace rollout plan](../../docs/plans/camp-sites-workspace-rollout.md).


Camp Waffles & Hugs membership and administration portal.

## Development Setup

### Prerequisites

- Node.js 20+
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
| Fresh Applicant | applicant-fresh@waffles.local | applicant |
| Draft Applicant | applicant-draft@waffles.local | applicant |
| Incomplete Member | member-incomplete@waffles.local | member |
| Complete Member | member-complete@waffles.local | member |
| Admin | admin@waffles.local | admin |
| Super Admin | super-admin@waffles.local | super_admin |

## Where to Start

New to the codebase? Here's where to look:

| Resource | What It Covers |
|----------|----------------|
| [CLAUDE.md](./CLAUDE.md) | Project conventions, patterns, and quick reference |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | Branch/PR workflow, definition of done |
| [.cursor/rules/](./.cursor/rules/) | Detailed pattern guides (server actions, testing, caching) |
| [docs/decisions/](./docs/decisions/) | Architecture Decision Records (ADRs) |
| [docs/guides/sanity-cms.md](./docs/guides/sanity-cms.md) | Sanity CMS setup, Studio, preview, and revalidation |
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
  sanity/             # Sanity CMS client, live fetch, images, and queries
  storyblok/          # Legacy in-repo content defaults; no external CMS fetch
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
