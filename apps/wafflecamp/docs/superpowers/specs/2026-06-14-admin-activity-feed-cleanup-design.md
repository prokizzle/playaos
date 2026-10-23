# Admin Dashboard Activity Feed Cleanup

**Date:** 2026-06-14
**Status:** Approved, ready for implementation plan
**Owner:** Nick Prokesch

## Problem

The Activity card on the admin dashboard renders raw audit-log values that read poorly:

- Status transitions show `"<applicant>: draft → pending"`, `"<applicant>: pending → invite_sent"`, `"<applicant>: interviewed → approved"` — the enum names leak into the UI.
- Every decision (approve / waitlist / reject) generates two audit rows — one from the `application_status_change_trigger` and one from the explicit server action — so the feed double-displays the same event.
- "Started an application" is not surfaced at all: `saveDraft` upserts the row but no audit row is written on first insert.
- Some explicit-action labels (e.g. `interviewer_assigned`) omit useful context — the interviewer's name.

## Goals

1. Replace raw status-transition strings with humanized event labels.
2. Eliminate the double-row duplication for decisions.
3. Surface "Started an application" events on the feed (including backfilled history).
4. Show the interviewer's name on `interviewer_assigned` / `interviewer_changed` rows.
5. On the admin applications page (both the grouped table view and the kanban view), rename the `pending` group label from "Pending Review" to "Application Submitted", and add an "Application Started" group/column for `draft` applications.

Out of scope is listed at the bottom.

## Architecture

```
applications INSERT  ──►  application_create_trigger (new)
                         insert audit row {action: "application_started",
                                           details: {year}}

applications UPDATE  ──►  application_status_change_trigger (existing)
                         insert audit row {action: "status_changed",
                                           details: {old_status, new_status}}

server actions       ──►  explicit audit rows
                         ("approved", "interview_invite_sent", ...) — unchanged
                                       │
                                       ▼
                       fetchAdminActivityFeed (admin-dashboard-feed.ts)
                       1. SELECT audit rows for year, ORDER BY created_at DESC.
                          Over-fetch (limit * 3) to absorb suppressed rows.
                       2. Drop status_changed rows whose new_status is in the
                          suppressed set (rows that always have an explicit
                          partner row).
                       3. Batch-fetch actor names (existing).
                       4. Batch-fetch interviewer names for rows whose
                          details.interviewer_id is set (new).
                       5. Map each row through formatActivitySummary →
                          {summary, detail}.
                       6. Slice to `limit`.
                                       │
                                       ▼
                       AdminActivityFeed component (unchanged)
                          summary = main line, detail = subtitle.
```

**Suppressed `new_status` set:**

```
{invite_sent, interview_scheduled, interviewed, approved, waitlisted, rejected}
```

Every status in that set has a matching explicit row already; suppressing avoids the duplicate. `pending` is NOT suppressed — it's the submit event and has no explicit partner. Any unexpected `new_status` (a future state added without an explicit-action partner) still surfaces via the old raw-arrow format, which is the safety valve.

## Migration

New trigger plus an idempotent backfill so historic drafts also appear in the activity feed at their original `created_at` timestamps.

```sql
-- supabase/migrations/00XXX_audit_log_application_started.sql

CREATE OR REPLACE FUNCTION log_application_started()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO application_audit_logs (
    application_id,
    actor_user_id,
    action,
    details
  ) VALUES (
    NEW.id,
    NEW.user_id,
    'application_started',
    jsonb_build_object('year', NEW.year)
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER application_create_trigger
  AFTER INSERT ON applications
  FOR EACH ROW
  EXECUTE FUNCTION log_application_started();

-- Backfill: synthesize application_started rows for every existing application,
-- preserving original chronology by stamping created_at from applications.created_at.
-- Idempotent: NOT EXISTS guard prevents duplicate rows on re-run.
INSERT INTO application_audit_logs (
  application_id,
  actor_user_id,
  action,
  details,
  created_at
)
SELECT
  a.id,
  a.user_id,
  'application_started',
  jsonb_build_object('year', a.year, 'backfilled', true),
  a.created_at
FROM applications a
WHERE NOT EXISTS (
  SELECT 1
  FROM application_audit_logs aal
  WHERE aal.application_id = a.id
    AND aal.action = 'application_started'
);
```

Notes:

- `created_at = a.created_at` threads historic drafts into the activity feed at the moment they were originally created, not at migration time.
- `details.backfilled = true` distinguishes synthesized rows from live ones (useful for future audit + debugging).
- `actor_user_id = NEW.user_id` because the applicant owns draft creation — no admin is acting.

## Copy mapping

Format: summary on top line, applicant name in subtitle. Optional actor appended `· <actor>` only when actor differs from applicant.

