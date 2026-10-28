# EAS OTA Updates and Environment Variables

OTA updates are built with `EXPO_PUBLIC_*` env vars inlined at publish time. If those come from local `.env` (e.g. `.env.development` with localhost), the update will point the app at localhost and break API/Supabase for users.

## Use EAS Environment Variables

All OTA workflows use an **EAS environment** so the update bundle is built with variables from EAS, not from local files:

- **Preview updates** (manual “Publish Main (Preview) Update (Manual)” or “Publish Preview Update”): `environment: preview`
- **Production updates** (automated “Expo OTA Production Update” on `main` or manual “Publish Production Update”): `environment: production`

Set variables in [Expo dashboard](https://expo.dev) → your project → **Environment variables**, or via CLI:

```bash
# Example: set preview Supabase URL (use your real preview/staging URL)
eas env:create --name EXPO_PUBLIC_SUPABASE_URL --value "https://your-project.supabase.co" --environment preview --visibility plainText
```

## Required variables for preview (manual preview OTA)

At minimum, set these for the **preview** environment so manual preview OTAs never use localhost:

| Variable | Description |
|----------|-------------|
| `EXPO_PUBLIC_SUPABASE_URL` | Preview/staging Supabase URL (not `http://127.0.0.1:54321`) |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key for that project |
| `EXPO_PUBLIC_API_BASE_URL` | Edge Functions base URL (e.g. `https://your-project.supabase.co/functions/v1`) |
| `EXPO_PUBLIC_ADMIN_BASE_URL` | Admin app URL (e.g. `https://preview.wafflecamp.com`) |

Optional: `EXPO_PUBLIC_SENTRY_DSN` if Sentry is enabled for the app.

## Workflows

| Workflow | Trigger | Channel | Environment |
|----------|---------|---------|-------------|
| **Expo Production Build** (GitHub Actions) | Runs on push to `main` and manual run; build steps execute only when build-requiring files changed (or when manually dispatched) | n/a (binary build) | `production` profile |
| **Expo OTA Production Update** (GitHub Actions) | Runs on push to `main` and manual run; OTA publish steps execute only when build-requiring files did **not** change (or when manually dispatched) | `production` | `production` |
| **Publish Main (Preview) Update (Manual)** | Manual only | `preview` | `preview` |
| **Publish Preview Update** | Manual only | `preview` | `preview` |
| **Publish Production Update** | Manual only | `production` | `production` |

## Local OTA (avoid for shared channels)

If you run `eas update` locally without `--environment`, it uses your local `.env` files. That can push localhost into the bundle. Prefer:

- Run **Publish Main (Preview) Update (Manual)** (or **Publish Preview Update**) manually, or
- Run manually with an environment:  
  `eas update --channel preview --environment preview`
