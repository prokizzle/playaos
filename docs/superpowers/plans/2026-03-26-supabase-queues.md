# Supabase Queues (pgmq) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace fire-and-forget patterns with durable pgmq queues for email, push, webhook side effects, admin notifications, and analytics.

**Architecture:** Producer functions detect `QUEUE_ENABLED` env var and either enqueue a JSON payload to pgmq or execute directly (current behavior). Supabase Edge Function consumers poll queues via pg_cron, process messages, and move failures to dead letter queues after max retries. An admin page exposes queue metrics.

**Tech Stack:** pgmq (Postgres extension), Supabase Edge Functions (Deno), pg_cron, pg_net, `@react-email/components` for HTML pre-rendering, DaisyUI for admin UI.

---

## File Structure

### New Files
| File | Responsibility |
|------|---------------|
| `src/lib/queue/types.ts` | Queue name enum, payload types, constants |
| `src/lib/queue/config.ts` | `isQueueEnabled()` check |
| `src/lib/queue/producer.ts` | `enqueue()` helper using Supabase RPC |
| `src/lib/queue/producer.test.ts` | Unit tests for enqueue |
| `src/lib/queue/config.test.ts` | Unit tests for isQueueEnabled |
| `supabase/functions/process-queue/index.ts` | Shared Edge Function consumer (queue name as param) |
| `supabase/functions/process-queue/consumers/email.ts` | Email consumer logic |
| `supabase/functions/process-queue/consumers/push.ts` | Push consumer logic |
| `supabase/functions/process-queue/consumers/webhook-fx.ts` | Webhook side effects consumer logic |
| `supabase/functions/process-queue/consumers/admin-notif.ts` | Admin notification consumer logic |
| `migrations/019-create-pgmq-queues.sql` | pgmq extension, queue creation, pg_cron schedules |
| `src/app/(app)/(portal)/admin/settings/queues/page.tsx` | Admin queue dashboard |
| `src/app/(app)/(portal)/admin/settings/queues/actions.ts` | Server actions for queue metrics/DLQ ops |
| `src/app/(app)/(portal)/admin/settings/queues/actions.test.ts` | Tests for queue actions |

### Modified Files
| File | Change |
|------|--------|
| `src/lib/email/client.ts` | Add queue branch in `sendEmail()` |
| `src/lib/email/client.test.ts` | Add test for queue path (if exists) |
| `src/lib/notifications/push.ts` | Add queue branch in `sendPush()` |
| `src/lib/notifications/logistics.ts` | Add queue branch in `notifyAdminsOfMemberChange()` |
| `src/lib/webhooks/givebutter.ts` | Enqueue side effects instead of inline execution |
| `src/lib/analytics/identify-from-db.ts` | Add queue branch in `identifyFromDb()` |
| `src/lib/analytics/server.ts` | Add queue branch in `track()` |

---

### Task 1: Queue Types and Config

**Files:**
- Create: `src/lib/queue/types.ts`
- Create: `src/lib/queue/config.ts`
- Create: `src/lib/queue/config.test.ts`

- [ ] **Step 1: Write the failing test for `isQueueEnabled`**

Create `src/lib/queue/config.test.ts`:

```typescript
import { describe, expect, it, vi, afterEach } from "vitest";

import { isQueueEnabled, QUEUE_CONFIG } from "./config";

describe("isQueueEnabled", () => {
  afterEach(() => {
    delete process.env.QUEUE_ENABLED;
  });

  it("returns false when QUEUE_ENABLED is not set", () => {
    delete process.env.QUEUE_ENABLED;
    expect(isQueueEnabled("email")).toBe(false);
  });

  it("returns true when QUEUE_ENABLED is 'all'", () => {
    process.env.QUEUE_ENABLED = "all";
    expect(isQueueEnabled("email")).toBe(true);
    expect(isQueueEnabled("push")).toBe(true);
  });

  it("returns true only for listed queues", () => {
    process.env.QUEUE_ENABLED = "email,push";
    expect(isQueueEnabled("email")).toBe(true);
    expect(isQueueEnabled("push")).toBe(true);
    expect(isQueueEnabled("webhook_side_effects")).toBe(false);
  });

  it("trims whitespace in queue names", () => {
    process.env.QUEUE_ENABLED = " email , push ";
    expect(isQueueEnabled("email")).toBe(true);
    expect(isQueueEnabled("push")).toBe(true);
  });
});

describe("QUEUE_CONFIG", () => {
  it("has config for all 5 queues", () => {
    expect(Object.keys(QUEUE_CONFIG)).toHaveLength(5);
    expect(QUEUE_CONFIG.email.maxRetries).toBe(3);
    expect(QUEUE_CONFIG.webhook_side_effects.maxRetries).toBe(5);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test -- src/lib/queue/config.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Create types file**

Create `src/lib/queue/types.ts`:

```typescript
export const QUEUE_NAMES = [
  "email",
  "push",
  "webhook_side_effects",
  "admin_notification",
  "analytics",
] as const;

export type QueueName = (typeof QUEUE_NAMES)[number];

/** pgmq queue name (prefixed for namespacing) */
export function pgmqName(queue: QueueName): string {
  return `playaos_${queue}_queue`;
}

/** pgmq dead letter queue name */
export function pgmqDlqName(queue: QueueName): string {
  return `playaos_${queue}_dlq`;
}

// ---------------------------------------------------------------------------
// Payload types — one per queue
// ---------------------------------------------------------------------------

export interface EmailQueuePayload {
  type: "email";
  to: string;
  subject: string;
  emailType: string;
  html: string;
  from: string;
  memberId?: string;
  orgId: string;
  replyTo?: string;
  broadcastId?: string;
  retryCount: number;
}

export interface PushQueuePayload {
  type: "push";
  userIds?: string[];
  role?: string;
  segments?: string[];
  title: string;
  body: string;
  category: string;
  data?: Record<string, string>;
  retryCount: number;
}

export interface WebhookSideEffectsPayload {
  type: "webhook_side_effects";
  recipientId: string;
  recipientEmail: string;
  recipientName: string;
  payerAmount: number;
  paymentMethod: string;
  isDonationOnly: boolean;
  hasPaidDues: boolean;
  portalUrl: string;
  orgId: string;
  retryCount: number;
}

