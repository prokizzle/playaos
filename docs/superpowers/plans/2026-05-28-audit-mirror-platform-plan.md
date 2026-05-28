# Audit mirror at the platform level — implementation plan

**Spec:** `docs/superpowers/specs/2026-05-28-audit-mirror-platform-design.md`
**Branch:** `feat/org-migration-plans`
**Repo:** `.worktrees/org-migration-plans`

## Goal

Add a **read-only org-security audit view** at the platform console (`/orgs/[orgId]/audit`) that mirrors the portal's operational audit. It renders the shared `AuditTimeline` (email + webhook activity) for the **target org** named in the route, gated by **super_admin of that org**. The portal `/admin/audit` stays untouched. No mutations anywhere.

## Architecture facts established by reading the code

These are load-bearing; they shaped the task breakdown.

- **`AuditTimeline` is not importable by platform today.** It lives in `packages/portal-ui/src/admin/audit-timeline.tsx` (package `@playa-os/portal-ui`). `apps/platform/package.json` does **not** depend on `@playa-os/portal-ui` — it depends on `@playaos/ui-kit`, `@playaos/ui`, `@playaos/api-client`, `@playa-os/db`. The spec flags this: prefer **promotion over duplication**. → Task 1 promotes `AuditTimeline` into `@playaos/ui-kit` (single root barrel export, `.` only) and re-points portal's import. The component depends on `date-fns` (`formatDistanceToNow`) + `lucide-react` icons — both must be added to `@playaos/ui-kit` deps (it has neither today).
- **`AuditTimeline` accepts exactly two props today:** `emailLogs: EmailLogEntry[]`, `webhookLogs: WebhookLogEntry[]` (plus optional `limit`). `EmailLogEntry` = `{ id, email_type, subject, sent_at, opened_at, clicked_at, user? }`; `WebhookLogEntry` = `{ id, provider, event_type, processing_status, error_message, created_at }` (snake_case). The `audit.list` output must map DB rows (camelCase) → these shapes. Adding `application_audit_logs` is **out of scope** (would require extending the component).
- **Canonical platform pattern — no tRPC for this slice.** Confirmed against `apps/platform/src/app/orgs/[orgId]/integrations/actions.ts` + `apps/platform/src/lib/platform-auth.ts`: the platform reads via `db` from `@playa-os/db` directly in server components / server actions and gates on `requireOrgAccess(orgId, user.id)`. There is **no** server-side tRPC caller in platform and this slice does NOT add one. → Task 2 confirms reuse of the shared `requireOrgAccess` helper (defined in the org-admins plan). → Task 3 is a platform audit **data lib** (`getOrgAuditTimeline(orgId)`) that queries `emailLogs` + `webhookLogs` scoped by `orgId` and maps DB rows (camelCase) → the snake_case component shapes. (Existing `services/api` tRPC routers stay as-is for the portal/MCP runtime.)
- **Platform data-lib tests `vi.mock("@playa-os/db")`** with a fake `db` exposing the query chain, and mock `@/lib/platform-auth` for `requireOrgAccess`. No `createCaller`, no tRPC context.
- **Schema (no changes):** `emailLogs` (`packages/db/src/schema/schema.ts:1908`) has `id, emailType, subject, sentAt, openedAt, clickedAt, userId, orgId`. `webhookLogs` (`:4262`) has `id, provider, eventType, processingStatus, errorMessage, createdAt, orgId`. Both `orgId` are `notNull`. The portal page reads `emailLogs` with a `profile` relation for the recipient name (`relations.ts` `emailLogsRelations.profile`).
- **Platform reads `db` (`@playa-os/db`) directly in server components today** (`apps/platform/src/app/orgs/[orgId]/integrations/page.tsx`). The spec's stated convention "platform→tRPC→dbAdmin (read)" is WRONG — the real pattern is `db`-direct in server actions/components gated by `requireOrgAccess`. → No `@playa-os/api` export, no tRPC caller. The page (Task 4) calls the Task 3 data lib (`getOrgAuditTimeline`) directly after `requireOrgAccess`.
- **Portal `/admin/audit` stays UNCHANGED** except for the one-line import swap in Task 1 (`@playa-os/portal-ui/admin/audit-timeline` → `@playaos/ui-kit`). Its server-side load + admin gate are not touched. (Spec: portal audit is the operational view and must not move.)

