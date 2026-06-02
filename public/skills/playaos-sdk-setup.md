# PlayaOS SDK setup

Wire PlayaOS into a camp's own web app. The primary, recommended path is to
fetch authenticated PlayaOS data from **your own server code** with
`@playaos/api-client`, then pass it to your UI. The `@playaos/sdk` client
drop-in components are an **optional, advanced** path for when you have a
browser-safe publishable key. Follow the steps in order.

> **The one rule that matters.** `PLAYAOS_API_KEY` is a server secret. Use it
> only in server code via `@playaos/api-client`. Never prefix it with
> `NEXT_PUBLIC_`, and never pass it to a client component. It must never reach
> the browser.

## 1. Install

```bash
pnpm add @playaos/sdk
```

The SDK requires React 19 or newer (`react >= 19.0.0`, a peer dependency). If
your app is on an older React, upgrade React first.

> Distribution note: `@playaos/sdk` is published through the PlayaOS package
> registry / workspace, not the public npm registry. If `pnpm add @playaos/sdk`
> can't resolve from the default registry, configure the PlayaOS registry (or
> install it as a workspace dependency) as directed by the PlayaOS console.

The server-side data path uses `@playaos/api-client` (a transitive dependency
of the SDK; install it directly if your server code imports it standalone):

```bash
pnpm add @playaos/api-client
```

## 2. Environment variables

The PlayaOS console pre-fills every value below on **Developer → SDK setup**.
Copy them from there. There are seven, split into two groups by exposure.

`PLAYAOS_API_KEY` is the only one you must create yourself — generate it on the
PlayaOS Developer page. Never commit it.

### Server-only — NEVER expose to the browser

These are secrets. Read them only in server code (route handlers, server
components, server actions). Do **not** prefix them with `NEXT_PUBLIC_` and do
**not** read them in a client component.

| Variable | Purpose |
|---|---|
| `PLAYAOS_API_KEY` | Per-camp API key (`pk_live_*`). Authenticates server-side API calls. Create it on the PlayaOS Developer page. |
| `PLAYAOS_CLIENT_SECRET` | OAuth client secret for the camp portal auth client. Required for SDK session persistence — enables refresh tokens so users stay logged in. Provision via the OAuth Clients page. |
| `PLAYAOS_API_BASE_URL` | Base URL of the camp's PlayaOS portal API. |
| `PLAYAOS_ORG_ID` | The camp's PlayaOS org id (UUID). |

### Public — safe to expose (must be `NEXT_PUBLIC_` in Next.js apps)

These are non-secret and intended to ship to the browser. In a Next.js app the
`NEXT_PUBLIC_` prefix is required so they're inlined into the client bundle.

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_PLAYAOS_CLIENT_ID` | OAuth client id for the camp portal auth client. |
| `NEXT_PUBLIC_PLAYAOS_ORG_SLUG` | The camp slug (e.g. `your-camp`). Used to derive the portal host. |
| `NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL` | PlayaOS auth base URL (defaults to `https://auth.playaos.app`). |

Example `.env` (placeholders only — fill from the console):

```bash
# Server-only — never expose to the browser
PLAYAOS_API_KEY=<create a key on the PlayaOS Developer page>
PLAYAOS_CLIENT_SECRET=<your OAuth client secret>
PLAYAOS_API_BASE_URL=https://your-camp.playaos.app
PLAYAOS_ORG_ID=00000000-0000-0000-0000-000000000000

# Public — safe to expose
NEXT_PUBLIC_PLAYAOS_CLIENT_ID=<your client id>
NEXT_PUBLIC_PLAYAOS_ORG_SLUG=your-camp
NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL=https://auth.playaos.app
```

## 3. Primary integration — server-side data access

Fetch authenticated PlayaOS data from **your own server code** using
`@playaos/api-client`. `createClient` takes the server secret and base URL,
both read from server-only env vars. This code runs **only on the server** —
`PLAYAOS_API_KEY` never reaches the browser. Pass the resulting data to your UI
as props.

### Next.js route handler (`app/api/members/route.ts`)

```ts
import { NextResponse } from "next/server";
import { createClient } from "@playaos/api-client";

// Fail fast if a required server var is missing, instead of silently
// sending an empty key/URL and getting a confusing 401 at request time.
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

export async function GET() {
  const client = createClient({
    apiKey: requireEnv("PLAYAOS_API_KEY"),
    baseUrl: requireEnv("PLAYAOS_API_BASE_URL"),
  });

  const members = await client.members.list({ status: "active" });
  return NextResponse.json(members);
}
```

### Next.js server component (`app/dues/page.tsx`)

```tsx
import { createClient } from "@playaos/api-client";
import { DuesTable } from "@/components/dues-table"; // your own client component

// reuse the requireEnv helper from the route-handler example above
export default async function DuesPage() {
  const client = createClient({
    apiKey: requireEnv("PLAYAOS_API_KEY"),
    baseUrl: requireEnv("PLAYAOS_API_BASE_URL"),
  });

  const dues = await client.dues.list({ year: 2026 });

  // `dues` is fetched on the server; pass it down as a serializable prop.
  return <DuesTable dues={dues} />;
}
```