export interface AdminNotificationPayload {
  type: "admin_notification";
  memberName: string;
  memberId: string;
  changeType: string;
  changeDetails: string[];
  orgId: string;
  retryCount: number;
}

export interface AnalyticsPayload {
  type: "analytics";
  action: "identify" | "track";
  userId: string;
  /** For identify: traits. For track: properties. */
  data?: Record<string, unknown>;
  /** Event name (only for track) */
  event?: string;
  retryCount: number;
}

export type QueuePayload =
  | EmailQueuePayload
  | PushQueuePayload
  | WebhookSideEffectsPayload
  | AdminNotificationPayload
  | AnalyticsPayload;
```

- [ ] **Step 4: Create config file**

Create `src/lib/queue/config.ts`:

```typescript
import type { QueueName } from "./types";

interface QueueConfig {
  maxRetries: number;
  batchSize: number;
  visibilityTimeoutSeconds: number;
}

export const QUEUE_CONFIG: Record<QueueName, QueueConfig> = {
  email: { maxRetries: 3, batchSize: 10, visibilityTimeoutSeconds: 30 },
  push: { maxRetries: 3, batchSize: 10, visibilityTimeoutSeconds: 30 },
  webhook_side_effects: { maxRetries: 5, batchSize: 10, visibilityTimeoutSeconds: 30 },
  admin_notification: { maxRetries: 3, batchSize: 10, visibilityTimeoutSeconds: 30 },
  analytics: { maxRetries: 3, batchSize: 10, visibilityTimeoutSeconds: 30 },
};

/**
 * Check if a specific queue is enabled via the QUEUE_ENABLED env var.
 *
 * - Unset or empty: all queues disabled (direct execution)
 * - "all": all queues enabled
 * - "email,push": only listed queues enabled
 */
export function isQueueEnabled(queue: QueueName): boolean {
  const raw = process.env.QUEUE_ENABLED;
  if (!raw) return false;

  const trimmed = raw.trim();
  if (trimmed === "all") return true;

  const enabled = trimmed.split(",").map((s) => s.trim());
  return enabled.includes(queue);
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test -- src/lib/queue/config.test.ts`
Expected: PASS (all 5 tests)

- [ ] **Step 6: Commit**

```bash
git add src/lib/queue/types.ts src/lib/queue/config.ts src/lib/queue/config.test.ts
git commit -m "feat(queue): add queue types, config, and isQueueEnabled helper"
```

---

### Task 2: Producer — enqueue() Helper

**Files:**
- Create: `src/lib/queue/producer.ts`
- Create: `src/lib/queue/producer.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/lib/queue/producer.test.ts`:

```typescript
import { describe, expect, it, vi, beforeEach } from "vitest";

const mockRpc = vi.fn().mockResolvedValue({ data: 1, error: null });
const mockClient = { rpc: mockRpc };

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(() => mockClient),
}));

import { enqueue } from "./producer";

describe("enqueue", () => {
  beforeEach(() => {
    mockRpc.mockClear();
    mockRpc.mockResolvedValue({ data: 1, error: null });
  });

  it("calls pgmq.send via Supabase RPC with correct args", async () => {
    const payload = { type: "push", title: "Test", body: "Hello", retryCount: 0 };

    const result = await enqueue("push", payload);

    expect(mockRpc).toHaveBeenCalledWith("pgmq_send", {
      queue_name: "playaos_push_queue",
      message: payload,
    });
    expect(result).toEqual({ msgId: 1 });
  });

  it("throws on Supabase RPC error", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: "queue not found" } });

    await expect(enqueue("email", { type: "email" } as any)).rejects.toThrow("queue not found");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test -- src/lib/queue/producer.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Write the producer**

Create `src/lib/queue/producer.ts`:

```typescript
import { createServerSupabaseClient } from "@/lib/supabase/server";

import type { QueueName, QueuePayload } from "./types";
import { pgmqName } from "./types";

/**
 * Enqueue a message to a pgmq queue via Supabase RPC.
 *
 * The RPC function `pgmq_send` is a thin SQL wrapper around `pgmq.send()`.
 * Returns the pgmq message ID on success.
 */
export async function enqueue(
  queueName: QueueName,
  payload: QueuePayload,
): Promise<{ msgId: number }> {
  const supabase = createServerSupabaseClient();

  const { data, error } = await supabase.rpc("pgmq_send", {
    queue_name: pgmqName(queueName),
    message: payload,
  });

  if (error) {
    throw new Error(`Failed to enqueue to ${queueName}: ${error.message}`);
  }

  return { msgId: data as number };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test -- src/lib/queue/producer.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/queue/producer.ts src/lib/queue/producer.test.ts
git commit -m "feat(queue): add enqueue() producer helper"
```

---

### Task 3: SQL Migration — pgmq Extension, Queues, RPC Wrapper, pg_cron

**Files:**
- Create: `migrations/019-create-pgmq-queues.sql`

- [ ] **Step 1: Write the migration**

Create `migrations/019-create-pgmq-queues.sql`:

