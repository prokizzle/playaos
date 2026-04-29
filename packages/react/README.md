# @playaos/react

React hooks for [PlayaOS](https://playaos.app) — wrap your app in a provider and query members, dues, shifts, applications, and org config with full TypeScript types.

## Install

```bash
npm install @playaos/react @playaos/api-client @tanstack/react-query
```

## Quick Start

```tsx
import { createClient } from "@playaos/api-client";
import { QueryClient } from "@tanstack/react-query";
import { PlayaOSProvider, useMembers } from "@playaos/react";

const client = createClient({
  baseUrl: "https://your-camp.playaos.app",
  apiKey: "pk_live_...",
});

const queryClient = new QueryClient();

function App() {
  return (
    <PlayaOSProvider client={client} queryClient={queryClient}>
      <MemberList />
    </PlayaOSProvider>
  );
}

function MemberList() {
  const { data: members, isPending, isError } = useMembers();

  if (isPending) return <p>Loading…</p>;
  if (isError) return <p>Failed to load members.</p>;

  return (
    <ul>
      {members.map((m) => (
        <li key={m.id}>{m.name ?? m.email}</li>
      ))}
    </ul>
  );
}
```

## Hooks

| Hook | Returns | staleTime |
|------|---------|-----------|
| `useMembers(params?)` | `Member[]` | 30s |
| `useMember(id)` | `Member` | 30s |
| `useApplications(params?)` | `Application[]` | 30s |
| `useDues(params?)` | `DuesStatus[]` | 10s |
| `useShifts(params?)` | `Shift[]` | 30s |
| `useOrg()` | `OrgConfig` | 5min |

All hooks return `UseQueryResult<T, ApiClientError>` — branch on `error.status` or `error.code` for typed error handling.

## Query Keys

All keys follow the stable shape `["@playaos", resource, method, params]`. Import the `keys` factory to invalidate programmatically:

```ts
import { keys } from "@playaos/react";

// Invalidate all PlayaOS queries
queryClient.invalidateQueries({ queryKey: ["@playaos"] });

// Invalidate only members
queryClient.invalidateQueries({ queryKey: keys.members.all() });
```

## Provider

`<PlayaOSProvider>` accepts:

- `client` (required) — a `PlayaOSClient` from `@playaos/api-client`
- `queryClient` (optional) — bring your own `QueryClient`; defaults to a shared singleton

If `queryClient` is omitted, a singleton is created on first render and reused. Pass your own for SSR or test isolation.