## Verification (run after every task that touches the named package)

| Touched | Run |
|---|---|
| any TS | `npx biome check <changed-paths>` |
| any package with tests | `pnpm --filter <pkg> exec vitest run <test-file>` |
| `packages/ui-kit/**` | `pnpm --filter @playaos/ui-kit build` (refresh `dist/` so consumers resolve new types) |
| `apps/platform/**` or `packages/ui-kit` consumed there | `pnpm --filter @playa-os/platform run build` |

Final gate before PR (all must pass): `npx biome check`; `pnpm test -- --run --pool=forks`; `pnpm --filter @playa-os/platform run build`.

---

## Task 1 — Promote `AuditTimeline` into `@playaos/ui-kit`

Move the component into the shared kit so both portal and platform render it identically. The component is already `"use client"` and self-contained (no portal-data/infra imports), so it ports cleanly.

**Files:**
- `packages/ui-kit/src/admin/audit-timeline.tsx` (new — moved component)
- `packages/ui-kit/src/admin/audit-timeline.test.tsx` (new — failing test first)
- `packages/ui-kit/src/index.ts` (add export)
- `packages/ui-kit/package.json` (add `date-fns` + `lucide-react` deps)
- `packages/portal-ui/src/admin/audit-timeline.tsx` (delete — re-exported from kit, or removed entirely)
- `apps/portal/src/app/admin/audit/page.tsx` (swap import only)

**Steps:**

- [ ] **Write failing test** `packages/ui-kit/src/admin/audit-timeline.test.tsx` (full code — note `@vitest-environment jsdom` is the kit default, no directive needed; the kit currently has `tokens.test.ts` only, so confirm `@testing-library/react` + `jsdom` are available via the workspace — if the test runner reports them missing, add them to `packages/ui-kit` devDependencies as part of this step):

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AuditTimeline } from "./audit-timeline.js";

describe("AuditTimeline (ui-kit)", () => {
  it("renders the empty state when both sources are empty", () => {
    render(<AuditTimeline emailLogs={[]} webhookLogs={[]} />);
    expect(screen.getByText("No audit events recorded yet.")).toBeInTheDocument();
  });

  it("renders an email event with its subject and recipient", () => {
    render(
      <AuditTimeline
        emailLogs={[
          {
            id: "e1",
            email_type: "member_approved",
            subject: "You're approved",
            sent_at: "2026-05-28T10:00:00.000Z",
            opened_at: "2026-05-28T10:05:00.000Z",
            clicked_at: null,
            user: { name: "Ada Lovelace" },
          },
        ]}
        webhookLogs={[]}
      />,
    );
    expect(screen.getByText("You're approved")).toBeInTheDocument();
    expect(screen.getByText("member_approved")).toBeInTheDocument();
    expect(screen.getByText("Opened")).toBeInTheDocument();
    expect(screen.getByText("To: Ada Lovelace")).toBeInTheDocument();
  });

  it("renders a webhook event with provider, status, and error", () => {
    render(
      <AuditTimeline
        emailLogs={[]}
        webhookLogs={[
          {
            id: "w1",
            provider: "givebutter",
            event_type: "donation.created",
            processing_status: "failed",
            error_message: "boom",
            created_at: "2026-05-28T11:00:00.000Z",
          },
        ]}
      />,
    );
    expect(screen.getByText("donation.created")).toBeInTheDocument();
    expect(screen.getByText("givebutter")).toBeInTheDocument();
    expect(screen.getByText("failed")).toBeInTheDocument();
    expect(screen.getByText("boom")).toBeInTheDocument();
  });

  it("sorts newest-first across both sources and honors limit", () => {
    render(
      <AuditTimeline
        limit={1}
        emailLogs={[
          {
            id: "old",
            email_type: "x",
            subject: "older email",
            sent_at: "2026-05-28T09:00:00.000Z",
            opened_at: null,
            clicked_at: null,
            user: null,
          },
        ]}
        webhookLogs={[
          {
            id: "new",
            provider: "stripe",
            event_type: "newer.webhook",
            processing_status: "processed",
            error_message: null,
            created_at: "2026-05-28T12:00:00.000Z",
          },
        ]}
      />,
    );
    expect(screen.getByText("newer.webhook")).toBeInTheDocument();
    expect(screen.queryByText("older email")).not.toBeInTheDocument();
  });
});
```

- [ ] **Run — fails** (module not found): `pnpm --filter @playaos/ui-kit exec vitest run src/admin/audit-timeline.test.tsx`
- [ ] **Add deps** to `packages/ui-kit/package.json` `dependencies`: `"date-fns": "^4.3.0"`, `"lucide-react": "^1.16.0"` (versions matched to `packages/portal-ui/package.json`). Run `pnpm install`.
- [ ] **Create** `packages/ui-kit/src/admin/audit-timeline.tsx` — move the component verbatim from `packages/portal-ui/src/admin/audit-timeline.tsx` (the full file read during planning: the `"use client"` directive, `EmailLogEntry`/`WebhookLogEntry`/`AuditEvent`/`AuditTimelineProps` interfaces, `getStatusIcon`, `getStatusBadge`, and the `AuditTimeline` function with the combine-sort-slice timeline render). Export the prop/entry interfaces too:

```tsx
"use client";