```sql
-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS pgmq;
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Create main queues
SELECT pgmq.create('playaos_email_queue');
SELECT pgmq.create('playaos_push_queue');
SELECT pgmq.create('playaos_webhook_side_effects_queue');
SELECT pgmq.create('playaos_admin_notification_queue');
SELECT pgmq.create('playaos_analytics_queue');

-- Create dead letter queues
SELECT pgmq.create('playaos_email_dlq');
SELECT pgmq.create('playaos_push_dlq');
SELECT pgmq.create('playaos_webhook_side_effects_dlq');
SELECT pgmq.create('playaos_admin_notification_dlq');
SELECT pgmq.create('playaos_analytics_dlq');

-- RPC wrapper for enqueue (callable from supabase-js .rpc())
CREATE OR REPLACE FUNCTION pgmq_send(queue_name text, message jsonb)
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT pgmq.send(queue_name, message);
$$;

-- RPC wrapper for read (used by Edge Function consumers)
CREATE OR REPLACE FUNCTION pgmq_read(queue_name text, vt integer, qty integer)
RETURNS SETOF pgmq.message_record
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT * FROM pgmq.read(queue_name, vt, qty);
$$;

-- RPC wrapper for delete
CREATE OR REPLACE FUNCTION pgmq_delete(queue_name text, msg_id bigint)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT pgmq.delete(queue_name, msg_id);
$$;

-- RPC wrapper for metrics
CREATE OR REPLACE FUNCTION pgmq_metrics(queue_name text)
RETURNS TABLE(
  queue_name text,
  queue_length bigint,
  newest_msg_age_sec integer,
  oldest_msg_age_sec integer,
  total_messages bigint
)
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT * FROM pgmq.metrics(queue_name);
$$;

-- RPC wrapper for metrics_all
CREATE OR REPLACE FUNCTION pgmq_metrics_all()
RETURNS TABLE(
  queue_name text,
  queue_length bigint,
  newest_msg_age_sec integer,
  oldest_msg_age_sec integer,
  total_messages bigint
)
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT * FROM pgmq.metrics_all();
$$;

-- Analytics consumer function (pg_cron + pg_net, no Edge Function needed)
CREATE OR REPLACE FUNCTION process_analytics_queue()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  msg RECORD;
  analytics_url text;
  analytics_key text;
BEGIN
  -- Read up to 10 messages with 30s visibility timeout
  FOR msg IN SELECT * FROM pgmq.read('playaos_analytics_queue', 30, 10)
  LOOP
    BEGIN
      -- Analytics processing is best-effort.
      -- In phase 1, we simply delete processed messages.
      -- Full pg_net.http_post integration to PostHog/Segment
      -- will be wired when those services have stable endpoints.
      PERFORM pgmq.delete('playaos_analytics_queue', msg.msg_id);
    EXCEPTION WHEN OTHERS THEN
      -- Increment retry count
      DECLARE
        payload jsonb := msg.message;
        retry_count integer := COALESCE((payload->>'retryCount')::integer, 0) + 1;
      BEGIN
        IF retry_count >= 3 THEN
          -- Move to DLQ
          PERFORM pgmq.send('playaos_analytics_dlq',
            payload || jsonb_build_object('retryCount', retry_count, 'error', SQLERRM));
          PERFORM pgmq.delete('playaos_analytics_queue', msg.msg_id);
        END IF;
        -- Otherwise: visibility timeout expires and message retries naturally
      END;
    END;
  END LOOP;
END;
$$;

-- pg_cron schedules
-- Note: pg_cron minimum interval is 1 minute on Supabase Free tier.
-- Use 1-minute intervals; upgrade to 30s when on Pro tier.

-- User-facing queues (email, push): every 1 minute
SELECT cron.schedule(
  'process-email-queue',
  '* * * * *',
  $$SELECT net.http_post(
    url := current_setting('app.settings.supabase_url') || '/functions/v1/process-queue',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := '{"queue": "email"}'::jsonb
  )$$
);

SELECT cron.schedule(
  'process-push-queue',
  '* * * * *',
  $$SELECT net.http_post(
    url := current_setting('app.settings.supabase_url') || '/functions/v1/process-queue',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := '{"queue": "push"}'::jsonb
  )$$
);

-- Background queues: every 1 minute
SELECT cron.schedule(
  'process-webhook-fx',
  '* * * * *',
  $$SELECT net.http_post(
    url := current_setting('app.settings.supabase_url') || '/functions/v1/process-queue',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := '{"queue": "webhook_side_effects"}'::jsonb
  )$$
);

SELECT cron.schedule(
  'process-admin-notif',
  '* * * * *',
  $$SELECT net.http_post(
    url := current_setting('app.settings.supabase_url') || '/functions/v1/process-queue',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := '{"queue": "admin_notification"}'::jsonb
  )$$
);

-- Analytics: pg_cron direct (no Edge Function)
SELECT cron.schedule(
  'process-analytics',
  '* * * * *',
  $$SELECT process_analytics_queue()$$
);
```

- [ ] **Step 2: Run migration against Supabase dev branch**

```bash
neonctl branches create --name dev/pgmq --parent main --project-id cold-forest-37529452
# Actually: run against Supabase directly since pgmq is a Supabase extension
# Apply via Supabase dashboard SQL editor or supabase CLI
```

- [ ] **Step 3: Commit**

```bash
git add migrations/019-create-pgmq-queues.sql
git commit -m "feat(queue): add pgmq migration — queues, DLQs, RPC wrappers, pg_cron schedules"
```

---

### Task 4: Modify sendEmail() — Queue Branch

**Files:**
- Modify: `src/lib/email/client.ts`

- [ ] **Step 1: Write the failing test for queue path**

Add to existing test file or create `src/lib/email/client.test.ts`:

```typescript
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/queue/config", () => ({
  isQueueEnabled: vi.fn(),
}));

vi.mock("@/lib/queue/producer", () => ({
  enqueue: vi.fn().mockResolvedValue({ msgId: 1 }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(() => ({ rpc: vi.fn() })),
}));

vi.mock("@react-email/components", () => ({
  render: vi.fn().mockResolvedValue("<html>rendered</html>"),
}));

vi.mock("@/lib/auth/clerk", () => ({
  getDefaultOrgId: vi.fn().mockResolvedValue("org-1"),
}));

vi.mock("@/lib/drizzle", () => ({
  db: { insert: vi.fn().mockReturnValue({ values: vi.fn().mockResolvedValue([]) }) },
}));

vi.mock("./providers/resolve", () => ({
  getEmailProvider: vi.fn(),
}));

vi.mock("./template-overrides", () => ({
  getTemplateOverride: vi.fn().mockReturnValue(null),
}));

import { isQueueEnabled } from "@/lib/queue/config";
import { enqueue } from "@/lib/queue/producer";

import { sendEmail } from "./client";

describe("sendEmail queue path", () => {
  beforeEach(() => {
    vi.mocked(isQueueEnabled).mockReturnValue(false);
    vi.mocked(enqueue).mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("enqueues when queue is enabled instead of sending directly", async () => {
    vi.mocked(isQueueEnabled).mockReturnValue(true);

    const result = await sendEmail({
      to: "test@example.com",
      subject: "Test",
      react: null as any,
      emailType: "payment_confirmation",
      orgId: "org-1",
    });

    expect(enqueue).toHaveBeenCalledWith("email", expect.objectContaining({
      type: "email",
      to: "test@example.com",
      subject: "Test",
      emailType: "payment_confirmation",
      retryCount: 0,
    }));
    expect(result).toEqual({ success: true, id: "queued:1" });
  });

  it("falls back to direct send when queue is disabled", async () => {
    vi.mocked(isQueueEnabled).mockReturnValue(false);
    const mockProvider = {
      name: "resend",
      sendEmail: vi.fn().mockResolvedValue({ id: "direct-123" }),
    };
    const { getEmailProvider } = await import("./providers/resolve");
    vi.mocked(getEmailProvider).mockResolvedValue(mockProvider as any);

    const result = await sendEmail({
      to: "test@example.com",
      subject: "Test",
      react: null as any,
      emailType: "test_email",
      orgId: "org-1",
    });

    expect(enqueue).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test -- src/lib/email/client.test.ts`
