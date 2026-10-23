# Historical standalone SSL development setup

The files below are retained as reference from the standalone repository. Supported workspace development uses `pnpm --filter @playa-os/wafflecamp dev` from the PlayaOS root. The standalone Docker image does not include workspace dependencies; its `dev:docker` command has been removed.

This setup provides a production-like local development environment with:
- **Custom domain**: `local.wafflecamp.com` and subdomains
- **SSL/HTTPS**: Trusted local certificates via mkcert
- **No port numbers**: Runs on standard HTTPS port 443
- **Supabase proxies**: Access Supabase services via HTTPS subdomains

## Quick Start

### Option 1: Native (Recommended)
```bash
# One-time setup (installs mkcert, Caddy, generates certs)
pnpm dev:setup

# Start Supabase (in a separate terminal)
supabase start

# Start the dev environment
pnpm dev:local
```

## Available URLs

| URL | Service |
|-----|---------|
| **https://local.wafflecamp.com** | Next.js app |
| https://api.local.wafflecamp.com | Supabase API |
| https://studio.local.wafflecamp.com | Supabase Studio |
| https://mail.local.wafflecamp.com | Email testing (Inbucket) |

## What Gets Installed

| Tool | Purpose |
|------|---------|
| **mkcert** | Creates locally-trusted SSL certificates |
| **Caddy** | Reverse proxy that handles HTTPS termination |

## How It Works

```
Browser (https://local.wafflecamp.com)
    ↓
Caddy (port 443, SSL termination)
    ↓
Next.js (port 3000, HTTP)

Browser (https://api.local.wafflecamp.com)
    ↓
Caddy → Supabase API (port 54321)

Browser (https://studio.local.wafflecamp.com)
    ↓
Caddy → Supabase Studio (port 54323)
```

1. **mkcert** creates a local Certificate Authority (CA) and installs it in your browser's trust store
2. Certificates are generated for `local.wafflecamp.com` and `*.local.wafflecamp.com`
3. **Caddy** listens on port 443, terminates SSL, and proxies to local services
4. Your browser trusts the certificate because the CA is trusted

## Files

```
.local-dev/
├── Caddyfile           # Caddy reverse proxy config
├── setup.sh            # One-time setup script
├── start.sh            # Starts both Next.js and Caddy
├── certs/              # Generated certificates (gitignored)
│   ├── local.wafflecamp.com.pem
│   └── local.wafflecamp.com-key.pem
└── README.md           # This file
```

## Troubleshooting

### "Permission denied" on port 443
Caddy needs sudo to bind to port 443. The start script handles this, but you may be prompted for your password.

### Certificate not trusted
Re-run the setup to reinstall the root CA:
```bash
mkcert -install
```

### Port 443 already in use
Stop any existing web servers:
```bash
sudo lsof -i :443  # Find what's using port 443
sudo kill <PID>    # Kill it
```

### /etc/hosts entry missing
The setup script adds all required entries, but you can manually add:
```bash
echo "127.0.0.1   local.wafflecamp.com" | sudo tee -a /etc/hosts
echo "127.0.0.1   api.local.wafflecamp.com" | sudo tee -a /etc/hosts
echo "127.0.0.1   studio.local.wafflecamp.com" | sudo tee -a /etc/hosts
echo "127.0.0.1   mail.local.wafflecamp.com" | sudo tee -a /etc/hosts
```

## Google OAuth Setup

For Google sign-in to work with the local SSL setup:

1. Go to [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
2. Edit your OAuth 2.0 Client ID
3. Add `https://local.wafflecamp.com` to Authorized JavaScript origins
4. Add `https://api.local.wafflecamp.com/auth/v1/callback` to Authorized redirect URIs

## Environment Variables

When using the local SSL setup, update your `.env.local`:

```bash
# Use HTTPS URLs for local SSL development
NEXT_PUBLIC_SUPABASE_URL=https://api.local.wafflecamp.com
NEXT_PUBLIC_APP_URL=https://local.wafflecamp.com
```

## Supabase Auth Redirect (Production)

For production Supabase, add `https://local.wafflecamp.com` to your Supabase project's redirect URLs:
1. Go to Supabase Dashboard → Authentication → URL Configuration
2. Add `https://local.wafflecamp.com/**` to Redirect URLs