import { formatDistanceToNow } from "date-fns";
import { AlertCircle, CheckCircle, Clock, Mail, Webhook, XCircle } from "lucide-react";

export interface EmailLogEntry {
  id: string;
  email_type: string;
  subject: string;
  sent_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
  user?: { name: string } | null;
}

export interface WebhookLogEntry {
  id: string;
  provider: string;
  event_type: string;
  processing_status: string | null;
  error_message: string | null;
  created_at: string | null;
}

type AuditEvent =
  | { type: "email"; data: EmailLogEntry; timestamp: string }
  | { type: "webhook"; data: WebhookLogEntry; timestamp: string };

export interface AuditTimelineProps {
  emailLogs: EmailLogEntry[];
  webhookLogs: WebhookLogEntry[];
  limit?: number;
}

function getStatusIcon(status: string) {
  switch (status) {
    case "processed":
      return <CheckCircle className="h-4 w-4 text-success" />;
    case "failed":
      return <XCircle className="h-4 w-4 text-error" />;
    case "pending":
      return <Clock className="h-4 w-4 text-warning" />;
    default:
      return <AlertCircle className="h-4 w-4 text-base-content/50" />;
  }
}

function getStatusBadge(status: string) {
  switch (status) {
    case "processed":
      return "badge-success";
    case "failed":
      return "badge-error";
    case "pending":
      return "badge-warning";
    default:
      return "badge-ghost";
  }
}