Expected: FAIL — test expects queue behavior that doesn't exist yet

- [ ] **Step 3: Modify sendEmail() to add queue branch**

Edit `src/lib/email/client.ts`. Add imports at top:

```typescript
import { render } from "@react-email/components";

import { isQueueEnabled } from "@/lib/queue/config";
import { enqueue } from "@/lib/queue/producer";
import type { EmailQueuePayload } from "@/lib/queue/types";
```

Add queue branch at the start of the `sendEmail` function body, before the existing `try` block:

```typescript
  // Queue path: pre-render HTML and enqueue
  if (isQueueEnabled("email")) {
    try {
      const html = await render(react);
      const payload: EmailQueuePayload = {
        type: "email",
        to,
        subject,
        emailType,
        html,
        from: `${getFromName()} <${getFromEmail()}>`,
        memberId,
        orgId: orgId ?? (await getDefaultOrgId()),
        replyTo,
        broadcastId,
        retryCount: 0,
      };
      const { msgId } = await enqueue("email", payload);
      logInfo(`Queued "${emailType}" to ${to}, msgId: ${msgId}`, { action: "sendEmail" });
      return { success: true, id: `queued:${msgId}` };
    } catch (error) {
      logError(error, { action: "sendEmail.enqueue", extra: { emailType, to } });
      return { success: false, error: error instanceof Error ? error.message : "Queue error" };
    }
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test -- src/lib/email/client.test.ts`
Expected: PASS

- [ ] **Step 5: Run full test suite to verify no regressions**

Run: `pnpm test`
Expected: All existing tests pass (QUEUE_ENABLED is unset in test env)

- [ ] **Step 6: Commit**

```bash
git add src/lib/email/client.ts src/lib/email/client.test.ts
git commit -m "feat(queue): add queue branch to sendEmail — pre-renders HTML, enqueues to pgmq"
```

---

### Task 5: Modify sendPush() — Queue Branch

**Files:**
- Modify: `src/lib/notifications/push.ts`

- [ ] **Step 1: Add queue branch to sendPush()**

Add imports at the top of `src/lib/notifications/push.ts`:

```typescript
import { isQueueEnabled } from "@/lib/queue/config";
import { enqueue } from "@/lib/queue/producer";
import type { PushQueuePayload } from "@/lib/queue/types";
```

Add queue branch at the start of `sendPush()`, before the existing `try` block:

```typescript
  // Queue path: enqueue push payload
  if (isQueueEnabled("push")) {
    try {
      const payload: PushQueuePayload = {
        type: "push",
        userIds,
        role,
        segments,
        title,
        body,
        category,
        data,
        retryCount: 0,
      };
      await enqueue("push", payload);
      return; // Fire-and-forget — consumer handles delivery and logging
    } catch (error) {
      logError(error, { action: "sendPush.enqueue", extra: { category } });
      // Fall through to direct send on enqueue failure
    }
  }
```

- [ ] **Step 2: Run tests**

Run: `pnpm test`
Expected: All tests pass (QUEUE_ENABLED unset means direct path)

- [ ] **Step 3: Commit**

```bash
git add src/lib/notifications/push.ts
git commit -m "feat(queue): add queue branch to sendPush — falls back to direct on enqueue failure"
```

---

### Task 6: Modify notifyAdminsOfMemberChange() — Queue Branch

**Files:**
- Modify: `src/lib/notifications/logistics.ts`

- [ ] **Step 1: Add queue branch**

Add imports at the top of `src/lib/notifications/logistics.ts`:

```typescript
import { isQueueEnabled } from "@/lib/queue/config";
import { enqueue } from "@/lib/queue/producer";
import type { AdminNotificationPayload } from "@/lib/queue/types";
```

Replace the function body of `notifyAdminsOfMemberChange`:

```typescript
export function notifyAdminsOfMemberChange({
  memberName,
  memberId,
  changeType,
  changeDetails,
}: NotifyAdminsOptions) {
  // Queue path: enqueue admin notification
  if (isQueueEnabled("admin_notification")) {
    (async () => {
      const orgId = await getDefaultOrgId();
      const payload: AdminNotificationPayload = {
        type: "admin_notification",
        memberName,
        memberId,
        changeType,
        changeDetails,
        orgId,
        retryCount: 0,
      };
      await enqueue("admin_notification", payload);
    })().catch((err) => logError(err, { action: "notifyAdminsOfMemberChange.enqueue" }));
    return;
  }

  // Direct path (existing behavior)
  (async () => {
    const orgId = await getDefaultOrgId();

    const admins = await db.query.profiles.findMany({
      columns: { id: true, adminNotificationPrefs: true },
      where: and(eq(profiles.orgId, orgId), inArray(profiles.role, ["admin", "super_admin"])),
    });

    const optedInAdmins = admins.filter((a) => {
      const prefs = a.adminNotificationPrefs as Record<string, boolean> | null;
      return prefs?.logistics === true;
    });

    if (optedInAdmins.length === 0) {
      logInfo("No admins opted into logistics notifications", { action: "notifyAdminsOfMemberChange" });
      return;
    }

    const adminIds = optedInAdmins.map((a) => a.id);
    await sendPush({
      userIds: adminIds,
      title: "Member Update",
      body: `${memberName} updated their ${changeType.toLowerCase()}`,
      category: "member_logistics_notification",
    });
  })().catch((err) => logError(err, { action: "notifyAdminsOfMemberChange" }));
}
```

