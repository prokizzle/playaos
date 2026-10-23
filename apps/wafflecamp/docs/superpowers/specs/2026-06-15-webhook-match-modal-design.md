# Admin Webhook Match Modal

**Date:** 2026-06-15
**Status:** Approved, ready for implementation plan
**Owner:** Nick Prokesch
**Branch:** feat/webhook-match-modal

## Problem

The admin `/admin/webhooks` page lists `webhook_logs` rows, but the table only surfaces `event_type`, `provider`, and `processing_status`. When a Givebutter `transaction.succeeded` webhook fails because the payer used the "wrong" email — e.g. Theo Sadowski donated as `payer.jsmith@example.com` but is in our system as `theo.sadowski@example.com` — admins have no way to tell *who* the failed row belongs to without opening Supabase and reading the raw payload. The existing Retry button just re-runs the same email lookup that already failed, so the row sits forever.

Today the only fix is direct DB mutation: patch `payload.data.email` in the row, set `processing_status=pending`, and wait for the cron to replay. That's a developer-only workflow and leaves no audit trail of who reassigned the payment.

## Goals

1. Surface payer name, email, phone, amount, and the truncated error on the admin webhooks table so failed rows are readable at a glance.
2. Add a Match button on failed rows that opens a modal listing ranked profile candidates (by name + phone) with per-signal badges, so an admin can pick the right profile and replay the webhook in one click.
3. Allow a free-text email override for the rare case where no candidate ranks high enough.
4. Record an audit row each time an admin reassigns a webhook to a different profile.

Out of scope is listed at the bottom.

## Architecture

```
Failed webhook in webhook_logs
        │
        ▼
WebhookLogsTable (extended)
  - new columns: payer name, payer email, amount, when, truncated error
  - Match button on rows with processing_status = failed
        │ click
        ▼
MatchCandidatesModal (new)
  - left: payload summary card (name, email, phone, amount, event, error)
  - right: top-5 ranked profile candidates, each row with badges
      [✓ name]  [✓ phone]  [~ partial]
      → "view profile" link to /admin/members/<id>
  - free-text email override row when no candidate fits
  - confirm button → matchFailedWebhook server action
        │
        ▼
matchFailedWebhook(webhookId, selection)
  1. requireAuth + admin role
  2. Verify webhook is failed
  3. Resolve target profile (by id or by free-text email)
  4. Patch payload.data.email, reset status to pending, clear error/processed_at
  5. Call existing replayWebhookEntry helper
  6. Insert webhook_match_audit row
  7. invalidate.adminWebhooks()
        │
        ▼
Givebutter webhook processor re-runs → profile lookup succeeds → payment row created
```

The server owns ranking. The client only renders candidates returned by `rankCandidatesForWebhook` and submits the chosen `profileId` (or override email) back through `matchFailedWebhook`.

## WebhookLogsTable column extensions

Failed-row triage was unreadable before; the new columns surface enough context to pick the right action without opening the payload.

| Column | Source | Notes |
|---|---|---|
| Event | `event_type` (existing) | unchanged |
| Provider | `provider` (existing) | unchanged |
| Payer | `payload.data.first_name` + `payload.data.last_name` (Givebutter) OR `payload.data.from` (Resend) | falls back to `—` when the shape is unknown |
| Email | `payload.data.email` (GB) / `payload.data.to[0]` (Resend) | truncate mid-string at 28 chars |
| Amount | `payload.data.amount` (GB only) | formatted as `$1,143.00`; blank for non-financial events |
| Status | existing badge | colored by `processing_status` |
| When | `created_at` | relative time (e.g. "23h ago") |
| Error | `error_message` | one-line, truncated to 60 chars, tooltip on hover for full text |
| Actions | existing retry + new Match button | Match button only visible when `processing_status = "failed"` |

A small helper `webhookPayloadSummary(payload, provider)` extracts the four payer fields. Handles both Givebutter and Resend shapes; unknown provider returns null fields.

## Candidate ranking

`src/lib/queries/webhook-match.ts`:

```ts
export interface WebhookCandidate {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  status: string;
  signals: {
    name: "exact" | "partial" | "none";
    phone: "exact" | "none";
  };
  score: number; // sum of signal weights, for ordering only
}

export async function rankCandidatesForWebhook(
  supabase: Client,
  payload: { firstName: string | null; lastName: string | null; phone: string | null },
  limit = 5,
): Promise<WebhookCandidate[]>
```

Scoring table:

| Signal | Match | Weight |
|---|---|---|
| Name | first AND last case-insensitive exact | +10 |
| Name | last name only OR first name only | +3 |
| Phone | last 10 digits exact | +5 |

Query strategy: fetch any profile where `(first_name ILIKE $first AND last_name ILIKE $last) OR last_10_digits(phone) = $payerPhone10`. Rank in memory by score, take the top `limit`. Tie-break: prefer `status = 'active'`, then by `created_at DESC`.

Phone normalization:

```ts
function lastTen(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : null;
}
```

Empty result: the modal shows "No candidates found" plus a free-text email override field. The admin types the correct email; the server verifies it resolves to an existing profile and then patches + replays.

## Server action: `matchFailedWebhook`

`src/app/(portal)/admin/webhooks/actions.ts`:

```ts
export async function matchFailedWebhook(
  webhookId: string,
  selection:
    | { kind: "candidate"; profileId: string }
    | { kind: "email"; email: string },
): Promise<Result<void>>
```