export function AuditTimeline({ emailLogs, webhookLogs, limit = 50 }: AuditTimelineProps) {
  const events: AuditEvent[] = [
    ...emailLogs
      .filter((log): log is EmailLogEntry & { sent_at: string } => log.sent_at !== null)
      .map((log) => ({ type: "email" as const, data: log, timestamp: log.sent_at })),
    ...webhookLogs
      .filter((log): log is WebhookLogEntry & { created_at: string } => log.created_at !== null)
      .map((log) => ({ type: "webhook" as const, data: log, timestamp: log.created_at })),
  ]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, limit);

  if (events.length === 0) {
    return <div className="py-8 text-center text-base-content/60">No audit events recorded yet.</div>;
  }

  return (
    <ul className="timeline timeline-vertical">
      {events.map((event, index) => (
        <li key={`${event.type}-${event.data.id}`}>
          {index > 0 && <hr />}

          <div className="timeline-start text-base-content/60 text-sm">
            {formatDistanceToNow(new Date(event.timestamp), { addSuffix: true })}
          </div>

          <div className="timeline-middle">
            {event.type === "email" ? (
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/20">
                <Mail className="h-4 w-4 text-primary" />
              </div>
            ) : (
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary/20">
                <Webhook className="h-4 w-4 text-secondary" />
              </div>
            )}
          </div>

          <div className="timeline-end timeline-box">
            {event.type === "email" ? (
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="badge badge-sm badge-primary">{event.data.email_type}</span>
                  {event.data.opened_at && <span className="badge badge-sm badge-success">Opened</span>}
                  {event.data.clicked_at && <span className="badge badge-sm badge-info">Clicked</span>}
                </div>
                <p className="font-medium text-sm">{event.data.subject}</p>
                {event.data.user?.name && <p className="text-base-content/60 text-xs">To: {event.data.user.name}</p>}
              </div>
            ) : (
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="badge badge-sm badge-secondary capitalize">{event.data.provider}</span>
                  <span className={`badge badge-sm ${getStatusBadge(event.data.processing_status ?? "pending")}`}>
                    {getStatusIcon(event.data.processing_status ?? "pending")}
                    <span className="ml-1">{event.data.processing_status ?? "pending"}</span>
                  </span>
                </div>
                <p className="font-medium text-sm">{event.data.event_type}</p>
                {event.data.error_message && <p className="text-error text-xs">{event.data.error_message}</p>}
              </div>
            )}
          </div>

          {index < events.length - 1 && <hr />}
        </li>
      ))}
    </ul>
  );
}
```

- [ ] **Export from the kit barrel** `packages/ui-kit/src/index.ts` — add after the existing brand-component exports:

```ts
export type { AuditTimelineProps, EmailLogEntry, WebhookLogEntry } from "./admin/audit-timeline.js";
export { AuditTimeline } from "./admin/audit-timeline.js";
```

- [ ] **Re-point portal** — edit the import in `apps/portal/src/app/admin/audit/page.tsx`:
  - from `import { AuditTimeline } from "@playa-os/portal-ui/admin/audit-timeline";`
  - to `import { AuditTimeline } from "@playaos/ui-kit";`
- [ ] **Delete** `packages/portal-ui/src/admin/audit-timeline.tsx`. Then `grep -rn "audit-timeline" packages/portal-ui apps/portal` to confirm no other `@playa-os/portal-ui/admin/audit-timeline` importers remain (re-point any found to `@playaos/ui-kit`).
- [ ] **Run — passes:** `pnpm --filter @playaos/ui-kit build` then `pnpm --filter @playaos/ui-kit exec vitest run src/admin/audit-timeline.test.tsx`
- [ ] **Build the portal** (it consumes the moved component): `pnpm --filter @playa-os/portal run build`
- [ ] **Lint:** `npx biome check packages/ui-kit/src/admin/audit-timeline.tsx packages/ui-kit/src/admin/audit-timeline.test.tsx packages/ui-kit/src/index.ts apps/portal/src/app/admin/audit/page.tsx`
- [ ] **Commit:** `feat(ui-kit): promote AuditTimeline from portal-ui for cross-app reuse`

---

## Task 2 — Reuse `requireOrgAccess` (target-org authz)

The platform audit view targets an *arbitrary* org from the route and must verify the caller is **owner OR super_admin of that target org**. This is exactly `requireOrgAccess(orgId, user.id)` from `apps/platform/src/lib/platform-auth.ts`, **defined in the org-admins plan** (`2026-05-28-org-admins-platform-plan.md`, Task 1).

- [ ] Confirm `requireOrgAccess` exists in `apps/platform/src/lib/platform-auth.ts`. If the org-admins slice has not landed, implement its Task 1 first (or copy it verbatim). Do NOT add a `services/api` authz helper or a tRPC procedure for the platform path.

Usage in the data lib / page below (`null` → render the not-found / forbidden state):

```ts
const user = await requirePlatformUser();
const org = await requireOrgAccess(orgId, user.id);
if (!org) return null; // page renders "Organization not found"
```

---

## Task 3 — Platform audit data lib (`getOrgAuditTimeline`, `db`-direct)

A platform data lib that reads the two `AuditTimeline` sources (`emailLogs` + `webhookLogs`) scoped to the **target** `orgId` via `db` from `@playa-os/db` directly, newest-first, cursor-paginated, and maps DB rows (camelCase) → the snake_case shapes the component accepts. No tRPC, no api-client. Authz is enforced by the caller (the page, Task 4) via `requireOrgAccess` before this runs.

**Files:**
- `apps/platform/src/app/orgs/[orgId]/audit/data.ts` (new)
- `apps/platform/src/app/orgs/[orgId]/audit/data.test.ts` (new — failing test first)

**Steps:**

- [ ] **Write failing test** `apps/platform/src/app/orgs/[orgId]/audit/data.test.ts` (mocks `@playa-os/db` with a fake `db` exposing `query.emailLogs.findMany` + the `webhookLogs` select chain; covers mapping + the empty case):

```ts
import { describe, expect, it, vi } from "vitest";