Real client methods exposed by `createClient`:
`client.members.list(...)` / `client.members.get(id)`,
`client.applications.list(...)`, `client.dues.list(...)`,
`client.shifts.list(...)`, `client.org.get()`,
`client.payments.page(memberId, duesCollectionId?)`.

## 4. Optional — client drop-in components

The `@playaos/sdk` `<PlayaOSProvider>` mounts PlayaOS client widgets
(`<DuesStatusBadge>`, payment widgets) and exposes hooks via React context.
**`<PlayaOSProvider>` is a client component, so the `apiKey` you pass it ships
to the browser.** It therefore must be a **browser-safe / publishable** key —
**never** the `pk_live_*` server secret. Because authenticated data is better
fetched server-side (§3), treat this as optional and only use it when your camp
has issued a publishable key explicitly safe to expose.

`<PlayaOSProvider>` accepts these props:

| Prop | Required | Notes |
|---|---|---|
| `apiKey` | yes | **Browser-safe / publishable** key. Must NOT be the `PLAYAOS_API_KEY` server secret. |
| `organization` | yes | The camp slug (`NEXT_PUBLIC_PLAYAOS_ORG_SLUG`). Derives the portal host. |
| `clientId` | no | OAuth client id (`NEXT_PUBLIC_PLAYAOS_CLIENT_ID`). |
| `authBaseUrl` | no | Auth base URL (`NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL`); defaults to `https://auth.playaos.app`. |
| `baseUrl` | no | Override the derived portal API URL (staging / self-hosted / local dev). |
| `orgId` | no | Camp org id UUID. Do **not** pass the server-only `PLAYAOS_ORG_ID` here. |
| `appearance` | no | Visual overrides for descendant drop-in components. |

If you mount the Provider, wrap the app root once:

```tsx
import { PlayaOSProvider } from "@playaos/sdk";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <PlayaOSProvider
          // Browser-safe publishable key your camp obtains for client use.
          // NEVER the PLAYAOS_API_KEY server secret.
          apiKey={process.env.NEXT_PUBLIC_PLAYAOS_PUBLISHABLE_KEY ?? ""}
          organization={process.env.NEXT_PUBLIC_PLAYAOS_ORG_SLUG ?? ""}
          clientId={process.env.NEXT_PUBLIC_PLAYAOS_CLIENT_ID}
          authBaseUrl={process.env.NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL}
        >
          {children}
        </PlayaOSProvider>
      </body>
    </html>
  );
}
```

The `organization`, `clientId`, and `authBaseUrl` props (host derivation and
auth-flow client id) carry no secret and are useful regardless.

## 5. Example usage

### Server-proxy path (recommended)

Render server-fetched data through your own component. The page in §3 fetches
`dues` on the server and passes it to a client component you own:

```tsx
"use client";

import type { DuesStatus } from "@playaos/api-client";

export function DuesTable({ dues }: { dues: DuesStatus[] }) {
  return (
    <ul>
      {dues.map((d) => (
        <li key={d.userId ?? "unknown"}>{d.userId}: {d.paymentStatus}</li>
      ))}
    </ul>
  );
}
```

No PlayaOS key reaches the browser — the component only receives already-fetched
data.

### Optional client path

If you mounted `<PlayaOSProvider>` (§4), `<DuesStatusBadge>` reads a member's
dues status and renders a colored pill (`Paid`, `Partial`, `Unpaid`, `No dues`).
It must be a descendant of the Provider:

```tsx
"use client";

import { DuesStatusBadge } from "@playaos/sdk";

export function MemberRow({ memberId }: { memberId: string }) {
  return (
    <div>
      Dues: <DuesStatusBadge memberId={memberId} />
    </div>
  );
}
```

To drive your own UI off the same data, use the `useDuesStatus` hook directly.
It returns a discriminated union — narrow on `status` before reading `data`:

```tsx
"use client";

import { useDuesStatus } from "@playaos/sdk";

export function DuesSummary({ memberId }: { memberId: string }) {
  const dues = useDuesStatus(memberId);

  if (dues.status === "idle" || dues.status === "loading") return <span>Loading…</span>;
  if (dues.status === "error") return <button onClick={() => dues.refetch()}>Retry</button>;
  return <span>{dues.data.length} dues record(s)</span>;
}
```

Other exported client drop-in components: `<GivebutterPaymentWidget>` and
`<CrowdedPaymentWidget>` (payment flows). Other exported hooks: `useRealtime`,
`useAppearance`, and `usePlayaOSContext`.

## 6. Verify

- [ ] The four server-only secrets have no `NEXT_PUBLIC_` prefix on
      `PLAYAOS_API_KEY`, `PLAYAOS_CLIENT_SECRET`, `PLAYAOS_API_BASE_URL`, or `PLAYAOS_ORG_ID`.
- [ ] `PLAYAOS_API_KEY` is read only in server code (route handlers, server
      components, server actions) via `@playaos/api-client`, and never appears
      in the browser's built JS bundle (search the network/sources tab to
      confirm).
- [ ] Your server fetch (`createClient(...).members.list()` / `dues.list()`)
      returns data, and that data renders in your UI.
- [ ] (Optional) If you mounted `<PlayaOSProvider>`, it wraps the app root with
      a browser-safe publishable `apiKey` (never the server secret), and the app
      boots without a "used outside `<PlayaOSProvider>`" runtime error.