Flow:

1. `requireAuth()` + `requireProfileRole(ADMIN_LEVEL_ROLES)`.
2. Fetch webhook by id; reject with `ConflictError` if `processing_status != 'failed'`.
3. Resolve target email:
   - `kind = "candidate"` → look up profile by id, take `profile.email`. `NotFoundError` if absent.
   - `kind = "email"` → trim + lowercase; verify a profile exists with that email. `NotFoundError` if absent (no orphan emails).
4. Verify the resolved profile has `status = 'active'`; reject with `ValidationError` otherwise (admin must reactivate first; out of scope for v1).
5. `UPDATE webhook_logs SET payload = jsonb_set(payload, '{data,email}', to_jsonb(<email>)), processing_status = 'pending', error_message = NULL, processed_at = NULL WHERE id = $1`.
6. Call existing `replayWebhookEntry(admin, webhookId)` so the processor runs immediately instead of waiting on cron.
7. Insert a `webhook_match_audit` row: `(webhook_id, matched_by_user_id, matched_to_profile_id, original_email, new_email, created_at)`. New table; minimal columns; audit-only.
8. `invalidate.adminWebhooks()` so the table refreshes.

All wrapped in `withErrorHandling`. Throws `NotFoundError`, `ValidationError`, `ConflictError` per project convention.

Audit table justification: this is the only admin mutation that can credit a payment to a different user, so a paper trail matters. Tiny migration — one table, indexed on `webhook_id` and `matched_by_user_id`.

## Modal UI

`src/app/(portal)/admin/webhooks/MatchCandidatesModal.tsx`:

```
┌─ Match webhook to profile ─────────────────────────────────────┐
│                                                                │
│ Payload                                                        │
│   Name:    Theo Sadowski                                      │
│   Email:   payer.jsmith@example.com                                    │
│   Phone:   +1 818 555 0147                                     │
│   Amount:  $200.00                                             │
│   Event:   transaction.succeeded · givebutter                  │
│   Error:   Profile not found for payer: payer.jsmith@example.com       │
│                                                                │
│ Candidates (3 found)                                           │
│ ┌────────────────────────────────────────────────────────────┐ │
│ │ ● Theo Sadowski                                           │ │
│ │   theo.sadowski@example.com  ·  +1 310 555 0182             │ │
│ │   [✓ name]  [~ phone partial]   → view profile             │ │
│ ├────────────────────────────────────────────────────────────┤ │
│ │ ○ Theo Lehrer                                             │ │
│ │   blehrer@example.com  ·  no phone                         │ │
│ │   [~ first name only]            → view profile            │ │
│ └────────────────────────────────────────────────────────────┘ │
│                                                                │
│ Or enter email directly:  [_______________________]            │
│                                                                │
│             [ Cancel ]              [ Match & Replay ]         │
└────────────────────────────────────────────────────────────────┘
```

- Radio selects one candidate OR the free-text email row (mutually exclusive).
- "Match & Replay" disabled until something is selected.
- On submit: client calls `matchFailedWebhook` through the component-action prop, shows an inline error if the `Result` rejects, closes + toast on success.
- Component-action pattern: `actions={{ matchFailedWebhook, rankCandidates }}` passed in from the server component.

## Migration

`supabase/migrations/00XXX_webhook_match_audit.sql`:

```sql
CREATE TABLE public.webhook_match_audit (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_id      UUID NOT NULL REFERENCES public.webhook_logs(id) ON DELETE CASCADE,
  matched_by_user_id UUID NOT NULL REFERENCES public.profiles(id),
  matched_to_profile_id UUID NOT NULL REFERENCES public.profiles(id),
  original_email  TEXT,
  new_email       TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_webhook_match_audit_webhook_id ON public.webhook_match_audit (webhook_id);
CREATE INDEX idx_webhook_match_audit_matched_by ON public.webhook_match_audit (matched_by_user_id);

ALTER TABLE public.webhook_match_audit ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read webhook match audit"
  ON public.webhook_match_audit FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid()
        AND role IN ('admin', 'super_admin')
    )
  );

-- writes go through the service client only; no INSERT policy needed
```

## Tests

- `webhook-match.test.ts` (new) — ranking helper: exact name, last-only, first-only, phone-only, multi-signal, tie-break by `active`, empty payload.
- `actions.test.ts` (extend existing) — `matchFailedWebhook`: happy path, non-failed status rejected, unknown profile id rejected, unknown free-text email rejected, audit row written, replay invoked.
- `MatchCandidatesModal.test.tsx` (new) — renders payload summary, lists candidates with badges, disables submit until selection, free-text email branch toggles the radio off, calls the action with the right selection shape.
- `WebhookLogsTable.test.tsx` (extend existing) — new columns render for both Givebutter and Resend payload shapes; Match button only on failed rows; payer/email columns fall back to `—` for unknown payload shapes.

## Out of scope

- Auto-link on confidence threshold.
- Pushing the corrected email back to Givebutter via API.
- Storing durable `profile_email_aliases` for future webhooks with the same wrong email.
- Address-based ranking (zipcode, city).
- Mass-match across many failed rows at once.
- Provider shapes beyond Givebutter (`transaction.succeeded`) and Resend (`email.*`).
- Reactivating an inactive profile from inside the modal.