const emailFindMany = vi.fn();
const webhookLimit = vi.fn();

vi.mock("@playa-os/db", () => ({
  db: {
    query: { emailLogs: { findMany: (...a: unknown[]) => emailFindMany(...a) } },
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({ orderBy: vi.fn(() => ({ limit: (...a: unknown[]) => webhookLimit(...a) })) })),
      })),
    })),
  },
  emailLogs: {},
  webhookLogs: {},
}));

vi.mock("drizzle-orm", () => ({ and: vi.fn(), desc: vi.fn(), eq: vi.fn(), lt: vi.fn() }));

import { getOrgAuditTimeline } from "./data";

const TARGET_ORG = "33333333-3333-4333-8333-333333333333";

describe("getOrgAuditTimeline", () => {
  it("maps DB rows to AuditTimeline-shaped emailLogs + webhookLogs", async () => {
    emailFindMany.mockResolvedValue([
      {
        id: "e1",
        emailType: "member_approved",
        subject: "Welcome",
        sentAt: "2026-05-28T10:00:00.000Z",
        openedAt: "2026-05-28T10:05:00.000Z",
        clickedAt: null,
        profile: { name: "Ada" },
      },
    ]);
    webhookLimit.mockResolvedValue([
      {
        id: "w1",
        provider: "givebutter",
        eventType: "donation.created",
        processingStatus: "processed",
        errorMessage: null,
        createdAt: "2026-05-28T11:00:00.000Z",
      },
    ]);

    const result = await getOrgAuditTimeline(TARGET_ORG);

    expect(result.emailLogs).toEqual([
      {
        id: "e1",
        email_type: "member_approved",
        subject: "Welcome",
        sent_at: "2026-05-28T10:00:00.000Z",
        opened_at: "2026-05-28T10:05:00.000Z",
        clicked_at: null,
        user: { name: "Ada" },
      },
    ]);
    expect(result.webhookLogs).toEqual([
      {
        id: "w1",
        provider: "givebutter",
        event_type: "donation.created",
        processing_status: "processed",
        error_message: null,
        created_at: "2026-05-28T11:00:00.000Z",
      },
    ]);
  });

  it("returns empty arrays + null cursor when both sources are empty", async () => {
    emailFindMany.mockResolvedValue([]);
    webhookLimit.mockResolvedValue([]);
    const result = await getOrgAuditTimeline(TARGET_ORG);
    expect(result.emailLogs).toEqual([]);
    expect(result.webhookLogs).toEqual([]);
    expect(result.nextCursor).toBeNull();
  });
});
```

- [ ] **Run — fails** (module not found): `pnpm --filter @playa-os/platform exec vitest run src/app/orgs/[orgId]/audit/data.test.ts`
- [ ] **Implement** `apps/platform/src/app/orgs/[orgId]/audit/data.ts` (reads each source org-scoped to `orgId`, newest-first, `limit` capped; maps to the snake_case `AuditTimeline` shapes. Cursor is a recency timestamp applied to both sources; `nextCursor` is the oldest returned timestamp when a full page was returned, else `null`):

```ts
import "server-only";

import { db, emailLogs, webhookLogs } from "@playa-os/db";
import { and, desc, eq, lt } from "drizzle-orm";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 200;