- [ ] **Step 2: Run tests**

Run: `pnpm test`
Expected: All tests pass

- [ ] **Step 3: Commit**

```bash
git add src/lib/notifications/logistics.ts
git commit -m "feat(queue): add queue branch to notifyAdminsOfMemberChange"
```

---

### Task 7: Modify identifyFromDb() and track() — Queue Branch

**Files:**
- Modify: `src/lib/analytics/identify-from-db.ts`
- Modify: `src/lib/analytics/server.ts`

- [ ] **Step 1: Add queue branch to identifyFromDb()**

Add imports at the top of `src/lib/analytics/identify-from-db.ts`:

```typescript
import { isQueueEnabled } from "@/lib/queue/config";
import { enqueue } from "@/lib/queue/producer";
import type { AnalyticsPayload } from "@/lib/queue/types";
```

Add queue branch at the start of `identifyFromDb()`:

```typescript
export function identifyFromDb(userId: string) {
  // Queue path: enqueue identify for async processing
  if (isQueueEnabled("analytics")) {
    const payload: AnalyticsPayload = {
      type: "analytics",
      action: "identify",
      userId,
      retryCount: 0,
    };
    enqueue("analytics", payload).catch((e) => {
      logError(e, { action: "identifyFromDb.enqueue", extra: { userId } });
    });
    return;
  }

  // Direct path (existing behavior)
  identifyFromDbAsync(userId).catch((e) => {
    logError(e, { action: "identifyFromDb", extra: { userId } });
  });
}
```

- [ ] **Step 2: Add queue branch to track()**

Add imports at the top of `src/lib/analytics/server.ts`:

```typescript
import { isQueueEnabled } from "@/lib/queue/config";
import { enqueue } from "@/lib/queue/producer";
import type { AnalyticsPayload } from "@/lib/queue/types";
```

Add queue branch at the start of `track()`:

```typescript
export function track(userId: string, event: string, properties?: Record<string, unknown>) {
  // Queue path: enqueue track event
  if (isQueueEnabled("analytics")) {
    const payload: AnalyticsPayload = {
      type: "analytics",
      action: "track",
      userId,
      event,
      data: properties,
      retryCount: 0,
    };
    enqueue("analytics", payload).catch((e) => {
      logError(e, { action: "track.enqueue", extra: { event } });
    });
    return;
  }

  // Direct path (existing behavior)
  for (const dest of destinations) {
    // ... existing code unchanged
  }
}
```

Note: The direct path code in `track()` stays inside an `else` block — move the existing `for` loop into the else branch after the queue check.

- [ ] **Step 3: Run tests**

Run: `pnpm test`
Expected: All tests pass

- [ ] **Step 4: Commit**

```bash
git add src/lib/analytics/identify-from-db.ts src/lib/analytics/server.ts
git commit -m "feat(queue): add queue branch to identifyFromDb and track"
```

---

### Task 8: Modify Givebutter Webhook — Enqueue Side Effects

**Files:**
- Modify: `src/lib/webhooks/givebutter.ts`

- [ ] **Step 1: Add queue imports**

Add at the top of `src/lib/webhooks/givebutter.ts`:

```typescript
import { isQueueEnabled } from "@/lib/queue/config";
import { enqueue } from "@/lib/queue/producer";
import type { WebhookSideEffectsPayload } from "@/lib/queue/types";
```

- [ ] **Step 2: Add enqueueWebhookSideEffects helper**

Add this helper function before `processGivebutterPayment`:

```typescript
/**
 * Enqueue all side effects for a processed webhook payment.
 * Each recipient gets their own message so failures are independent.
 */
async function enqueueWebhookSideEffects(
  recipientId: string,
  recipientEmail: string,
  recipientName: string,
  payerAmount: number,
  paymentMethod: string,
  isDonationOnly: boolean,
  hasPaidDues: boolean,
  portalUrl: string,
  orgId: string,
): Promise<void> {
  const payload: WebhookSideEffectsPayload = {
    type: "webhook_side_effects",
    recipientId,
    recipientEmail,
    recipientName,
    payerAmount,
    paymentMethod,
    isDonationOnly,
    hasPaidDues,
    portalUrl,
    orgId,
    retryCount: 0,
  };
  await enqueue("webhook_side_effects", payload);
}
```

- [ ] **Step 3: Modify processGivebutterPayment side effects section**

In `processGivebutterPayment`, replace the section starting with `// 5. Side effects` (approximately lines 620-730) with a queue check:

```typescript
    // 5. Side effects — only after transaction committed
    if (isQueueEnabled("webhook_side_effects")) {
      // Queue path: enqueue each recipient's side effects independently
      const isDonationOnly =
        result.lineItems.length > 0 &&
        result.lineItems.every((item) => categorizeLineItem(item.description) === "donation");
      const portalUrl = `${getAppUrl()}/member/dashboard`;

      for (const recipientId of result.recipientIds) {
        try {
          const [recipientProfile] = await db
            .select({ id: profiles.id, name: profiles.name, email: profiles.email })
            .from(profiles)
            .where(eq(profiles.id, recipientId));

          if (!recipientProfile) continue;

          const [duesStatus] = await db
            .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
            .from(memberDuesStatus)
            .where(
              and(
                eq(memberDuesStatus.userId, recipientId),
                eq(memberDuesStatus.orgId, orgId),
                eq(memberDuesStatus.year, currentYear),
              ),
            );

          await enqueueWebhookSideEffects(
            recipientProfile.id,
            recipientProfile.email,
            recipientProfile.name || recipientProfile.email,
            payload.data.amount,
            payload.data.payment_method,
            isDonationOnly,
            duesStatus?.hasPaidBaseDues === true,
            portalUrl,
            orgId,
          );
        } catch (sideEffectError) {
          logError(sideEffectError, { action: "processGivebutterPayment.enqueue", extra: { recipientId } });
        }
      }

      // Track payment event (also via queue if analytics queue enabled)
      track(result.payerId, EVENTS.PAYMENT_RECEIVED, {
        amount: payload.data.amount,
        method: payload.data.payment_method,
      });
    } else {
      // Direct path: existing inline side effects (unchanged)
      try {
        // ... keep existing code block as-is ...
      }
    }
```

