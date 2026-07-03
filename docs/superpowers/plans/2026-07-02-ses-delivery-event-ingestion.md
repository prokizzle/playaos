# SES delivery-event ingestion — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `npx skills use Finesssee/linear-cli@subagent-driven-development` (recommended) or `npx skills use Finesssee/linear-cli@executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every task must include Dependencies, Verification, Approval Gate, and Linear Sync instructions.

**Goal:** Ingest SES delivery/bounce/complaint events into `email_logs` via SES config-set → SNS → SQS → a cron-driven Deno edge consumer, and log every queued send.

**Architecture:** The existing pgmq send consumer captures the SES `MessageId` and writes an `email_logs` row (both SES and Resend paths). A new `process-ses-events` edge function drains an SQS queue (fed by SNS from an SES configuration set), parses each event, and applies a **priority-guarded** status update + suppression via a single Postgres RPC. All pure logic lives in `esm.sh`-free modules so vitest runs the unit tests; the `aws4fetch`/`createClient` code stays in `index.ts` (deno-checked, LocalStack-integration-tested).

**Tech Stack:** Supabase Postgres + pgmq + pg_cron, Deno edge functions, `aws4fetch` (SigV4), AWS SES v2 / SNS / SQS, Drizzle schema, Vitest, LocalStack.