| Audit action | Condition | Summary | Subtitle |
|---|---|---|---|
| `application_started` | — | Started an application | `<applicantName>` |
| `status_changed` | `new_status=pending` | Application submitted | `<applicantName>` |
| `interview_invite_sent` | — | Awaiting interview scheduling | `<applicantName>` |
| `interview_scheduled` | — | Interview scheduled | `<applicantName> · <actor>` |
| `interview_completed` | — | Interview completed | `<applicantName> · <actor>` |
| `interviewer_assigned` | interviewer name resolved | Interviewer assigned: `<interviewerName>` | `<applicantName> · <actor>` |
| `interviewer_assigned` | name unresolvable | Interviewer assigned | `<applicantName> · <actor>` |
| `interviewer_changed` | interviewer name resolved | Interviewer changed to `<interviewerName>` | `<applicantName> · <actor>` |
| `interviewer_changed` | name unresolvable | Interviewer changed | `<applicantName> · <actor>` |
| `interviewer_unassigned` | — | Interviewer removed | `<applicantName> · <actor>` |
| `approved` | — | Approved | `<applicantName> · <actor>` |
| `waitlisted` | — | Waitlisted | `<applicantName>` (+ ` · <reason>` if present) |
| `rejected` | — | Not admitted | `<applicantName> · <actor>` |
| `note_added` | — | Note added | `<applicantName> · <actor>` |
| `message_sent` | — | Outbound message | `<applicantName> · <actor>` |
| `message_received` | — | Inbound message | `<applicantName>` |
| `red_flag_added` | — | Flag raised | `<applicantName> · <actor>` |
| `status_changed` | `new_status` ∈ suppressed set | (hidden by `shouldKeepRow`) | — |
| `status_changed` | unexpected `new_status` | `<applicantName>: <old> → <new>` (fallback) | `<actor>` if present |
| Unknown action | — | `<applicantName> — <action>` (fallback) | `<actor>` if present |

Subtitle separator is `·` (matches existing celebrations + activity styling).

Applicant-initiated events (`application_started`, `status_changed → pending`, `message_received`) suppress the `· <actor>` tail because actor and applicant are the same person.

## Code changes

### `src/lib/queries/admin-dashboard-feed.ts`

1. Add suppression set + filter:

   ```ts
   const SUPPRESSED_NEW_STATUSES = new Set([
     "invite_sent",
     "interview_scheduled",
     "interviewed",
     "approved",
     "waitlisted",
     "rejected",
   ]);

   function shouldKeepRow(row: AuditRow): boolean {
     if (row.action !== "status_changed") return true;
     const newStatus = String((row.details as Record<string, unknown>)?.new_status ?? "");
     return !SUPPRESSED_NEW_STATUSES.has(newStatus);
   }
   ```

2. Over-fetch with `.limit(limit * 3)` (capped at e.g. `60`), filter via `shouldKeepRow`, then `.slice(0, limit)`.

3. Collect `interviewer_id`s from rows where `action ∈ {interviewer_assigned, interviewer_changed}`. Batch-resolve to names:

   ```ts
   const { data: rowsFromInterviewers } = await supabase
     .from("interviewers")
     .select("id, user_id")
     .in("id", interviewerIds);

   const interviewerProfileIds = (rowsFromInterviewers ?? [])
     .map((r) => r.user_id)
     .filter((id): id is string => Boolean(id));

   const { data: interviewerProfiles } = await supabase
     .from("profiles")
     .select("id, name")
     .in("id", interviewerProfileIds);

   const interviewerNameMap = new Map<string, string>();
   for (const r of rowsFromInterviewers ?? []) {
     const profile = interviewerProfiles?.find((p) => p.id === r.user_id);
     if (profile?.name) interviewerNameMap.set(r.id, profile.name);
   }
   ```

4. Extend `formatActivitySummary` signature:

   ```ts
   export function formatActivitySummary(
     action: string,
     details: Json,
     applicantName: string,
     actorName: string | null,
     interviewerName: string | null,
   ): { summary: string; detail?: string }
   ```

   Subtitle helper:

   ```ts
   function subtitle(applicantName: string, actorName: string | null, isApplicantAction: boolean): string {
     if (!actorName || isApplicantAction) return applicantName;
     return `${applicantName} · ${actorName}`;
   }
   ```

   `isApplicantAction = true` for `application_started`, `status_changed→pending`, `message_received`.

### Other files

- `AdminActivityFeed` component: unchanged.
- Server actions: unchanged. `details.interviewer_id` is already carried by `assignInterviewer`.

## Applications page labels

The admin applications page renders two views (grouped table and kanban) driven by separate config objects. Both get updated so labels stay consistent.