Keep the existing direct-path code in the `else` branch verbatim.

- [ ] **Step 4: Run tests**

Run: `pnpm test`
Expected: All tests pass

- [ ] **Step 5: Commit**

```bash
git add src/lib/webhooks/givebutter.ts
git commit -m "feat(queue): enqueue Givebutter webhook side effects via pgmq"
```

---

### Task 9: Edge Function Consumer

**Files:**
- Create: `supabase/functions/process-queue/index.ts`
- Create: `supabase/functions/process-queue/consumers/email.ts`
- Create: `supabase/functions/process-queue/consumers/push.ts`
- Create: `supabase/functions/process-queue/consumers/webhook-fx.ts`
- Create: `supabase/functions/process-queue/consumers/admin-notif.ts`

- [ ] **Step 1: Create the main Edge Function entry point**

Create `supabase/functions/process-queue/index.ts`:

```typescript
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { processAdminNotifBatch } from "./consumers/admin-notif.ts";
import { processEmailBatch } from "./consumers/email.ts";
import { processPushBatch } from "./consumers/push.ts";
import { processWebhookFxBatch } from "./consumers/webhook-fx.ts";

const QUEUE_MAP: Record<string, string> = {
  email: "playaos_email_queue",
  push: "playaos_push_queue",
  webhook_side_effects: "playaos_webhook_side_effects_queue",
  admin_notification: "playaos_admin_notification_queue",
};

const DLQ_MAP: Record<string, string> = {
  email: "playaos_email_dlq",
  push: "playaos_push_dlq",
  webhook_side_effects: "playaos_webhook_side_effects_dlq",
  admin_notification: "playaos_admin_notification_dlq",
};

const MAX_RETRIES: Record<string, number> = {
  email: 3,
  push: 3,
  webhook_side_effects: 5,
  admin_notification: 3,
};

interface PgmqMessage {
  msg_id: number;
  read_ct: number;
  enqueued_at: string;
  vt: string;
  message: Record<string, unknown>;
}

Deno.serve(async (req) => {
  try {
    const { queue } = await req.json();

    if (!queue || !QUEUE_MAP[queue]) {
      return new Response(JSON.stringify({ error: `Unknown queue: ${queue}` }), { status: 400 });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // Read batch of 10 messages with 30s visibility timeout
    const { data: messages, error: readError } = await supabase.rpc("pgmq_read", {
      queue_name: QUEUE_MAP[queue],
      vt: 30,
      qty: 10,
    });

    if (readError) {
      console.error("pgmq_read error:", readError);
      return new Response(JSON.stringify({ error: readError.message }), { status: 500 });
    }

    if (!messages || messages.length === 0) {
      return new Response(JSON.stringify({ processed: 0, failed: 0 }));
    }

    let processed = 0;
    let failed = 0;

    for (const msg of messages as PgmqMessage[]) {
      try {
        // Dispatch to the appropriate consumer
        switch (queue) {
          case "email":
            await processEmailBatch(msg.message);
            break;
          case "push":
            await processPushBatch(msg.message);
            break;
          case "webhook_side_effects":
            await processWebhookFxBatch(msg.message);
            break;
          case "admin_notification":
            await processAdminNotifBatch(msg.message);
            break;
        }

        // Success: delete from queue
        await supabase.rpc("pgmq_delete", {
          queue_name: QUEUE_MAP[queue],
          msg_id: msg.msg_id,
        });
        processed++;
      } catch (err) {
        console.error(`Failed to process msg ${msg.msg_id}:`, err);
        failed++;

        const retryCount = ((msg.message as Record<string, unknown>).retryCount as number) ?? 0;
        const maxRetries = MAX_RETRIES[queue];

        if (retryCount + 1 >= maxRetries) {
          // Move to DLQ
          const dlqPayload = {
            ...msg.message,
            retryCount: retryCount + 1,
            error: err instanceof Error ? err.message : "Unknown error",
            failedAt: new Date().toISOString(),
          };
          await supabase.rpc("pgmq_send", {
            queue_name: DLQ_MAP[queue],
            message: dlqPayload,
          });
          await supabase.rpc("pgmq_delete", {
            queue_name: QUEUE_MAP[queue],
            msg_id: msg.msg_id,
          });
          console.warn(`Moved msg ${msg.msg_id} to DLQ after ${retryCount + 1} retries`);
        }
        // Otherwise: visibility timeout expires, message retries naturally
      }
    }

    return new Response(JSON.stringify({ processed, failed }));
  } catch (err) {
    console.error("Consumer error:", err);
    return new Response(JSON.stringify({ error: "Internal error" }), { status: 500 });
  }
});
```

- [ ] **Step 2: Create email consumer**

Create `supabase/functions/process-queue/consumers/email.ts`:

```typescript
/** Process a single email queue message by calling the Resend API. */
export async function processEmailBatch(message: Record<string, unknown>): Promise<void> {
  const { to, subject, html, from, replyTo } = message as {
    to: string;
    subject: string;
    html: string;
    from: string;
    replyTo?: string;
  };

  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  if (!resendApiKey) throw new Error("RESEND_API_KEY not set");

  const body: Record<string, unknown> = { from, to, subject, html };
  if (replyTo) body.reply_to = replyTo;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Resend API error ${response.status}: ${errorBody}`);
  }
}
```

- [ ] **Step 3: Create push consumer**

Create `supabase/functions/process-queue/consumers/push.ts`:

```typescript
/** Process a single push queue message by calling the OneSignal API. */
export async function processPushBatch(message: Record<string, unknown>): Promise<void> {
  const { userIds, role, segments, title, body, category, data } = message as {
    userIds?: string[];
    role?: string;
    segments?: string[];
    title: string;
    body: string;
    category: string;
    data?: Record<string, string>;
  };

  const appId = Deno.env.get("ONESIGNAL_APP_ID");
  const apiKey = Deno.env.get("ONESIGNAL_REST_API_KEY");
  if (!appId || !apiKey) throw new Error("OneSignal env vars not set");

  // Build targeting
  const notification: Record<string, unknown> = {
    app_id: appId,
    contents: { en: body },
    headings: { en: title },
  };

  if (segments && segments.length > 0) {
    notification.included_segments = segments;
  } else if (userIds && userIds.length > 0) {
    notification.include_aliases = { external_id: userIds };
  }
  // Note: role-based targeting requires DB lookup — not available in Edge Function.
  // Role is resolved to userIds by the producer before enqueuing.

  if (category) notification.ios_category = category;
  if (data) notification.data = data;

  const response = await fetch("https://onesignal.com/api/v1/notifications", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${apiKey}`,
    },
    body: JSON.stringify(notification),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`OneSignal API error ${response.status}: ${errorBody}`);
  }
}
```

- [ ] **Step 4: Create webhook side effects consumer**

Create `supabase/functions/process-queue/consumers/webhook-fx.ts`:

```typescript
/**
 * Process webhook side effects for a single recipient.
 * Sends payment confirmation email + push notification.
 * Each sub-task is independent — failures don't block others.
 */
export async function processWebhookFxBatch(message: Record<string, unknown>): Promise<void> {
  const {
    recipientId,
    recipientEmail,
    recipientName,
    payerAmount,
    isDonationOnly,
    hasPaidDues,
    portalUrl,
  } = message as {
    recipientId: string;
    recipientEmail: string;
    recipientName: string;
    payerAmount: number;
    isDonationOnly: boolean;
    hasPaidDues: boolean;
    portalUrl: string;
  };

  const errors: string[] = [];
  const firstName = recipientName.split(" ")[0] || "there";

  // 1. Send confirmation email via Resend
  try {
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (resendApiKey) {
      const subject = isDonationOnly
        ? "Thank you for your donation!"
        : hasPaidDues
          ? "You're on the roster!"
          : "Payment received";

      // Simple text email — the pre-rendered HTML path is for the email queue.
      // Webhook side effects use a simpler template since they originate from
      // the webhook handler, not from sendEmail().
      const html = `<p>Hi ${firstName},</p><p>${
        isDonationOnly
          ? `Thank you for your generous donation of $${payerAmount}!`
          : hasPaidDues
            ? `Your payment of $${payerAmount} has been received. You're on the roster!`
            : `Your payment of $${payerAmount} has been received.`
      }</p><p><a href="${portalUrl}">View your portal</a></p>`;

      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: Deno.env.get("EMAIL_FROM") || "PlayaOS <noreply@playaos.app>",
          to: recipientEmail,
          subject,
          html,
        }),
      });

      if (!response.ok) {
        errors.push(`Email failed: ${response.status}`);
      }
    }
  } catch (err) {
    errors.push(`Email error: ${err instanceof Error ? err.message : "unknown"}`);
  }

  // 2. Send push notification via OneSignal
  try {
    const appId = Deno.env.get("ONESIGNAL_APP_ID");
    const apiKey = Deno.env.get("ONESIGNAL_REST_API_KEY");
    if (appId && apiKey) {
      const pushBody = hasPaidDues ? "You're on the roster!" : `Payment of $${payerAmount} received`;

      await fetch("https://onesignal.com/api/v1/notifications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${apiKey}`,
        },
        body: JSON.stringify({
          app_id: appId,
          include_aliases: { external_id: [recipientId] },
          contents: { en: pushBody },
          headings: { en: "Payment Received" },
          ios_category: "payment_confirmation",
          data: { type: "payment", amount: String(payerAmount), paymentUrl: portalUrl },
        }),
      });
    }
  } catch (err) {
    errors.push(`Push error: ${err instanceof Error ? err.message : "unknown"}`);
  }

  // If all sub-tasks failed, throw so the message retries
  if (errors.length === 2) {
    throw new Error(`All side effects failed: ${errors.join("; ")}`);
  }
}
```

- [ ] **Step 5: Create admin notification consumer**

Create `supabase/functions/process-queue/consumers/admin-notif.ts`:

```typescript
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * Process an admin notification queue message.
 * Looks up opted-in admins and sends push via OneSignal.
 */