**Spec:** `docs/superpowers/specs/2026-07-02-ses-delivery-event-ingestion-design.md` · **ADR:** `docs/decisions/049-ses-delivery-event-ingestion.md` · **Linear:** [PLA-798](https://linear.app/feelingmindful/issue/PLA-798)

---

## File structure

| File | Responsibility | esm.sh? / tested |
|---|---|---|
| `supabase/migrations/<ts>_email_logs_delivery_status.sql` | `email_logs` columns + index + `apply_ses_event` RPC | SQL |
| `packages/db/src/schema/schema.ts` (modify `emailLogs`) | Drizzle column defs (Node typecheck) | — |
| `supabase/functions/process-queue/consumers/email-log.ts` | `buildEmailLogRow(payload, sesMessageId)` — pure | no / **vitest** |
| `supabase/functions/process-queue/consumers/email.ts` (modify) | SES send + `ConfigurationSetName` + MessageId + write log (swallow) | yes / deno-check |
| `supabase/functions/process-queue/index.ts` (modify) | pass Supabase client + msg into email consumer | yes / deno-check |
| `supabase/functions/process-ses-events/parse.ts` | `parseSqsBody(body)` — raw + SNS envelope → `SesEvent \| null` | no / **vitest** |
| `supabase/functions/process-ses-events/map.ts` | `mapEvent` + `statusPriority` + `isFromAccount` — pure | no / **vitest** |
| `supabase/functions/process-ses-events/index.ts` | auth, SQS drain (aws4fetch), RPC apply, ack | yes / deno-check + LocalStack |
| `supabase/migrations/<ts>_schedule_process_ses_events.sql` | cron schedule for the consumer | SQL |
| `scripts/setup-local.sh` (modify) | LocalStack config set + SNS + SQS + DLQ + subscription | bash |
| `.env.example` (modify) | `SES_CONFIGURATION_SET`, `SES_EVENTS_SQS_URL`, `AWS_SES_ACCOUNT_ID` | — |
| `supabase/functions/process-ses-events/index.integration.test.ts` | LocalStack round-trip (gated on env) | vitest (opt-in) |

---

### Task 1: DB migration — `email_logs` columns, index, `apply_ses_event` RPC

**Files:**
- Create: `supabase/migrations/<timestamp>_email_logs_delivery_status.sql`
- Modify: `packages/db/src/schema/schema.ts` (the `emailLogs` pgTable, ~line 2514)

**Dependencies:** None

**Verification:** `supabase db lint` (0 errors) **and** `pnpm --filter @playa-os/db run typecheck`

**Approval Gate:** DB migration — controller reviews the SQL (schema change + new RPC) before it is applied to any hosted environment.

**Linear Sync:** Comment on PLA-798 with the migration filename + lint/typecheck output.

- [ ] **Step 1: Create the migration file**

Run: `supabase migration new email_logs_delivery_status` — then put this in the created file:

```sql
-- PLA-798: SES delivery-event ingestion — email_logs status columns + apply RPC
ALTER TABLE public.email_logs
  ADD COLUMN IF NOT EXISTS ses_message_id text,
  ADD COLUMN IF NOT EXISTS status         text NOT NULL DEFAULT 'sent',
  ADD COLUMN IF NOT EXISTS delivered_at   timestamptz,
  ADD COLUMN IF NOT EXISTS bounced_at     timestamptz,
  ADD COLUMN IF NOT EXISTS complained_at  timestamptz,
  ADD COLUMN IF NOT EXISTS bounce_type    text;  -- 'Permanent' | 'Transient' | 'Undetermined'

CREATE INDEX IF NOT EXISTS idx_email_logs_ses_message_id
  ON public.email_logs (ses_message_id);

-- Priority-guarded status apply + suppression, atomic. Returns true iff a row matched.
-- Status priority: terminal (bounced=permanent / complained / rejected) = 5,
-- delivered = 3, deferred (transient bounce) = 2, sent = 1. An update applies only
-- when the incoming priority >= the current row's priority, so a late Delivery cannot
-- overwrite a terminal status and a transient bounce cannot clobber a delivery.
CREATE OR REPLACE FUNCTION public.apply_ses_event(
  p_message_id    text,
  p_status        text,
  p_priority      int,
  p_delivered_at  timestamptz,
  p_bounced_at    timestamptz,
  p_complained_at timestamptz,
  p_bounce_type   text,
  p_suppress      boolean,
  p_recipients    text[]
) RETURNS boolean
LANGUAGE plpgsql
AS $$
DECLARE
  v_id  uuid;
  v_org uuid;
  v_cur_priority int;
  r text;
BEGIN
  SELECT id, org_id,
         CASE status
           WHEN 'complained' THEN 5 WHEN 'bounced' THEN 5 WHEN 'rejected' THEN 5
           WHEN 'delivered'  THEN 3 WHEN 'deferred' THEN 2 ELSE 1 END
    INTO v_id, v_org, v_cur_priority
    FROM public.email_logs
   WHERE ses_message_id = p_message_id
   LIMIT 1;

  IF v_id IS NULL THEN
    RETURN false;
  END IF;

  IF p_priority >= v_cur_priority THEN
    UPDATE public.email_logs
       SET status        = p_status,
           delivered_at  = COALESCE(p_delivered_at,  delivered_at),
           bounced_at    = COALESCE(p_bounced_at,    bounced_at),
           complained_at = COALESCE(p_complained_at, complained_at),
           bounce_type   = COALESCE(p_bounce_type,   bounce_type)
     WHERE id = v_id;
  END IF;

  IF p_suppress THEN
    FOREACH r IN ARRAY COALESCE(p_recipients, ARRAY[]::text[]) LOOP
      INSERT INTO public.suppressed_addresses (address, org_id, source_email_id, reason)
      VALUES (r, v_org, v_id,
              CASE WHEN p_status = 'complained' THEN 'complaint' ELSE 'hard_bounce' END)
      ON CONFLICT (address, org_id) DO NOTHING;
    END LOOP;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_ses_event(text,text,int,timestamptz,timestamptz,timestamptz,text,boolean,text[]) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_ses_event(text,text,int,timestamptz,timestamptz,timestamptz,text,boolean,text[]) TO service_role;
```

- [ ] **Step 2: Hand-add the columns to the Drizzle schema**

`pnpm db:pull` requires the migration already applied to a live DB; add the columns by hand so Node typecheck passes now (db:pull will reconcile post-merge — Supabase auto-applies migrations on merge to main). In `packages/db/src/schema/schema.ts`, inside the `emailLogs` `pgTable(... { ... })` column block (after `orgId`), add:

```ts
    sesMessageId: text("ses_message_id"),
    status: text().default("sent").notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true, mode: "string" }),
    bouncedAt: timestamp("bounced_at", { withTimezone: true, mode: "string" }),
    complainedAt: timestamp("complained_at", { withTimezone: true, mode: "string" }),
    bounceType: text("bounce_type"),
```

And in the table's index array, add:

```ts
    index("idx_email_logs_ses_message_id").using("btree", table.sesMessageId.asc().nullsLast().op("text_ops")),
```

- [ ] **Step 3: Verify**

Run: `supabase db lint` → Expected: no errors on the new migration.
Run: `pnpm --filter @playa-os/db run typecheck` → Expected: passes (new Drizzle columns resolve).

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/*_email_logs_delivery_status.sql packages/db/src/schema/schema.ts
git commit -m "feat(PLA-798): email_logs delivery-status columns + apply_ses_event RPC"
```

---

### Task 2: Pure send-log row builder + test

**Files:**
- Create: `supabase/functions/process-queue/consumers/email-log.ts`
- Test: `supabase/functions/process-queue/consumers/email-log.test.ts`

**Dependencies:** None

**Verification:** `pnpm vitest run supabase/functions/process-queue/consumers/email-log.test.ts`

**Approval Gate:** none

**Linear Sync:** Comment on PLA-798 with the vitest pass output.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { buildEmailLogRow } from "./email-log";

describe("buildEmailLogRow", () => {
  const base = { to: "a@b.com", subject: "Hi", emailType: "welcome", from: "x", orgId: "org-1" };

  it("maps payload + ses message id to a snake_case row", () => {
    const row = buildEmailLogRow({ ...base, memberId: "m-1", broadcastId: "b-1" }, "ses-123");
    expect(row).toEqual({
      org_id: "org-1", user_id: "m-1", email_type: "welcome",
      subject: "Hi", broadcast_id: "b-1", ses_message_id: "ses-123", status: "sent",
    });
  });

  it("nulls optional fields and ses id (Resend path)", () => {
    const row = buildEmailLogRow(base, null);
    expect(row.user_id).toBeNull();
    expect(row.broadcast_id).toBeNull();
    expect(row.ses_message_id).toBeNull();
    expect(row.status).toBe("sent");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run supabase/functions/process-queue/consumers/email-log.test.ts`
Expected: FAIL — cannot find module `./email-log`.

- [ ] **Step 3: Write the implementation**

```ts
// Pure, esm.sh-free so vitest can import it. Builds the email_logs insert row.
export interface EmailLogInput {
  orgId: string;
  emailType: string;
  subject: string;
  memberId?: string;
  broadcastId?: string;
}

export interface EmailLogRow {
  org_id: string;
  user_id: string | null;
  email_type: string;
  subject: string;
  broadcast_id: string | null;
  ses_message_id: string | null;
  status: string;
}

export function buildEmailLogRow(payload: EmailLogInput, sesMessageId: string | null): EmailLogRow {
  return {
    org_id: payload.orgId,
    user_id: payload.memberId ?? null,
    email_type: payload.emailType,
    subject: payload.subject,
    broadcast_id: payload.broadcastId ?? null,
    ses_message_id: sesMessageId,
    status: "sent",
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run supabase/functions/process-queue/consumers/email-log.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/process-queue/consumers/email-log.ts supabase/functions/process-queue/consumers/email-log.test.ts
git commit -m "feat(PLA-798): pure email_logs row builder + test"
```

---

### Task 3: Send-side wiring — capture MessageId, config set, write log

**Files:**
- Modify: `supabase/functions/process-queue/consumers/email.ts`
- Modify: `supabase/functions/process-queue/index.ts:104` (the `case "email"` call)

**Dependencies:** Task 1 (columns), Task 2 (`buildEmailLogRow`)

**Verification:** `deno check supabase/functions/process-queue/consumers/email.ts supabase/functions/process-queue/index.ts` **and** `pnpm vitest run supabase/functions/process-queue` (existing consumer tests still pass)

**Approval Gate:** none

**Linear Sync:** Comment on PLA-798 with deno-check + vitest output; note that event emission stays dark until `SES_CONFIGURATION_SET` is set.

- [ ] **Step 1: Make `sendViaSes` return the MessageId and attach the config set**

In `supabase/functions/process-queue/consumers/email.ts`, change `sendViaSes` to return `Promise<string | null>` and add the config set. Replace the body block that builds `body` and checks the response:

```ts
async function sendViaSes(payload: EmailPayload): Promise<string | null> {
  const region = Deno.env.get("AWS_REGION") ?? "us-east-1";
  const accessKeyId = Deno.env.get("AWS_ACCESS_KEY_ID_SES");
  const secretAccessKey = Deno.env.get("AWS_SECRET_ACCESS_KEY_SES");
  if (!accessKeyId || !secretAccessKey) {
    throw new Error("Missing AWS_ACCESS_KEY_ID_SES or AWS_SECRET_ACCESS_KEY_SES");
  }

  const aws = new AwsClient({ accessKeyId, secretAccessKey, region, service: "ses" });
  const url = `https://email.${region}.amazonaws.com/v2/email/outbound-emails`;
  const configurationSet = Deno.env.get("SES_CONFIGURATION_SET");

  const body: Record<string, unknown> = {
    FromEmailAddress: payload.from,
    Destination: { ToAddresses: [payload.to] },
    ReplyToAddresses: payload.replyTo ? [payload.replyTo] : undefined,
    Content: {
      Simple: {
        Subject: { Data: payload.subject, Charset: "UTF-8" },
        Body: { Html: { Data: payload.html, Charset: "UTF-8" } },
      },
    },
  };
  if (configurationSet) body.ConfigurationSetName = configurationSet;

  const response = await aws.fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`SES API error ${response.status}: ${errorBody}`);
  }

  // SES v2 SendEmail response: { "MessageId": "..." }
  const json = (await response.json().catch(() => null)) as { MessageId?: string } | null;
  return json?.MessageId ?? null;
}
```

- [ ] **Step 2: Write the log after send in `processEmailMessage`**

Add the import at the top of `email.ts`:

```ts
import { buildEmailLogRow } from "./email-log.ts";
```

Change the signature and body of `processEmailMessage` so it accepts the Supabase client and writes the log for BOTH paths (Resend id/`null`), swallowing write errors:

```ts
// `supabase` is the service-role client created in index.ts. Typed loosely to avoid
// importing @supabase/supabase-js types into this file's public signature.
// deno-lint-ignore no-explicit-any
export async function processEmailMessage(message: Record<string, unknown>, supabase: any): Promise<void> {
  const { to, subject, html, from, replyTo, emailType, orgId, memberId, broadcastId } = message as {
    to: string; subject: string; html: string; from: string; replyTo?: string;
    emailType: string; orgId: string; memberId?: string; broadcastId?: string;
  };

  let sesMessageId: string | null = null;
  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  if (resendApiKey) {
    await sendViaResend({ to, subject, html, from, replyTo, apiKey: resendApiKey });
  } else {
    sesMessageId = await sendViaSes({ to, subject, html, from, replyTo });
  }

  // Log AFTER a successful send. Swallow write errors: the send already happened, so a
  // failed log must NOT rethrow (that would trigger pgmq redelivery + a duplicate send).
  try {
    const row = buildEmailLogRow({ orgId, emailType, subject, memberId, broadcastId }, sesMessageId);
    const { error } = await supabase.from("email_logs").insert(row);
    if (error) console.error("email_logs insert failed (swallowed):", error);
  } catch (err) {
    console.error("email_logs insert threw (swallowed):", err);
  }
}
```

- [ ] **Step 3: Pass the client from `index.ts`**

In `supabase/functions/process-queue/index.ts`, the `case "email"` branch (currently `await processEmailMessage(msg.message);`) becomes:

```ts
          case "email":
            await processEmailMessage(msg.message, supabase);
            break;
```

- [ ] **Step 4: Verify**

Run: `deno check supabase/functions/process-queue/consumers/email.ts supabase/functions/process-queue/index.ts`
Expected: no type errors.
Run: `pnpm vitest run supabase/functions/process-queue`
Expected: existing consumer tests pass (email.ts has no vitest test — it imports esm.sh — which is expected).

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/process-queue/consumers/email.ts supabase/functions/process-queue/index.ts
git commit -m "feat(PLA-798): capture SES MessageId, set config set, log queued sends"
```

---

### Task 4: `parse.ts` — SQS body → SesEvent

**Files:**
- Create: `supabase/functions/process-ses-events/parse.ts`
- Test: `supabase/functions/process-ses-events/parse.test.ts`

**Dependencies:** None

**Verification:** `pnpm vitest run supabase/functions/process-ses-events/parse.test.ts`

**Approval Gate:** none

**Linear Sync:** Comment on PLA-798 with the vitest pass output.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { parseSqsBody } from "./parse";

const sesEvent = { eventType: "Delivery", mail: { messageId: "m-1" }, delivery: { timestamp: "2026-07-02T00:00:00Z" } };

describe("parseSqsBody", () => {
  it("parses a raw SES event body", () => {
    expect(parseSqsBody(JSON.stringify(sesEvent))?.mail.messageId).toBe("m-1");
  });
  it("unwraps an SNS envelope", () => {
    const env = JSON.stringify({ Type: "Notification", Message: JSON.stringify(sesEvent) });
    expect(parseSqsBody(env)?.eventType).toBe("Delivery");
  });
  it("returns null on non-JSON", () => {
    expect(parseSqsBody("not json")).toBeNull();
  });
  it("returns null when required fields are missing", () => {
    expect(parseSqsBody(JSON.stringify({ eventType: "Delivery" }))).toBeNull();
    expect(parseSqsBody(JSON.stringify({ mail: { messageId: "x" } }))).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run supabase/functions/process-ses-events/parse.test.ts`
Expected: FAIL — cannot find module `./parse`.

- [ ] **Step 3: Write the implementation**

```ts
export interface SesEvent {
  eventType: string;
  mail: { messageId: string; sendingAccountId?: string; destination?: string[] };
  bounce?: { bounceType?: string; timestamp?: string; bouncedRecipients?: { emailAddress: string }[] };
  complaint?: { timestamp?: string; complainedRecipients?: { emailAddress: string }[] };
  delivery?: { timestamp?: string };
}

/** Parse an SQS message body into a SesEvent. Handles raw delivery (body IS the event)
 *  and the SNS envelope fallback ({ Type: "Notification", Message: "<json>" }). */
export function parseSqsBody(body: string): SesEvent | null {
  let obj: unknown;
  try {
    obj = JSON.parse(body);
  } catch {
    return null;
  }
  if (obj && typeof obj === "object" && (obj as Record<string, unknown>).Type === "Notification") {
    const inner = (obj as Record<string, unknown>).Message;
    if (typeof inner !== "string") return null;
    try {
      obj = JSON.parse(inner);
    } catch {
      return null;
    }
  }
  const e = obj as Partial<SesEvent> | null;
  if (!e || typeof e.eventType !== "string" || !e.mail || typeof e.mail.messageId !== "string") {
    return null;
  }
  return e as SesEvent;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run supabase/functions/process-ses-events/parse.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/process-ses-events/parse.ts supabase/functions/process-ses-events/parse.test.ts
git commit -m "feat(PLA-798): SES event parser (raw + SNS envelope)"
```

---

### Task 5: `map.ts` — event → status, priority, suppression, account guard

**Files:**
- Create: `supabase/functions/process-ses-events/map.ts`
- Test: `supabase/functions/process-ses-events/map.test.ts`

**Dependencies:** Task 4 (`SesEvent` type)

**Verification:** `pnpm vitest run supabase/functions/process-ses-events/map.test.ts`

**Approval Gate:** none

**Linear Sync:** Comment on PLA-798 with the vitest pass output.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { isFromAccount, mapEvent, statusPriority } from "./map";
import type { SesEvent } from "./parse";

const ev = (o: Partial<SesEvent>): SesEvent => ({ eventType: "X", mail: { messageId: "m" }, ...o } as SesEvent);

describe("statusPriority", () => {
  it("orders terminal above delivered above deferred above sent", () => {
    expect(statusPriority("bounced")).toBe(5);
    expect(statusPriority("complained")).toBe(5);
    expect(statusPriority("rejected")).toBe(5);
    expect(statusPriority("delivered")).toBe(3);
    expect(statusPriority("deferred")).toBe(2);
    expect(statusPriority("sent")).toBe(1);
  });
});

describe("mapEvent", () => {
  it("Delivery → delivered (priority 3)", () => {
    const m = mapEvent(ev({ eventType: "Delivery", delivery: { timestamp: "t" } }));
    expect(m).toMatchObject({ status: "delivered", priority: 3, deliveredAt: "t", suppress: false });
  });
  it("Permanent bounce → bounced + suppress + recipients", () => {
    const m = mapEvent(ev({ eventType: "Bounce", bounce: { bounceType: "Permanent", timestamp: "t", bouncedRecipients: [{ emailAddress: "a@b.com" }] } }));
    expect(m).toMatchObject({ status: "bounced", priority: 5, bounceType: "Permanent", suppress: true, recipients: ["a@b.com"] });
  });
  it("Transient bounce → deferred, no suppress", () => {
    const m = mapEvent(ev({ eventType: "Bounce", bounce: { bounceType: "Transient", timestamp: "t", bouncedRecipients: [{ emailAddress: "a@b.com" }] } }));
    expect(m).toMatchObject({ status: "deferred", priority: 2, suppress: false });
  });
  it("Complaint → complained + suppress", () => {
    const m = mapEvent(ev({ eventType: "Complaint", complaint: { timestamp: "t", complainedRecipients: [{ emailAddress: "c@d.com" }] } }));
    expect(m).toMatchObject({ status: "complained", priority: 5, suppress: true, recipients: ["c@d.com"] });
  });
  it("Reject → rejected", () => {
    expect(mapEvent(ev({ eventType: "Reject" }))).toMatchObject({ status: "rejected", priority: 5 });
  });
  it("unknown event → status null (ack + ignore)", () => {
    expect(mapEvent(ev({ eventType: "Open" })).status).toBeNull();
  });
});

describe("isFromAccount", () => {
  it("passes when account matches or expected is empty", () => {
    expect(isFromAccount(ev({ mail: { messageId: "m", sendingAccountId: "123" } }), "123")).toBe(true);
    expect(isFromAccount(ev({}), "")).toBe(true);
  });
  it("fails on mismatch", () => {
    expect(isFromAccount(ev({ mail: { messageId: "m", sendingAccountId: "999" } }), "123")).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run supabase/functions/process-ses-events/map.test.ts`
Expected: FAIL — cannot find module `./map`.

- [ ] **Step 3: Write the implementation**

```ts
import type { SesEvent } from "./parse.ts";

export interface MappedEvent {
  status: string | null; // null → ack + ignore (Send/Open/Click/DeliveryDelay/…)
  priority: number;
  deliveredAt: string | null;
  bouncedAt: string | null;
  complainedAt: string | null;
  bounceType: string | null;
  suppress: boolean;
  recipients: string[];
}

export function statusPriority(status: string): number {
  switch (status) {
    case "bounced":
    case "complained":
    case "rejected":
      return 5;
    case "delivered":
      return 3;
    case "deferred":
      return 2;
    default:
      return 1; // sent
  }
}

const NONE: MappedEvent = {
  status: null, priority: 0, deliveredAt: null, bouncedAt: null,
  complainedAt: null, bounceType: null, suppress: false, recipients: [],
};

export function mapEvent(event: SesEvent): MappedEvent {
  switch (event.eventType) {
    case "Delivery":
      return { ...NONE, status: "delivered", priority: 3, deliveredAt: event.delivery?.timestamp ?? null };
    case "Bounce": {
      const permanent = event.bounce?.bounceType === "Permanent";
      const recipients = (event.bounce?.bouncedRecipients ?? []).map((r) => r.emailAddress);
      const status = permanent ? "bounced" : "deferred";
      return {
        ...NONE,
        status,
        priority: statusPriority(status),
        bouncedAt: event.bounce?.timestamp ?? null,
        bounceType: event.bounce?.bounceType ?? null,
        suppress: permanent,
        recipients,
      };
    }
    case "Complaint":
      return {
        ...NONE,
        status: "complained",
        priority: 5,
        complainedAt: event.complaint?.timestamp ?? null,
        suppress: true,
        recipients: (event.complaint?.complainedRecipients ?? []).map((r) => r.emailAddress),
      };
    case "Reject":
      return { ...NONE, status: "rejected", priority: 5 };
    default:
      return NONE;
  }
}

/** Defense-in-depth: raw SNS delivery strips the signature, so verify the SES account.
 *  An empty expected id disables the check (dev/unset). */
export function isFromAccount(event: SesEvent, expectedAccountId: string): boolean {
  if (!expectedAccountId) return true;
  return event.mail.sendingAccountId === expectedAccountId;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run supabase/functions/process-ses-events/map.test.ts`
Expected: PASS (all cases).

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/process-ses-events/map.ts supabase/functions/process-ses-events/map.test.ts
git commit -m "feat(PLA-798): SES event → status/priority/suppression mapping"
```

---

### Task 6: `index.ts` — SQS drain consumer

**Files:**
- Create: `supabase/functions/process-ses-events/index.ts`

**Dependencies:** Task 1 (`apply_ses_event` RPC), Task 4 (`parse`), Task 5 (`map`)

**Verification:** `deno check supabase/functions/process-ses-events/index.ts`

**Approval Gate:** none

**Linear Sync:** Comment on PLA-798 with the deno-check result; note the function is a no-op until `SES_EVENTS_SQS_URL` is set (dark launch).

- [ ] **Step 1: Write the implementation**

```ts
import { AwsClient } from "https://esm.sh/aws4fetch@1";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { parseSqsBody } from "./parse.ts";
import { isFromAccount, mapEvent } from "./map.ts";

const MAX_BATCHES = 20; // drain cap per invocation (10 msgs each) — bounds wall-clock

interface SqsMessage {
  MessageId: string;
  ReceiptHandle: string;
  Body: string;
}

async function sqsCall(aws: AwsClient, region: string, target: string, payload: unknown): Promise<Response> {
  return aws.fetch(`https://sqs.${region}.amazonaws.com/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.0",
      "X-Amz-Target": `AmazonSQS.${target}`,
    },
    body: JSON.stringify(payload),
  });
}

Deno.serve(async (req) => {
  try {
    const authHeader = req.headers.get("Authorization");
    const expectedKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!authHeader || !expectedKey || authHeader !== `Bearer ${expectedKey}`) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
    }

    const queueUrl = Deno.env.get("SES_EVENTS_SQS_URL");
    if (!queueUrl) return new Response(JSON.stringify({ processed: 0, note: "SES_EVENTS_SQS_URL unset" }));

    const region = Deno.env.get("AWS_REGION") ?? "us-east-1";
    const accessKeyId = Deno.env.get("AWS_ACCESS_KEY_ID_SES");
    const secretAccessKey = Deno.env.get("AWS_SECRET_ACCESS_KEY_SES");
    if (!accessKeyId || !secretAccessKey) {
      return new Response(JSON.stringify({ error: "Missing AWS SES creds" }), { status: 500 });
    }
    const expectedAccount = Deno.env.get("AWS_SES_ACCOUNT_ID") ?? "";

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!supabaseUrl) return new Response(JSON.stringify({ error: "Missing SUPABASE_URL" }), { status: 500 });
    const supabase = createClient(supabaseUrl, expectedKey);

    const aws = new AwsClient({ accessKeyId, secretAccessKey, region, service: "sqs" });

    let processed = 0;
    let skipped = 0;
    let retried = 0;

    for (let batch = 0; batch < MAX_BATCHES; batch++) {
      const recvRes = await sqsCall(aws, region, "ReceiveMessage", {
        QueueUrl: queueUrl,
        MaxNumberOfMessages: 10,
        WaitTimeSeconds: 0,
      });
      if (!recvRes.ok) {
        console.error("SQS ReceiveMessage failed:", recvRes.status, await recvRes.text());
        break;
      }
      const { Messages } = (await recvRes.json()) as { Messages?: SqsMessage[] };
      if (!Messages || Messages.length === 0) break; // queue drained

      for (const msg of Messages) {
        const event = parseSqsBody(msg.Body);
        let ack = true;

        if (!event) {
          console.error("Unparseable SES event, acking:", msg.MessageId);
        } else if (!isFromAccount(event, expectedAccount)) {
          console.error("SES event from unexpected account, acking:", event.mail.sendingAccountId);
        } else {
          const m = mapEvent(event);
          if (m.status === null) {
            skipped++; // ignored event type → ack
          } else {
            const { data: matched, error } = await supabase.rpc("apply_ses_event", {
              p_message_id: event.mail.messageId,
              p_status: m.status,
              p_priority: m.priority,
              p_delivered_at: m.deliveredAt,
              p_bounced_at: m.bouncedAt,
              p_complained_at: m.complainedAt,
              p_bounce_type: m.bounceType,
              p_suppress: m.suppress,
              p_recipients: m.recipients,
            });
            if (error) {
              console.error("apply_ses_event failed, leaving for retry:", error);
              ack = false;
            } else if (matched === false) {
              ack = false; // send not logged yet → retry (visibility timeout), DLQ after N
              retried++;
            } else {
              processed++;
            }
          }
        }

        if (ack) {
          const delRes = await sqsCall(aws, region, "DeleteMessage", {
            QueueUrl: queueUrl,
            ReceiptHandle: msg.ReceiptHandle,
          });
          if (!delRes.ok) console.error("SQS DeleteMessage failed:", msg.MessageId, await delRes.text());
        }
      }
    }

    return new Response(JSON.stringify({ processed, skipped, retried }));
  } catch (err) {
    console.error("process-ses-events error:", err);
    return new Response(JSON.stringify({ error: "Internal error" }), { status: 500 });
  }
});
```

- [ ] **Step 2: Verify**

Run: `deno check supabase/functions/process-ses-events/index.ts`
Expected: no type errors.

- [ ] **Step 3: Commit**

```bash
git add supabase/functions/process-ses-events/index.ts
git commit -m "feat(PLA-798): process-ses-events SQS drain consumer"
```

---

### Task 7: Cron migration — schedule the consumer

**Files:**
- Create: `supabase/migrations/<timestamp>_schedule_process_ses_events.sql`

**Dependencies:** Task 6 (the function must exist before its cron is meaningful)

**Verification:** `supabase db lint`

**Approval Gate:** DB migration — controller reviews the cron schedule before apply.

**Linear Sync:** Comment on PLA-798 with the migration filename + lint output.

- [ ] **Step 1: Create the migration**

Run: `supabase migration new schedule_process_ses_events` — put this in the file (mirrors `20260326000000_create_pgmq_queues.sql`, incl. the idempotency guard):

```sql
-- PLA-798: schedule the SES events SQS drain (1-minute; no-op until SES_EVENTS_SQS_URL set)
SELECT cron.unschedule('process-ses-events')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-ses-events');

SELECT cron.schedule(
  'process-ses-events',
  '* * * * *',
  $$SELECT net.http_post(
      url := current_setting('app.settings.supabase_url') || '/functions/v1/process-ses-events',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key'),
        'Content-Type', 'application/json'),
      body := '{}'::jsonb)$$
);
```

- [ ] **Step 2: Verify**

Run: `supabase db lint`
Expected: no errors on the migration.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/*_schedule_process_ses_events.sql
git commit -m "feat(PLA-798): schedule process-ses-events cron poller"
```

---

### Task 8: LocalStack + env wiring

**Files:**
- Modify: `scripts/setup-local.sh` (the LocalStack block, ~line 148-167)
- Modify: `.env.example`

**Dependencies:** None (documentation/dev-infra; logically after Task 6)

**Verification:** `bash -n scripts/setup-local.sh` (syntax) **and** manual `pnpm dev:setup` run creates the resources (see step 3)

**Approval Gate:** none

**Linear Sync:** Comment on PLA-798 listing the LocalStack resources + the two new env vars.

- [ ] **Step 1: Add the LocalStack resources**

In `scripts/setup-local.sh`, inside the LocalStack setup block (near the existing `sns create-topic` for `playaos-push`), add:

```bash
    # SES configuration set + SNS topic + SQS queue (+ DLQ) for delivery-event ingestion (PLA-798)
    $LOCALSTACK ses create-configuration-set --configuration-set "Name=playaos-email" 2>/dev/null || true
    EVT_TOPIC=$($LOCALSTACK sns create-topic --name playaos-ses-events --query 'TopicArn' --output text 2>/dev/null)
    DLQ_URL=$($LOCALSTACK sqs create-queue --queue-name playaos-ses-events-dlq --query 'QueueUrl' --output text 2>/dev/null)
    DLQ_ARN=$($LOCALSTACK sqs get-queue-attributes --queue-url "$DLQ_URL" --attribute-names QueueArn --query 'Attributes.QueueArn' --output text 2>/dev/null)
    EVT_URL=$($LOCALSTACK sqs create-queue --queue-name playaos-ses-events \
      --attributes "{\"VisibilityTimeout\":\"60\",\"RedrivePolicy\":\"{\\\"deadLetterTargetArn\\\":\\\"$DLQ_ARN\\\",\\\"maxReceiveCount\\\":\\\"5\\\"}\"}" \
      --query 'QueueUrl' --output text 2>/dev/null)
    EVT_ARN=$($LOCALSTACK sqs get-queue-attributes --queue-url "$EVT_URL" --attribute-names QueueArn --query 'Attributes.QueueArn' --output text 2>/dev/null)
    $LOCALSTACK sns subscribe --topic-arn "$EVT_TOPIC" --protocol sqs --notification-endpoint "$EVT_ARN" \
      --attributes '{"RawMessageDelivery":"true"}' 2>/dev/null || true
    ok "SES config set + SNS→SQS (raw) events pipeline created (queue: $EVT_URL)"
```

- [ ] **Step 2: Add env vars to `.env.example`**

Append under the AWS/email section:

```bash
# SES delivery-event ingestion (PLA-798) — leave blank to keep the feature dark
SES_CONFIGURATION_SET=
SES_EVENTS_SQS_URL=
AWS_SES_ACCOUNT_ID=
```

- [ ] **Step 3: Verify**

Run: `bash -n scripts/setup-local.sh`
Expected: no syntax errors.
Run (manual, if LocalStack is up): `pnpm dev:setup` then
`aws --endpoint-url=http://localhost:4566 sqs list-queues` → Expected: shows `playaos-ses-events` + `-dlq`.

- [ ] **Step 4: Commit**

```bash
git add scripts/setup-local.sh .env.example
git commit -m "feat(PLA-798): LocalStack SES→SNS→SQS pipeline + env vars"
```

---

### Task 9: LocalStack integration test (opt-in)

**Files:**
- Create: `supabase/functions/process-ses-events/index.integration.test.ts`

**Dependencies:** Task 6, Task 8

**Verification:** `SES_EVENTS_SQS_URL=... pnpm vitest run supabase/functions/process-ses-events/index.integration.test.ts` (skips when env unset)

**Approval Gate:** none

**Linear Sync:** Comment on PLA-798 with the integration result (or "skipped — LocalStack not running").

- [ ] **Step 1: Write the test (self-skips without LocalStack env)**

```ts
import { describe, expect, it } from "vitest";

// Opt-in: only runs when a LocalStack SQS URL is provided. Publishes a synthetic SES
// event to SNS, then asserts the message is receivable + deletable on the events queue.
const QUEUE = process.env.SES_EVENTS_SQS_URL;
const TOPIC = process.env.SES_EVENTS_SNS_ARN;
const ENDPOINT = process.env.AWS_ENDPOINT_URL ?? "http://localhost:4566";
const run = QUEUE && TOPIC ? describe : describe.skip;

run("process-ses-events (LocalStack)", () => {
  it("delivers a Bounce event through SNS→SQS with raw delivery", async () => {
    const { SNSClient, PublishCommand } = await import("@aws-sdk/client-sns");
    const { SQSClient, ReceiveMessageCommand, DeleteMessageCommand } = await import("@aws-sdk/client-sqs");
    const sns = new SNSClient({ endpoint: ENDPOINT, region: "us-east-1" });
    const sqs = new SQSClient({ endpoint: ENDPOINT, region: "us-east-1" });

    const event = {
      eventType: "Bounce",
      mail: { messageId: "it-msg-1", sendingAccountId: "000000000000" },
      bounce: { bounceType: "Permanent", timestamp: new Date().toISOString(), bouncedRecipients: [{ emailAddress: "x@y.com" }] },
    };
    await sns.send(new PublishCommand({ TopicArn: TOPIC, Message: JSON.stringify(event) }));

    // Poll the queue (raw delivery → body is the event JSON directly)
    let body: string | undefined;
    for (let i = 0; i < 10 && !body; i++) {
      const res = await sqs.send(new ReceiveMessageCommand({ QueueUrl: QUEUE, MaxNumberOfMessages: 1, WaitTimeSeconds: 1 }));
      const m = res.Messages?.[0];
      if (m) {
        body = m.Body;
        await sqs.send(new DeleteMessageCommand({ QueueUrl: QUEUE, ReceiptHandle: m.ReceiptHandle! }));
      }
    }
    expect(body).toBeTruthy();
    expect(JSON.parse(body!).mail.messageId).toBe("it-msg-1");
  });
});
```

- [ ] **Step 2: Verify**

Run: `pnpm vitest run supabase/functions/process-ses-events/index.integration.test.ts`
Expected: SKIPPED (env unset) — or PASS when `SES_EVENTS_SQS_URL` + `SES_EVENTS_SNS_ARN` point at a running LocalStack.

- [ ] **Step 3: Commit**

```bash
git add supabase/functions/process-ses-events/index.integration.test.ts
git commit -m "test(PLA-798): LocalStack SES→SNS→SQS integration (opt-in)"
```

---

### Task 10: Full verification + PR

**Files:** none (verification gate)

**Dependencies:** Tasks 1–9

**Verification:** all of:
- `npx biome check supabase/functions/process-ses-events supabase/functions/process-queue/consumers/email-log.ts` (0 errors)
- `deno check supabase/functions/process-ses-events/index.ts supabase/functions/process-queue/consumers/email.ts supabase/functions/process-queue/index.ts`
- `pnpm vitest run supabase/functions` (all edge-fn unit tests pass)
- `pnpm --filter @playa-os/db run typecheck`
- `supabase db lint`

**Approval Gate:** PR creation — controller approves opening the PR + adding the `merge-queue` label.

**Linear Sync:** Comment on PLA-798 with the full verification output + PR URL; mark PLA-798 done only after CI is green and the PR is merged.

- [ ] **Step 1: Run the full verification suite** (commands above); fix any failure at the root cause before proceeding.
- [ ] **Step 2: Push + open PR**

```bash
git push -u origin feat/pla-798-ses-delivery-event-ingestion
gh pr create --title "feat(PLA-798): SES delivery-event ingestion via SNS→SQS" \
  --body "Implements docs/superpowers/specs/2026-07-02-ses-delivery-event-ingestion-design.md (ADR-049). Closes PLA-798." 
gh pr edit <num> --add-label merge-queue
```

- [ ] **Step 3: Post-merge (manual, tracked in PLA-798):** provision AWS config set + SNS + SQS + DLQ + IAM per ADR-049 §infra, set `SES_CONFIGURATION_SET` / `SES_EVENTS_SQS_URL` / `AWS_SES_ACCOUNT_ID` in the Supabase Edge Function secrets, then verify a live send produces an `email_logs` row that transitions to `delivered`.

---

## Self-review

**Spec coverage:**
- email_logs status columns → Task 1 ✓ · apply RPC (priority guard + suppression) → Task 1 ✓
- capture MessageId + config set + log both paths + swallow → Tasks 2, 3 ✓
- SQS drain consumer (auth, aws4fetch JSON protocol, drain loop, account guard) → Tasks 4, 5, 6 ✓
- event→state mapping incl. transient=deferred, terminal precedence → Tasks 1 (RPC) + 5 (map) ✓
- suppression via suppressed_addresses (iterate recipients, ON CONFLICT) → Task 1 RPC ✓
- cron schedule (with unschedule guard) → Task 7 ✓
- AWS infra + LocalStack + env (visibility timeout, DLQ, raw delivery) → Task 8 ✓
- testing: esm.sh-free unit modules + LocalStack integration → Tasks 2,4,5,9 ✓
- dark-launch gating (both envs) → Tasks 3, 6 ✓

**Placeholder scan:** none — every code/step is concrete.

**Type consistency:** `SesEvent` (parse.ts) consumed by map.ts + index.ts; `MappedEvent` fields (`status/priority/deliveredAt/bouncedAt/complainedAt/bounceType/suppress/recipients`) match the RPC params (`p_status/p_priority/p_delivered_at/…`) used in Task 6; `buildEmailLogRow` output columns match the Task 1 migration columns; `apply_ses_event` signature identical in Task 1 (SQL) and Task 6 (rpc call). ✓

**Deviation from spec (intentional):** spec named `parse.ts`/`map.ts`/`suppression.ts`; the plan folds recipient extraction into `map.ts` (returned on `MappedEvent.recipients`) and performs the suppression INSERT inside the atomic `apply_ses_event` RPC — fewer moving parts, one round trip, transactional. No separate `suppression.ts`.
