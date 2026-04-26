# @playaos/api-client

Typed JavaScript/TypeScript client for the [PlayaOS](https://playaos.app) REST API.

## Installation

```bash
npm install @playaos/api-client
```

## Quick start

```typescript
import { createClient } from "@playaos/api-client";

const client = createClient({
  baseUrl: "https://your-camp.playaos.app",
  apiKey: "pk_live_...",
});

// List members
const members = await client.members.list();

// Filter by role
const admins = await client.members.list({ role: "admin" });

// Get a single member
const member = await client.members.get("uuid-here");

// List applications
const pending = await client.applications.list({ status: "pending", year: 2025 });

// List dues status
const dues = await client.dues.list({ year: 2025 });

// List shifts
const shifts = await client.shifts.list({ publishedOnly: true, year: 2025 });

// Get org config
const org = await client.org.get();
```

## Authentication

Generate an API key in **Admin → Settings → Developer**. Keys use the format `pk_live_*` and are scoped to specific resources.

Required scopes per endpoint:

| Endpoint | Scope |
|----------|-------|
| `members.list` / `members.get` | `members:read` |
| `applications.list` | `applications:read` |
| `dues.list` | `dues:read` |
| `shifts.list` | `shifts:read` |
| `org.get` | `org:read` |

## Error handling

```typescript
import { ApiClientError } from "@playaos/api-client";

try {
  const member = await client.members.get("nonexistent-id");
} catch (err) {
  if (err instanceof ApiClientError) {
    console.error(err.status, err.code, err.message);
    // 404, "NOT_FOUND", "Member not found"
  }
}
```

## MCP server

For AI agent access, use the companion [@playaos/mcp](https://www.npmjs.com/package/@playaos/mcp) package.