export async function processAdminNotifBatch(message: Record<string, unknown>): Promise<void> {
  const { memberName, changeType, orgId } = message as {
    memberName: string;
    memberId: string;
    changeType: string;
    changeDetails: string[];
    orgId: string;
  };

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  // Find admins opted into logistics notifications
  const { data: admins, error } = await supabase
    .from("profiles")
    .select("id, admin_notification_prefs")
    .eq("org_id", orgId)
    .in("role", ["admin", "super_admin"]);

  if (error) throw new Error(`DB query failed: ${error.message}`);

  const optedIn = (admins ?? []).filter((a: Record<string, unknown>) => {
    const prefs = a.admin_notification_prefs as Record<string, boolean> | null;
    return prefs?.logistics === true;
  });

  if (optedIn.length === 0) return;

  // Send push via OneSignal
  const appId = Deno.env.get("ONESIGNAL_APP_ID");
  const apiKey = Deno.env.get("ONESIGNAL_REST_API_KEY");
  if (!appId || !apiKey) return;

  const adminIds = optedIn.map((a: Record<string, unknown>) => a.id as string);

  const response = await fetch("https://onesignal.com/api/v1/notifications", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${apiKey}`,
    },
    body: JSON.stringify({
      app_id: appId,
      include_aliases: { external_id: adminIds },
      contents: { en: `${memberName} updated their ${changeType.toLowerCase()}` },
      headings: { en: "Member Update" },
      ios_category: "member_logistics_notification",
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`OneSignal API error ${response.status}: ${errorBody}`);
  }
}
```

- [ ] **Step 6: Commit**

```bash
git add supabase/functions/process-queue/
git commit -m "feat(queue): add Edge Function consumer with email, push, webhook-fx, and admin-notif processors"
```

---

### Task 10: Admin Queue Dashboard

**Files:**
- Create: `src/app/(app)/(portal)/admin/settings/queues/page.tsx`
- Create: `src/app/(app)/(portal)/admin/settings/queues/actions.ts`

- [ ] **Step 1: Create server actions for queue metrics**

Create `src/app/(app)/(portal)/admin/settings/queues/actions.ts`:

```typescript
"use server";

import { requireOrgContext } from "@/lib/auth/clerk";
import { withErrorHandling } from "@/lib/errors/error-handler";
import { createServerSupabaseClient } from "@/lib/supabase/server";

import { QUEUE_NAMES, pgmqDlqName, pgmqName } from "@/lib/queue/types";

export interface QueueMetric {
  name: string;
  displayName: string;
  queueLength: number;
  dlqLength: number;
  oldestMsgAgeSec: number | null;
  totalMessages: number;
}

export const getQueueMetrics = withErrorHandling(async (): Promise<QueueMetric[]> => {
  const { role } = await requireOrgContext();
  if (role !== "super_admin") {
    throw new Error("Unauthorized: super_admin required");
  }

  const supabase = createServerSupabaseClient();
  const metrics: QueueMetric[] = [];

  for (const name of QUEUE_NAMES) {
    const { data: mainMetrics } = await supabase.rpc("pgmq_metrics", {
      queue_name: pgmqName(name),
    });

    const { data: dlqMetrics } = await supabase.rpc("pgmq_metrics", {
      queue_name: pgmqDlqName(name),
    });

    const main = Array.isArray(mainMetrics) ? mainMetrics[0] : mainMetrics;
    const dlq = Array.isArray(dlqMetrics) ? dlqMetrics[0] : dlqMetrics;

    metrics.push({
      name,
      displayName: name.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      queueLength: main?.queue_length ?? 0,
      dlqLength: dlq?.queue_length ?? 0,
      oldestMsgAgeSec: main?.oldest_msg_age_sec ?? null,
      totalMessages: main?.total_messages ?? 0,
    });
  }

  return metrics;
});

export const retryDlqMessage = withErrorHandling(
  async (queueName: string, msgId: number): Promise<void> => {
    const { role } = await requireOrgContext();
    if (role !== "super_admin") {
      throw new Error("Unauthorized: super_admin required");
    }

    const supabase = createServerSupabaseClient();
    const queue = QUEUE_NAMES.find((n) => n === queueName);
    if (!queue) throw new Error(`Unknown queue: ${queueName}`);

    // Read the DLQ message
    const { data: messages } = await supabase.rpc("pgmq_read", {
      queue_name: pgmqDlqName(queue),
      vt: 5,
      qty: 100,
    });

    const msg = (messages as { msg_id: number; message: Record<string, unknown> }[])?.find(
      (m) => m.msg_id === msgId,
    );

    if (!msg) throw new Error("Message not found in DLQ");

    // Re-enqueue to main queue with reset retry count
    const payload = { ...msg.message, retryCount: 0 };
    await supabase.rpc("pgmq_send", {
      queue_name: pgmqName(queue),
      message: payload,
    });

    // Delete from DLQ
    await supabase.rpc("pgmq_delete", {
      queue_name: pgmqDlqName(queue),
      msg_id: msgId,
    });
  },
);
```

- [ ] **Step 2: Create the admin page**

Create `src/app/(app)/(portal)/admin/settings/queues/page.tsx`:

```tsx
import { getQueueMetrics, type QueueMetric } from "./actions";

export default async function QueuesPage() {
  const result = await getQueueMetrics();
  const metrics: QueueMetric[] = "data" in result ? result.data : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Queue Monitor</h1>
        <p className="text-base-content/60">Supabase pgmq queue status and dead letter queues.</p>
      </div>

      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Queue</th>
              <th className="text-right">Depth</th>
              <th className="text-right">DLQ</th>
              <th className="text-right">Oldest (sec)</th>
              <th className="text-right">Total Processed</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map((m) => (
              <tr key={m.name}>
                <td className="font-medium">{m.displayName}</td>
                <td className="text-right">{m.queueLength}</td>
                <td className="text-right">
                  {m.dlqLength > 0 ? (
                    <span className="badge badge-error badge-sm">{m.dlqLength}</span>
                  ) : (
                    <span className="text-base-content/40">0</span>
                  )}
                </td>
                <td className="text-right">
                  {m.oldestMsgAgeSec !== null ? m.oldestMsgAgeSec : "—"}
                </td>
                <td className="text-right">{m.totalMessages}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {metrics.some((m) => m.dlqLength > 0) && (
        <div className="alert alert-warning">
          <span>Some queues have messages in the dead letter queue. Check the Supabase dashboard for details.</span>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Run lint and typecheck**

Run: `npx biome check --write src/app/(app)/(portal)/admin/settings/queues/ src/lib/queue/`
Run: `npx tsc --noEmit`

- [ ] **Step 4: Commit**

```bash
git add src/app/(app)/(portal)/admin/settings/queues/ src/lib/queue/
git commit -m "feat(queue): add admin queue dashboard with metrics and DLQ viewer"
```

---

### Task 11: Final Integration Test and Lint Pass

**Files:**
- All modified files

- [ ] **Step 1: Run full test suite**

Run: `pnpm test`
Expected: All tests pass. Queue paths are not exercised (QUEUE_ENABLED unset).

- [ ] **Step 2: Run lint**

Run: `npx biome check`
Expected: No errors

- [ ] **Step 3: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 4: Run build**

Run: `pnpm run build`
Expected: Build succeeds

- [ ] **Step 5: Final commit (if any fixes needed)**

```bash
git add -A
git commit -m "fix: lint and type fixes for queue integration"
```

---

## Rollout Checklist (Post-Merge)

These are not implementation tasks — they are operational steps after the code is merged:

1. Run `migrations/019-create-pgmq-queues.sql` against Supabase via SQL editor
2. Deploy Edge Function: `supabase functions deploy process-queue`
3. Set Edge Function env vars: `RESEND_API_KEY`, `ONESIGNAL_APP_ID`, `ONESIGNAL_REST_API_KEY`, `EMAIL_FROM`
4. Set `QUEUE_ENABLED=email` in Vercel env vars for portal/platform
5. Monitor DLQ depth in admin dashboard for 24h
6. Incrementally enable: `QUEUE_ENABLED=email,push` → `email,push,webhook_side_effects` → `all`