export interface AuditTimelineFilters {
  emailType?: string;
  provider?: string;
}

export interface OrgAuditTimeline {
  emailLogs: Array<{
    id: string;
    email_type: string;
    subject: string;
    sent_at: string | null;
    opened_at: string | null;
    clicked_at: string | null;
    user: { name: string } | null;
  }>;
  webhookLogs: Array<{
    id: string;
    provider: string;
    event_type: string;
    processing_status: string;
    error_message: string | null;
    created_at: string | null;
  }>;
  nextCursor: string | null;
}

/**
 * Read-only org-security audit timeline for the *target* org. Returns the two
 * sources AuditTimeline accepts (emailLogs + webhookLogs), org-scoped to `orgId`,
 * newest-first, cursor-paginated. Authz is enforced by the caller (the page)
 * via requireOrgAccess before this runs. No tRPC, no mutations.
 */
export async function getOrgAuditTimeline(
  orgId: string,
  opts: { filters?: AuditTimelineFilters; cursor?: string; limit?: number } = {},
): Promise<OrgAuditTimeline> {
  const limit = Math.min(opts.limit ?? DEFAULT_LIMIT, MAX_LIMIT);

  const emailWhere = [eq(emailLogs.orgId, orgId)];
  if (opts.filters?.emailType) emailWhere.push(eq(emailLogs.emailType, opts.filters.emailType));
  if (opts.cursor) emailWhere.push(lt(emailLogs.sentAt, opts.cursor));

  const emailRows = await db.query.emailLogs.findMany({
    where: and(...emailWhere),
    orderBy: [desc(emailLogs.sentAt)],
    limit,
    with: { profile: { columns: { name: true } } },
  });

  const webhookWhere = [eq(webhookLogs.orgId, orgId)];
  if (opts.filters?.provider) webhookWhere.push(eq(webhookLogs.provider, opts.filters.provider));
  if (opts.cursor) webhookWhere.push(lt(webhookLogs.createdAt, opts.cursor));

  const webhookRows = await db
    .select({
      id: webhookLogs.id,
      provider: webhookLogs.provider,
      eventType: webhookLogs.eventType,
      processingStatus: webhookLogs.processingStatus,
      errorMessage: webhookLogs.errorMessage,
      createdAt: webhookLogs.createdAt,
    })
    .from(webhookLogs)
    .where(and(...webhookWhere))
    .orderBy(desc(webhookLogs.createdAt))
    .limit(limit);

  const mappedEmailLogs = emailRows.map((e) => ({
    id: e.id,
    email_type: e.emailType,
    subject: e.subject,
    sent_at: e.sentAt,
    opened_at: e.openedAt,
    clicked_at: e.clickedAt,
    user: (e.profile as { name: string } | null) ?? null,
  }));

  const mappedWebhookLogs = webhookRows.map((w) => ({
    id: w.id,
    provider: w.provider,
    event_type: w.eventType,
    processing_status: w.processingStatus,
    error_message: w.errorMessage,
    created_at: w.createdAt,
  }));

  // nextCursor: the NEWER (max) of the two page-bottom timestamps, so the next
  // `lt(cursor)` fetch skips neither source (no data loss). Trade-off: the source
  // that reached further back re-fetches its overlap, so the page must dedupe by
  // id (AuditTimeline does not). Per-source cursors ({ emailBefore, webhookBefore })
  // are the robust follow-up if duplicates become a problem. null when neither
  // source filled a page (nothing more to fetch).
  const oldestEmail = emailRows.length === limit ? emailRows[emailRows.length - 1]?.sentAt : null;
  const oldestWebhook = webhookRows.length === limit ? webhookRows[webhookRows.length - 1]?.createdAt : null;
  const candidates = [oldestEmail, oldestWebhook].filter((t): t is string => typeof t === "string");
  const nextCursor = candidates.length > 0 ? candidates.reduce((a, b) => (new Date(a) > new Date(b) ? a : b)) : null;

  return { emailLogs: mappedEmailLogs, webhookLogs: mappedWebhookLogs, nextCursor };
}
```

- [ ] **Run — passes:** `pnpm --filter @playa-os/platform exec vitest run src/app/orgs/[orgId]/audit/data.test.ts`
- [ ] **Typecheck:** `pnpm --filter @playa-os/platform exec tsc`
- [ ] **Lint:** `npx biome check "apps/platform/src/app/orgs/[orgId]/audit/data.ts" "apps/platform/src/app/orgs/[orgId]/audit/data.test.ts"`
- [ ] **Commit:** `feat(platform): org audit timeline data lib (db-direct, read-only)`

---

## Task 4 — Platform `/orgs/[orgId]/audit` page

Server component that gates on `requireOrgAccess`, loads audit data via the Task 3 data lib (`getOrgAuditTimeline`), and renders the shared `AuditTimeline` (Task 1). Read-only — no mutation affordances. Mirrors the IA of the sibling `/orgs/[orgId]/integrations` page (PageHeader + Settings link + Card). No tRPC, no api-client.

**Files:**
- `apps/platform/src/app/orgs/[orgId]/audit/page.tsx` (new)
- `apps/platform/src/app/orgs/[orgId]/audit/page.test.tsx` (new — failing test first)

**Steps:**

- [ ] **Write failing test** `apps/platform/src/app/orgs/[orgId]/audit/page.test.tsx` (full code — renders the resolved server component output; mocks the audit loader + platform auth; asserts the timeline renders with loaded data and that there are no mutation controls). Use `@vitest-environment jsdom` (platform vitest default is jsdom, but the directive is harmless and explicit here):

```tsx
// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getOrgAuditTimelineMock = vi.fn();
const requireOrgAccessMock = vi.fn();
vi.mock("./data", () => ({ getOrgAuditTimeline: getOrgAuditTimelineMock }));
vi.mock("@/lib/platform-auth", () => ({
  requirePlatformUser: vi.fn().mockResolvedValue({ id: "sub-1", email: "a@b.co", firstName: "A", lastName: "B" }),
  requireOrgAccess: (...a: unknown[]) => requireOrgAccessMock(...a),
}));