### `src/app/(portal)/admin/applications/page.tsx`

```diff
 const STATUS_CONFIG = [
+  { value: "draft", label: "Application Started", color: "neutral" },
-  { value: "pending", label: "Pending Review", color: "warning" },
+  { value: "pending", label: "Application Submitted", color: "warning" },
   { value: "invite_sent", label: "Interview Invite Sent", color: "info" },
   { value: "interview_scheduled", label: "Interview Scheduled", color: "primary" },
   { value: "approved", label: "Approved", color: "success" },
   { value: "waitlisted", label: "Waitlisted", color: "neutral" },
   { value: "rejected", label: "Rejected", color: "error" },
 ] as const;
```

`getApplications({status: "all"})` already returns draft rows (it does not filter by status when "all"), so no query change is needed — drafts will flow into the new `draft` group automatically. Section header anchor (`id={group.value}`) stays as `#draft` / `#pending` — only the display label changes.

### `src/app/(portal)/admin/applications/application-kanban.tsx`

```diff
 const statusConfig: Record<string, { label: string; color: string; bgColor: string }> = {
+  draft: { label: "Application Started", color: "text-slate-700", bgColor: "bg-slate-50" },
-  pending: { label: "Pending Review", color: "text-yellow-700", bgColor: "bg-yellow-50" },
+  pending: { label: "Application Submitted", color: "text-yellow-700", bgColor: "bg-yellow-50" },
   invite_sent: { label: "Invite Sent", color: "text-blue-700", bgColor: "bg-blue-50" },
   interview_scheduled: { label: "Scheduled", color: "text-purple-700", bgColor: "bg-purple-50" },
   interviewed: { label: "Interviewed", color: "text-indigo-700", bgColor: "bg-indigo-50" },
   approved: { label: "Approved", color: "text-green-700", bgColor: "bg-green-50" },
   waitlisted: { label: "Waitlisted", color: "text-orange-700", bgColor: "bg-orange-50" },
   rejected: { label: "Rejected", color: "text-red-700", bgColor: "bg-red-50" },
 };

-const kanbanStatuses = ["pending", "invite_sent", "interview_scheduled", "interviewed"];
+const kanbanStatuses = ["draft", "pending", "invite_sent", "interview_scheduled", "interviewed"];
```

The quick-action "Invite" button stays gated to `status === "pending"`. Draft cards do not show it — drafts haven't submitted yet, so an interview invite would be premature.

The draft card is otherwise identical to the others (name, email, age, quick view link). No new card props or data fields required.

## Tests

Extend `src/lib/queries/admin-dashboard-feed.test.ts`:

- `application_started` → summary "Started an application", subtitle = applicant name only.
- `status_changed` with `new_status=pending` → summary "Application submitted", actor suppressed.
- `status_changed` with `new_status=approved` → row filtered out by `shouldKeepRow`.
- Mixed run: a `status_changed→pending` alongside a `status_changed→approved` for the same applicant → only the submit row survives, and the explicit `approved` row also surfaces with summary "Approved".
- `interview_invite_sent` → summary "Awaiting interview scheduling".
- `interviewer_assigned` with resolved interviewer name → summary "Interviewer assigned: Alice".
- `interviewer_assigned` with unresolvable `interviewer_id` → summary "Interviewer assigned" (no name).
- `waitlisted` with `details.reason` → subtitle includes reason.
- One assertion per status in `SUPPRESSED_NEW_STATUSES`.
- Unknown action falls back to current behavior.

Applications-page tests:

- `application-table.test.tsx` (or equivalent) — assert the rendered group headings include "Application Started" and "Application Submitted", and that a draft application lands in the new group.
- Kanban snapshot / render test — assert "Application Started" appears as the leftmost column, "Application Submitted" as the second column, and that a draft application card appears in the first column with no Invite button.

Migration tests (whichever harness is convenient; manual smoke acceptable if no harness):

- Insert into `applications`; assert a row in `application_audit_logs` with `action='application_started'` and `actor_user_id = NEW.user_id`.
- Truncate audit log, run the backfill `INSERT … SELECT`; assert one synthesized row per existing application with `created_at` matching the source `applications.created_at` and `details.backfilled = true`.
- Run backfill twice; assert idempotency (no duplicate rows).

## Out of scope

- Per-application activity feed at `src/app/(portal)/admin/applications/[id]/activity-feed.tsx` — different consumer, different render rules.
- Waitlist reason rich rendering beyond `· <reason>` text concat.
- Translating actor names to admin role badges.
- Realtime push of new activity rows to the dashboard.
- Wording changes for `note_added` / `message_sent` / `message_received` / `red_flag_added` rows.