import OrgAuditPage from "./page";

describe("OrgAuditPage", () => {
  beforeEach(() => {
    getOrgAuditTimelineMock.mockReset();
    requireOrgAccessMock.mockReset();
    requireOrgAccessMock.mockResolvedValue({ id: "org-9", name: "Camp", slug: "camp" });
  });

  it("renders the AuditTimeline with loaded webhook + email events", async () => {
    getOrgAuditTimelineMock.mockResolvedValue({
      emailLogs: [
        {
          id: "e1",
          email_type: "member_approved",
          subject: "Welcome",
          sent_at: "2026-05-28T10:00:00.000Z",
          opened_at: null,
          clicked_at: null,
          user: { name: "Ada" },
        },
      ],
      webhookLogs: [
        {
          id: "w1",
          provider: "givebutter",
          event_type: "donation.created",
          processing_status: "processed",
          error_message: null,
          created_at: "2026-05-28T11:00:00.000Z",
        },
      ],
      nextCursor: null,
    });

    const ui = await OrgAuditPage({ params: Promise.resolve({ orgId: "org-9" }) });
    render(ui);

    expect(screen.getByText("Welcome")).toBeInTheDocument();
    expect(screen.getByText("donation.created")).toBeInTheDocument();
    // Read-only: no mutation controls.
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("renders the empty timeline when there are no events", async () => {
    getOrgAuditTimelineMock.mockResolvedValue({ emailLogs: [], webhookLogs: [], nextCursor: null });
    const ui = await OrgAuditPage({ params: Promise.resolve({ orgId: "org-9" }) });
    render(ui);
    expect(screen.getByText("No audit events recorded yet.")).toBeInTheDocument();
  });

  it("renders the not-found state when requireOrgAccess returns null", async () => {
    requireOrgAccessMock.mockResolvedValue(null);
    const ui = await OrgAuditPage({ params: Promise.resolve({ orgId: "org-9" }) });
    render(ui);
    expect(screen.getByText(/not found/i)).toBeInTheDocument();
    expect(getOrgAuditTimelineMock).not.toHaveBeenCalled();
  });
});
```

- [ ] **Run — fails** (module not found): `pnpm --filter @playa-os/platform exec vitest run "src/app/orgs/[orgId]/audit/page.test.tsx"`
- [ ] **Implement** `apps/platform/src/app/orgs/[orgId]/audit/page.tsx` (full code — server component; gates on `requireOrgAccess`, loads via the Task 3 data lib `getOrgAuditTimeline`; renders `AuditTimeline` inside a `Card`; PageHeader + Settings link mirroring the integrations page; no Button/form/action — read-only):

```tsx
import Link from "next/link";

import { AuditTimeline } from "@playaos/ui-kit";
import { Button, Card, PageHeader } from "@playaos/ui-kit";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import { getOrgAuditTimeline } from "./data";

export const dynamic = "force-dynamic";

interface OrgAuditProps {
  params: Promise<{ orgId: string }>;
}

export default async function OrgAuditPage({ params }: OrgAuditProps) {
  const { orgId } = await params;
  const user = await requirePlatformUser();

  // Owner OR super_admin of the target org (canonical platform authz).
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Audit" className="mb-6" />
        <p className="text-base-content/60">Organization not found.</p>
      </div>
    );
  }

  const { emailLogs, webhookLogs } = await getOrgAuditTimeline(orgId);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Audit"
        subtitle="Webhook and email activity for this organization (read-only)."
        className="mb-6"
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href={`/orgs/${orgId}/settings`}>Settings</Link>
          </Button>
        }
      />

      <Card title="Activity timeline" className="shadow-sm" noPadding>
        <div className="p-6">
          <AuditTimeline emailLogs={emailLogs} webhookLogs={webhookLogs} />
        </div>
      </Card>
    </div>
  );
}
```

  - Note: the `Settings`-link `<Button asChild variant="ghost">` is navigation, not a mutation. The read-only test asserts no `<button>` role; an `asChild` anchor renders as `<a>`, so it does not violate the assertion. If the kit's `Button asChild` still emits a `<button>`, change the action to a plain `<Link>` styled with `btn btn-ghost btn-sm` to keep the read-only assertion valid.
- [ ] **Run — passes:** `pnpm --filter @playa-os/platform exec vitest run "src/app/orgs/[orgId]/audit/page.test.tsx"`
- [ ] **Build platform:** `pnpm --filter @playa-os/platform run build`
- [ ] **Lint:** `npx biome check "apps/platform/src/app/orgs/[orgId]/audit/page.tsx" "apps/platform/src/app/orgs/[orgId]/audit/page.test.tsx"`
- [ ] **Commit:** `feat(platform): read-only /orgs/[orgId]/audit page rendering shared AuditTimeline`

---

## Final verification (before opening PR)

- [ ] `npx biome check` — 0 errors across the repo.
- [ ] `pnpm test -- --run --pool=forks` — all tests pass (the 4 known pre-existing DB/email-env failures listed in CLAUDE.md are the only allowed exceptions).
- [ ] `pnpm --filter @playaos/ui-kit build` — clean (dist refreshed).
- [ ] `pnpm --filter @playa-os/portal run build` — clean (consumes promoted `AuditTimeline`).
- [ ] `pnpm --filter @playa-os/platform run build` — clean (RSC boundaries: `audit/data.ts` is `server-only`; `AuditTimeline` is `"use client"`).
- [ ] Manual sanity: portal `/admin/audit` still renders identically (only the import path changed); platform `/orgs/[orgId]/audit` renders the same timeline for an owner/super_admin and renders the not-found state for a non-owner/non-super_admin of that org.

## Out of scope (do not implement)

- Changing/moving the portal `/admin/audit` operational view (only the `AuditTimeline` import path changes).
- `application_audit_logs` or any new audit source (would require extending `AuditTimeline`).
- Any audit mutation, retention, or export feature.
- PlayaOS-staff cross-org access (the gate is owner/super_admin-of-target-org only, via `requireOrgAccess`).
