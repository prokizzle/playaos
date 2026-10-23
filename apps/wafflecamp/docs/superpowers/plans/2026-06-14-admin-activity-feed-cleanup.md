# Admin Activity Feed Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace raw status-transition strings on the admin dashboard activity feed with humanized labels, eliminate the duplicate audit-row rendering for decisions, surface a new `application_started` event (backfilled for history), show interviewer names on `interviewer_assigned`/`changed` rows, and on the admin applications page rename "Pending Review" to "Application Submitted" and add an "Application Started" group/column for drafts.

**Architecture:** A new Postgres `AFTER INSERT` trigger on `applications` writes `application_started` audit rows; a backfill `INSERT … SELECT` synthesizes the same rows for every pre-existing application, stamped with the original `created_at`. The TypeScript feed builder (`fetchAdminActivityFeed`) over-fetches audit rows, drops `status_changed` rows whose `new_status` has an explicit partner row, batch-resolves actor + interviewer names, and runs each row through a rewritten `formatActivitySummary`. The admin applications page and kanban each gain a `draft` column labelled "Application Started" and rename the existing `pending` column to "Application Submitted".

**Tech Stack:** Postgres trigger + plpgsql, Supabase JS client, TypeScript, Vitest, React Server Components.

**Spec:** `docs/superpowers/specs/2026-06-14-admin-activity-feed-cleanup-design.md`

---

## File Map

**Create:**
- `supabase/migrations/00288_audit_log_application_started.sql` — INSERT trigger + idempotent backfill.

**Modify:**
- `src/lib/queries/admin-dashboard-feed.ts` — extend formatter signature, add suppression set + helper, batch-resolve interviewer names, over-fetch and filter.
- `src/lib/queries/admin-dashboard-feed.test.ts` — new cases for every formatter branch + suppression.
- `src/app/(portal)/admin/applications/page.tsx` — `STATUS_CONFIG` rename + new `draft` entry.
- `src/app/(portal)/admin/applications/application-kanban.tsx` — `statusConfig` rename + new `draft` entry + prepend to `kanbanStatuses`.
- `src/app/(portal)/admin/applications/application-table.test.tsx` — assert new group labels render.
- `src/types/database.ts` and `src/types/database.types.ts` — regen via `pnpm db:types` after the migration.

**Reference (no change):**
- `src/components/dashboard/admin-activity-feed.tsx` — already renders `summary` + `detail`; unchanged.
- `src/app/(public)/apply/actions.ts:saveDraft` — upsert path is the live insert source the trigger fires on.
- `src/app/(portal)/admin/applications/actions.ts:assignInterviewer` — `details.interviewer_id` shape consumed by the feed builder.

---

## Task 1: Migration — Trigger + Backfill

**Files:**
- Create: `supabase/migrations/00288_audit_log_application_started.sql`
- Modify (auto-regen): `src/types/database.ts`, `src/types/database.types.ts`

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/00288_audit_log_application_started.sql`:

```sql
-- Auto-log "application started" on every applications INSERT.
-- Mirrors the existing application_status_change_trigger (which fires on UPDATE only).
-- Adds a synthetic application_started row to application_audit_logs whenever a new
-- application row appears (draft, admin-created, or any future code path).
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
-- stamping created_at from applications.created_at so the activity feed threads
-- historic drafts at their original moment. Idempotent via NOT EXISTS.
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

- [ ] **Step 2: Apply migration locally**

```bash
supabase db push --local
```

Expected: migration applied successfully; no errors.

- [ ] **Step 3: Smoke-test trigger fires on INSERT**

```bash
psql "$(supabase status --output env | grep DB_URL | cut -d= -f2 | tr -d '"')" -c "
  WITH new_app AS (
    INSERT INTO applications (user_id, year, status)
    VALUES ((SELECT id FROM profiles LIMIT 1), 2099, 'draft')
    RETURNING id
  )
  SELECT action, details FROM application_audit_logs
  WHERE application_id = (SELECT id FROM new_app)
    AND action = 'application_started';
"
```

Expected: one row returned with `action=application_started` and `details` containing `{\"year\": 2099}`.

Cleanup: `DELETE FROM applications WHERE year = 2099;`

- [ ] **Step 4: Verify backfill is idempotent**

```bash
psql "$(supabase status --output env | grep DB_URL | cut -d= -f2 | tr -d '"')" -c "
  SELECT COUNT(*) AS started_rows
  FROM application_audit_logs
  WHERE action = 'application_started';
"
```

Record the count. Re-run the same migration body (just the backfill INSERT) by hand:

```bash
psql "$(supabase status --output env | grep DB_URL | cut -d= -f2 | tr -d '"')" -f supabase/migrations/00288_audit_log_application_started.sql 2>&1 | tail -5
```

Run the count query again. Expected: same number — no duplicates.

(Migration re-application errors on the `CREATE TRIGGER` step are expected; the goal is to confirm the INSERT itself adds zero new rows.)

- [ ] **Step 5: Regenerate types**

```bash
pnpm db:types
```

Expected: `src/types/database.ts` and `src/types/database.types.ts` updated. The `application_audit_logs` row type does not change (the `action` column is a free-form string), but rerun for hygiene.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/00288_audit_log_application_started.sql src/types/database.ts src/types/database.types.ts
git commit -m "feat(db): log application_started audit rows on insert + backfill history"
```

---

## Task 2: Feed Builder — Suppression Set and `shouldKeepRow`

**Files:**
- Modify: `src/lib/queries/admin-dashboard-feed.ts`
- Test: `src/lib/queries/admin-dashboard-feed.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `src/lib/queries/admin-dashboard-feed.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { shouldKeepActivityRow } from "./admin-dashboard-feed";

describe("shouldKeepActivityRow", () => {
  it("keeps non-status_changed rows", () => {
    expect(shouldKeepActivityRow({ action: "approved", details: {} })).toBe(true);
    expect(shouldKeepActivityRow({ action: "application_started", details: {} })).toBe(true);
  });

  it("keeps status_changed rows whose new_status is pending", () => {
    expect(shouldKeepActivityRow({ action: "status_changed", details: { new_status: "pending" } })).toBe(true);
  });

  it("drops status_changed rows whose new_status has an explicit partner row", () => {
    for (const newStatus of [
      "invite_sent",
      "interview_scheduled",
      "interviewed",
      "approved",
      "waitlisted",
      "rejected",
    ]) {
      expect(
        shouldKeepActivityRow({ action: "status_changed", details: { new_status: newStatus } }),
      ).toBe(false);
    }
  });

  it("keeps status_changed rows with unexpected new_status (safety valve)", () => {
    expect(
      shouldKeepActivityRow({ action: "status_changed", details: { new_status: "totally_new_state" } }),
    ).toBe(true);
  });

  it("keeps status_changed rows with malformed details", () => {
    expect(shouldKeepActivityRow({ action: "status_changed", details: null })).toBe(true);
    expect(shouldKeepActivityRow({ action: "status_changed", details: "not an object" })).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/lib/queries/admin-dashboard-feed.test.ts
```

Expected: `shouldKeepActivityRow is not a function` (or `is not exported`).

- [ ] **Step 3: Implement `shouldKeepActivityRow`**

In `src/lib/queries/admin-dashboard-feed.ts`, add near the top of the file (above `formatActivitySummary`):

```ts
/**
 * `status_changed` rows whose `new_status` is in this set always have an explicit
 * partner audit row written by the server action (e.g. `approved`, `waitlisted`,
 * `interview_invite_sent`). We hide the trigger-generated row to avoid duplicates.
 *
 * `pending` is NOT suppressed — applicant submission has no explicit partner, so
 * the `status_changed` row is the only source of "Application submitted".
 *
 * Anything not in the set still surfaces (safety valve for future statuses).
 */
const SUPPRESSED_NEW_STATUSES = new Set([
  "invite_sent",
  "interview_scheduled",
  "interviewed",
  "approved",
  "waitlisted",
  "rejected",
]);

export function shouldKeepActivityRow(row: { action: string; details: Json }): boolean {
  if (row.action !== "status_changed") {
    return true;
  }
  const details =
    row.details && typeof row.details === "object" && !Array.isArray(row.details)
      ? (row.details as Record<string, unknown>)
      : {};
  const newStatus = details.new_status != null ? String(details.new_status) : "";
  return !SUPPRESSED_NEW_STATUSES.has(newStatus);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run:

```bash
pnpm test -- src/lib/queries/admin-dashboard-feed.test.ts
```

Expected: all `shouldKeepActivityRow` tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/queries/admin-dashboard-feed.ts src/lib/queries/admin-dashboard-feed.test.ts
git commit -m "feat(activity-feed): suppress redundant status_changed rows"
```

---

## Task 3: Formatter — Subtitle Helper

**Files:**
- Modify: `src/lib/queries/admin-dashboard-feed.ts`
- Test: `src/lib/queries/admin-dashboard-feed.test.ts`

- [ ] **Step 1: Write the failing test**

Append:

```ts
import { buildActivitySubtitle } from "./admin-dashboard-feed";

describe("buildActivitySubtitle", () => {
  it("returns applicant name alone when actor is null", () => {
    expect(buildActivitySubtitle("Alice", null, false)).toBe("Alice");
  });

  it("returns applicant name alone for applicant-initiated actions even when actor exists", () => {
    expect(buildActivitySubtitle("Alice", "Alice", true)).toBe("Alice");
  });

  it("appends actor with bullet separator when actor differs and action is admin-initiated", () => {
    expect(buildActivitySubtitle("Alice", "Bob", false)).toBe("Alice · Bob");
  });
});
```

- [ ] **Step 2: Run test, see failure**

```bash
pnpm test -- src/lib/queries/admin-dashboard-feed.test.ts
```

Expected: `buildActivitySubtitle is not a function`.

- [ ] **Step 3: Implement the helper**

In `src/lib/queries/admin-dashboard-feed.ts`, add (above `formatActivitySummary`):

```ts
export function buildActivitySubtitle(
  applicantName: string,
  actorName: string | null,
  isApplicantAction: boolean,
): string {
  if (!actorName || isApplicantAction) {
    return applicantName;
  }
  return `${applicantName} · ${actorName}`;
}
```

- [ ] **Step 4: Run test, see pass**

```bash
pnpm test -- src/lib/queries/admin-dashboard-feed.test.ts
```

Expected: subtitle tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/queries/admin-dashboard-feed.ts src/lib/queries/admin-dashboard-feed.test.ts
git commit -m "feat(activity-feed): add subtitle helper with applicant-action suppression"
```

---

## Task 4: Formatter — Rewrite `formatActivitySummary`

**Files:**
- Modify: `src/lib/queries/admin-dashboard-feed.ts`
- Test: `src/lib/queries/admin-dashboard-feed.test.ts`

- [ ] **Step 1: Write the failing tests (all formatter branches)**

Append:

```ts
import { formatActivitySummary } from "./admin-dashboard-feed";

describe("formatActivitySummary (rewritten)", () => {
  it("formats application_started", () => {
    const result = formatActivitySummary("application_started", {}, "Alice", "Alice", null);
    expect(result).toEqual({ summary: "Started an application", detail: "Alice" });
  });

  it("formats status_changed → pending as Application submitted", () => {
    const result = formatActivitySummary(
      "status_changed",
      { old_status: "draft", new_status: "pending" },
      "Alice",
      "Alice",
      null,
    );
    expect(result).toEqual({ summary: "Application submitted", detail: "Alice" });
  });

  it("formats interview_invite_sent", () => {
    const result = formatActivitySummary("interview_invite_sent", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Awaiting interview scheduling", detail: "Alice" });
  });

  it("formats interview_scheduled with admin actor", () => {
    const result = formatActivitySummary("interview_scheduled", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Interview scheduled", detail: "Alice · Bob" });
  });

  it("formats interview_completed", () => {
    const result = formatActivitySummary("interview_completed", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Interview completed", detail: "Alice · Bob" });
  });

  it("formats interviewer_assigned with resolved name", () => {
    const result = formatActivitySummary("interviewer_assigned", {}, "Alice", "Bob", "Cara");
    expect(result).toEqual({ summary: "Interviewer assigned: Cara", detail: "Alice · Bob" });
  });

  it("formats interviewer_assigned without resolved name", () => {
    const result = formatActivitySummary("interviewer_assigned", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Interviewer assigned", detail: "Alice · Bob" });
  });

  it("formats interviewer_changed with resolved name", () => {
    const result = formatActivitySummary("interviewer_changed", {}, "Alice", "Bob", "Cara");
    expect(result).toEqual({ summary: "Interviewer changed to Cara", detail: "Alice · Bob" });
  });

  it("formats interviewer_unassigned", () => {
    const result = formatActivitySummary("interviewer_unassigned", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Interviewer removed", detail: "Alice · Bob" });
  });

  it("formats approved", () => {
    const result = formatActivitySummary("approved", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Approved", detail: "Alice · Bob" });
  });

  it("formats waitlisted without reason", () => {
    const result = formatActivitySummary("waitlisted", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Waitlisted", detail: "Alice" });
  });

  it("formats waitlisted with reason in details", () => {
    const result = formatActivitySummary("waitlisted", { reason: "capacity" }, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Waitlisted", detail: "Alice · capacity" });
  });

  it("formats rejected", () => {
    const result = formatActivitySummary("rejected", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Not admitted", detail: "Alice · Bob" });
  });

  it("formats note_added", () => {
    const result = formatActivitySummary("note_added", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Note added", detail: "Alice · Bob" });
  });

  it("formats message_sent", () => {
    const result = formatActivitySummary("message_sent", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Outbound message", detail: "Alice · Bob" });
  });

  it("formats message_received (applicant-initiated)", () => {
    const result = formatActivitySummary("message_received", {}, "Alice", "Alice", null);
    expect(result).toEqual({ summary: "Inbound message", detail: "Alice" });
  });

  it("formats red_flag_added", () => {
    const result = formatActivitySummary("red_flag_added", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Flag raised", detail: "Alice · Bob" });
  });

  it("falls back for unexpected status_changed transitions", () => {
    const result = formatActivitySummary(
      "status_changed",
      { old_status: "interviewed", new_status: "totally_new" },
      "Alice",
      "Bob",
      null,
    );
    expect(result.summary).toBe("Alice: interviewed → totally_new");
    expect(result.detail).toBe("Bob");
  });

  it("falls back for unknown actions", () => {
    const result = formatActivitySummary("mystery_action", {}, "Alice", "Bob", null);
    expect(result.summary).toBe("Alice — mystery action");
    expect(result.detail).toBe("Bob");
  });
});
```

- [ ] **Step 2: Run tests to verify most fail**

```bash
pnpm test -- src/lib/queries/admin-dashboard-feed.test.ts
```

Expected: many failures — formatter cases don't match new strings, `interviewerName` arg ignored, etc.

- [ ] **Step 3: Rewrite `formatActivitySummary`**

In `src/lib/queries/admin-dashboard-feed.ts`, replace the existing `formatActivitySummary` function with:

```ts
/**
 * Maps an audit-log row to the human-readable {summary, detail} pair shown on
 * the admin dashboard activity feed. See
 * docs/superpowers/specs/2026-06-14-admin-activity-feed-cleanup-design.md.
 */
export function formatActivitySummary(
  action: string,
  details: Json,
  applicantName: string,
  actorName: string | null,
  interviewerName: string | null,
): { summary: string; detail?: string } {
  const d =
    details && typeof details === "object" && !Array.isArray(details) ? (details as Record<string, unknown>) : {};

  switch (action) {
    case "application_started":
      return {
        summary: "Started an application",
        detail: buildActivitySubtitle(applicantName, actorName, true),
      };

    case "status_changed": {
      const newStatus = d.new_status != null ? String(d.new_status) : "?";
      if (newStatus === "pending") {
        return {
          summary: "Application submitted",
          detail: buildActivitySubtitle(applicantName, actorName, true),
        };
      }
      // Fallback for unexpected transitions — keep the old raw-arrow format.
      const oldStatus = d.old_status != null ? String(d.old_status) : "?";
      return {
        summary: `${applicantName}: ${oldStatus} → ${newStatus}`,
        detail: actorName ?? undefined,
      };
    }

    case "interview_invite_sent":
      return {
        summary: "Awaiting interview scheduling",
        detail: buildActivitySubtitle(applicantName, actorName, true),
      };

    case "interview_scheduled":
      return { summary: "Interview scheduled", detail: buildActivitySubtitle(applicantName, actorName, false) };

    case "interview_completed":
      return { summary: "Interview completed", detail: buildActivitySubtitle(applicantName, actorName, false) };

    case "interviewer_assigned":
      return {
        summary: interviewerName ? `Interviewer assigned: ${interviewerName}` : "Interviewer assigned",
        detail: buildActivitySubtitle(applicantName, actorName, false),
      };

    case "interviewer_changed":
      return {
        summary: interviewerName ? `Interviewer changed to ${interviewerName}` : "Interviewer changed",
        detail: buildActivitySubtitle(applicantName, actorName, false),
      };

    case "interviewer_unassigned":
      return { summary: "Interviewer removed", detail: buildActivitySubtitle(applicantName, actorName, false) };

    case "approved":
      return { summary: "Approved", detail: buildActivitySubtitle(applicantName, actorName, false) };

    case "waitlisted": {
      const reason = typeof d.reason === "string" && d.reason ? d.reason : null;
      const base = applicantName;
      const detail = reason ? `${base} · ${reason}` : base;
      return { summary: "Waitlisted", detail };
    }

    case "rejected":
      return { summary: "Not admitted", detail: buildActivitySubtitle(applicantName, actorName, false) };

    case "note_added":
      return { summary: "Note added", detail: buildActivitySubtitle(applicantName, actorName, false) };

    case "message_sent":
      return { summary: "Outbound message", detail: buildActivitySubtitle(applicantName, actorName, false) };

    case "message_received":
      return {
        summary: "Inbound message",
        detail: buildActivitySubtitle(applicantName, actorName, true),
      };

    case "red_flag_added":
      return { summary: "Flag raised", detail: buildActivitySubtitle(applicantName, actorName, false) };

    default:
      return {
        summary: `${applicantName} — ${action.replace(/_/g, " ")}`,
        detail: actorName ?? undefined,
      };
  }
}
```

- [ ] **Step 4: Run tests to verify all pass**

```bash
pnpm test -- src/lib/queries/admin-dashboard-feed.test.ts
```

Expected: all `formatActivitySummary` tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/queries/admin-dashboard-feed.ts src/lib/queries/admin-dashboard-feed.test.ts
git commit -m "feat(activity-feed): humanize audit-row labels in formatter"
```

---

## Task 5: Feed Builder — Wire Suppression and Interviewer Lookup

**Files:**
- Modify: `src/lib/queries/admin-dashboard-feed.ts`
- Test: `src/lib/queries/admin-dashboard-feed.test.ts`

- [ ] **Step 1: Write the failing integration test**

Append a test that covers the end-to-end builder. Stub the supabase client:

```ts
import { fetchAdminActivityFeed } from "./admin-dashboard-feed";

type StubRow = { id: string; action: string; details: Record<string, unknown>; actor_user_id: string | null; created_at: string; application: { id: string; profile: { name: string | null } | null } };

function makeStubClient(rows: StubRow[]) {
  return {
    from(table: string) {
      if (table === "application_audit_logs") {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: () => Promise.resolve({ data: rows, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "profiles") {
        return {
          select: () => ({
            in: () => Promise.resolve({ data: [], error: null }),
          }),
        };
      }
      if (table === "interviewers") {
        return {
          select: () => ({
            in: () => Promise.resolve({ data: [], error: null }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  };
}

describe("fetchAdminActivityFeed (integration)", () => {
  it("drops suppressed status_changed rows and keeps the explicit partner", async () => {
    const rows: StubRow[] = [
      {
        id: "1",
        action: "status_changed",
        details: { old_status: "interviewed", new_status: "approved" },
        actor_user_id: null,
        created_at: "2026-06-14T12:00:00Z",
        application: { id: "app1", profile: { name: "Alice" } },
      },
      {
        id: "2",
        action: "approved",
        details: {},
        actor_user_id: null,
        created_at: "2026-06-14T12:00:01Z",
        application: { id: "app1", profile: { name: "Alice" } },
      },
      {
        id: "3",
        action: "status_changed",
        details: { old_status: "draft", new_status: "pending" },
        actor_user_id: null,
        created_at: "2026-06-14T11:00:00Z",
        application: { id: "app2", profile: { name: "Bob" } },
      },
    ];

    // biome-ignore lint/suspicious/noExplicitAny: stub client shape simpler than full type
    const result = await fetchAdminActivityFeed(makeStubClient(rows) as any, 2026);

    const summaries = result.map((r) => r.summary);
    expect(summaries).toContain("Approved");
    expect(summaries).toContain("Application submitted");
    expect(summaries).not.toContain("Alice: interviewed → approved");
  });
});
```

- [ ] **Step 2: Run test, see failure**

```bash
pnpm test -- src/lib/queries/admin-dashboard-feed.test.ts
```

Expected: suppression test fails because the current builder doesn't filter; "interviewed → approved" still appears.

- [ ] **Step 3: Rewrite `fetchAdminActivityFeed`**

In `src/lib/queries/admin-dashboard-feed.ts`, replace the body of `fetchAdminActivityFeed` with:

```ts
export async function fetchAdminActivityFeed(supabase: Client, year: number, limit = 15): Promise<AdminActivityItem[]> {
  // Over-fetch so we have headroom after suppression filtering.
  const fetchLimit = Math.min(limit * 3, 60);

  const { data: rows, error } = await supabase
    .from("application_audit_logs")
    .select(
      `
      id,
      action,
      actor_user_id,
      created_at,
      details,
      application:applications!inner(
        id,
        year,
        profile:profiles!applications_user_id_fkey(name)
      )
    `,
    )
    .eq("application.year", year)
    .order("created_at", { ascending: false })
    .limit(fetchLimit);

  if (error) {
    logError(error, { action: "fetchAdminActivityFeed", extra: { year } });
    return [];
  }
  if (!rows?.length) {
    return [];
  }

  const kept = rows
    .filter((row): row is typeof row & { created_at: string } => Boolean(row.created_at))
    .filter((row) => shouldKeepActivityRow({ action: row.action, details: row.details }))
    .slice(0, limit);

  // Batch-resolve actor names.
  const actorIds = [...new Set(kept.map((r) => r.actor_user_id).filter(Boolean))] as string[];
  const actorMap = new Map<string, string>();
  if (actorIds.length > 0) {
    const { data: actors, error: actorsError } = await supabase.from("profiles").select("id, name").in("id", actorIds);
    if (actorsError) {
      logError(actorsError, { action: "fetchAdminActivityFeed.actors", extra: { year } });
    }
    for (const a of actors ?? []) {
      if (a.id && a.name) {
        actorMap.set(a.id, a.name);
      }
    }
  }

  // Batch-resolve interviewer names for interviewer_assigned/changed rows.
  const interviewerIds: string[] = [];
  for (const row of kept) {
    if (row.action !== "interviewer_assigned" && row.action !== "interviewer_changed") {
      continue;
    }
    const d =
      row.details && typeof row.details === "object" && !Array.isArray(row.details)
        ? (row.details as Record<string, unknown>)
        : {};
    const id = typeof d.interviewer_id === "string" ? d.interviewer_id : null;
    if (id) {
      interviewerIds.push(id);
    }
  }
  const interviewerNameMap = new Map<string, string>();
  if (interviewerIds.length > 0) {
    const uniqueInterviewerIds = [...new Set(interviewerIds)];
    const { data: rowsFromInterviewers, error: interviewersError } = await supabase
      .from("interviewers")
      .select("id, user_id")
      .in("id", uniqueInterviewerIds);
    if (interviewersError) {
      logError(interviewersError, { action: "fetchAdminActivityFeed.interviewers", extra: { year } });
    }
    const interviewerProfileIds = (rowsFromInterviewers ?? [])
      .map((r) => r.user_id)
      .filter((id): id is string => Boolean(id));
    if (interviewerProfileIds.length > 0) {
      const { data: interviewerProfiles, error: interviewerProfilesError } = await supabase
        .from("profiles")
        .select("id, name")
        .in("id", interviewerProfileIds);
      if (interviewerProfilesError) {
        logError(interviewerProfilesError, {
          action: "fetchAdminActivityFeed.interviewerProfiles",
          extra: { year },
        });
      }
      for (const r of rowsFromInterviewers ?? []) {
        const profile = interviewerProfiles?.find((p) => p.id === r.user_id);
        if (profile?.name) {
          interviewerNameMap.set(r.id, profile.name);
        }
      }
    }
  }

  return kept.map((row) => {
    const app = row.application as {
      id: string;
      profile: { name: string | null } | null;
    };
    const applicantName = app.profile?.name?.trim() || "Applicant";
    const actorName = row.actor_user_id ? (actorMap.get(row.actor_user_id) ?? null) : null;
    const d =
      row.details && typeof row.details === "object" && !Array.isArray(row.details)
        ? (row.details as Record<string, unknown>)
        : {};
    const interviewerId = typeof d.interviewer_id === "string" ? d.interviewer_id : null;
    const interviewerName = interviewerId ? (interviewerNameMap.get(interviewerId) ?? null) : null;
    const { summary, detail } = formatActivitySummary(row.action, row.details, applicantName, actorName, interviewerName);
    return {
      id: row.id,
      createdAt: row.created_at,
      summary,
      detail,
      href: `/admin/applications/${app.id}`,
    };
  });
}
```

- [ ] **Step 4: Run all dashboard-feed tests**

```bash
pnpm test -- src/lib/queries/admin-dashboard-feed.test.ts
```

Expected: every test passes (existing tests + new ones).

- [ ] **Step 5: Run the full test suite (sanity check)**

```bash
pnpm test
```

Expected: full suite passes (6040+ tests).

- [ ] **Step 6: Lint + typecheck**

```bash
npx biome check src/lib/queries/admin-dashboard-feed.ts src/lib/queries/admin-dashboard-feed.test.ts
pnpm tsc --noEmit --pretty false
```

Expected: clean.

- [ ] **Step 7: Commit**

```bash
git add src/lib/queries/admin-dashboard-feed.ts src/lib/queries/admin-dashboard-feed.test.ts
git commit -m "feat(activity-feed): over-fetch + suppress duplicates and resolve interviewer names"
```

---

## Task 6: Applications Page — Rename Pending + Add Draft Group

**Files:**
- Create: `src/app/(portal)/admin/applications/page-config.ts`
- Create: `src/app/(portal)/admin/applications/page-config.test.ts`
- Modify: `src/app/(portal)/admin/applications/page.tsx`

- [ ] **Step 1: Write the failing test**

Create `src/app/(portal)/admin/applications/page-config.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { STATUS_CONFIG } from "./page-config";

describe("STATUS_CONFIG", () => {
  it("includes a draft group labelled 'Application Started' first", () => {
    expect(STATUS_CONFIG[0]).toEqual({ value: "draft", label: "Application Started", color: "neutral" });
  });

  it("renames the pending group to 'Application Submitted'", () => {
    const pending = STATUS_CONFIG.find((s) => s.value === "pending");
    expect(pending?.label).toBe("Application Submitted");
  });

  it("preserves the existing later groups", () => {
    const values = STATUS_CONFIG.map((s) => s.value);
    expect(values).toContain("invite_sent");
    expect(values).toContain("interview_scheduled");
    expect(values).toContain("approved");
    expect(values).toContain("waitlisted");
    expect(values).toContain("rejected");
  });
});
```

- [ ] **Step 2: Run test, see failure**

```bash
pnpm test -- src/app/\(portal\)/admin/applications
```

Expected: `STATUS_CONFIG` import fails (module `./page-config` not found).

- [ ] **Step 3: Extract `STATUS_CONFIG` to its own module**

Create `src/app/(portal)/admin/applications/page-config.ts`:

```ts
export const STATUS_CONFIG = [
  { value: "draft", label: "Application Started", color: "neutral" },
  { value: "pending", label: "Application Submitted", color: "warning" },
  { value: "invite_sent", label: "Interview Invite Sent", color: "info" },
  { value: "interview_scheduled", label: "Interview Scheduled", color: "primary" },
  { value: "approved", label: "Approved", color: "success" },
  { value: "waitlisted", label: "Waitlisted", color: "neutral" },
  { value: "rejected", label: "Rejected", color: "error" },
] as const;
```

- [ ] **Step 4: Update `page.tsx` to import from the new module**

In `src/app/(portal)/admin/applications/page.tsx`, replace the inline `STATUS_CONFIG` declaration (lines 21-28) with an import:

```ts
import { STATUS_CONFIG } from "./page-config";
```

Leave the rest of the file untouched.

- [ ] **Step 5: Run tests to verify they pass**

```bash
pnpm test -- src/app/\(portal\)/admin/applications
```

Expected: passes.

- [ ] **Step 6: Visual smoke**

```bash
pnpm dev
```

Open <http://localhost:3000/admin/applications>. Verify:
- First group reads "Application Started" with whatever drafts exist.
- Second group reads "Application Submitted".
- Existing groups (Interview Invite Sent, Interview Scheduled, Approved, Waitlisted, Rejected) are unchanged.

- [ ] **Step 7: Commit**

```bash
git add src/app/\(portal\)/admin/applications/page.tsx src/app/\(portal\)/admin/applications/page-config.ts src/app/\(portal\)/admin/applications/page-config.test.ts
git commit -m "feat(admin/applications): rename Pending Review to Application Submitted, add Application Started group"
```

---

## Task 7: Kanban — Rename Pending + Prepend Draft Column

**Files:**
- Modify: `src/app/(portal)/admin/applications/application-kanban.tsx`
- Test: create `src/app/(portal)/admin/applications/application-kanban.test.tsx` if not already present

- [ ] **Step 1: Check whether a kanban test already exists**

```bash
ls src/app/\(portal\)/admin/applications/application-kanban*.test.tsx 2>&1
```

If a test file exists, append; otherwise create.

- [ ] **Step 2: Write the failing test**

In `src/app/(portal)/admin/applications/application-kanban.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ApplicationKanban } from "./application-kanban";

const baseProfile = {
  id: "p1",
  name: "Alice Applicant",
  email: "alice@example.com",
};

describe("ApplicationKanban", () => {
  it("renders the Application Started column as the first column", () => {
    render(
      <ApplicationKanban
        applications={[
          {
            id: "a1",
            status: "draft",
            burning_man_before: null,
            assigned_interviewer_id: null,
            created_at: new Date().toISOString(),
            profile: baseProfile,
          },
        ]}
        actions={{ sendInterviewInvite: vi.fn() }}
      />,
    );
    const headings = screen.getAllByRole("heading", { level: 3 });
    expect(headings[0]).toHaveTextContent("Application Started");
    expect(screen.getByText("Alice Applicant")).toBeInTheDocument();
  });

  it("renames the pending column to Application Submitted", () => {
    render(
      <ApplicationKanban
        applications={[]}
        actions={{ sendInterviewInvite: vi.fn() }}
      />,
    );
    expect(screen.getByRole("heading", { level: 3, name: "Application Submitted" })).toBeInTheDocument();
  });

  it("does not show an Invite button on draft cards", () => {
    render(
      <ApplicationKanban
        applications={[
          {
            id: "a1",
            status: "draft",
            burning_man_before: null,
            assigned_interviewer_id: null,
            created_at: new Date().toISOString(),
            profile: baseProfile,
          },
        ]}
        actions={{ sendInterviewInvite: vi.fn() }}
      />,
    );
    expect(screen.queryByRole("button", { name: /invite/i })).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 3: Run test, see failure**

```bash
pnpm test -- src/app/\(portal\)/admin/applications/application-kanban.test.tsx
```

Expected: kanban renders "Pending Review" (not "Application Submitted") and has no "Application Started" column — tests fail.

- [ ] **Step 4: Update `application-kanban.tsx`**

Apply two edits to `src/app/(portal)/admin/applications/application-kanban.tsx`:

Replace the `statusConfig` declaration (lines 33-41) with:

```ts
const statusConfig: Record<string, { label: string; color: string; bgColor: string }> = {
  draft: { label: "Application Started", color: "text-slate-700", bgColor: "bg-slate-50" },
  pending: { label: "Application Submitted", color: "text-yellow-700", bgColor: "bg-yellow-50" },
  invite_sent: { label: "Invite Sent", color: "text-blue-700", bgColor: "bg-blue-50" },
  interview_scheduled: { label: "Scheduled", color: "text-purple-700", bgColor: "bg-purple-50" },
  interviewed: { label: "Interviewed", color: "text-indigo-700", bgColor: "bg-indigo-50" },
  approved: { label: "Approved", color: "text-green-700", bgColor: "bg-green-50" },
  waitlisted: { label: "Waitlisted", color: "text-orange-700", bgColor: "bg-orange-50" },
  rejected: { label: "Rejected", color: "text-red-700", bgColor: "bg-red-50" },
};
```

Replace the `kanbanStatuses` declaration (line 44) with:

```ts
const kanbanStatuses = ["draft", "pending", "invite_sent", "interview_scheduled", "interviewed"];
```

Leave the rest of the component untouched. The quick-action Invite button is already gated by `status === "pending"`, so draft cards will naturally render without it.

- [ ] **Step 5: Run tests to verify they pass**

```bash
pnpm test -- src/app/\(portal\)/admin/applications/application-kanban.test.tsx
```

Expected: all kanban tests pass.

- [ ] **Step 6: Visual smoke**

With `pnpm dev` running, open the kanban view via the view-toggle on `/admin/applications`. Confirm:
- "Application Started" appears as the leftmost column.
- "Application Submitted" appears as the second column.
- Draft cards show name + email + relative-time only (no Invite button).

- [ ] **Step 7: Commit**

```bash
git add src/app/\(portal\)/admin/applications/application-kanban.tsx src/app/\(portal\)/admin/applications/application-kanban.test.tsx
git commit -m "feat(admin/applications): add Application Started kanban column, rename Pending Review"
```

---

## Task 8: Final Verification

**Files:** none (verification only).

- [ ] **Step 1: Full test suite + lint + typecheck**

```bash
pnpm test
npx biome check
pnpm tsc --noEmit --pretty false
```

Expected: all green.

- [ ] **Step 2: Manual smoke**

With `pnpm dev` running, go through this checklist on `/admin/dashboard`:
- "Activity" card shows recent events with humanized labels (no `→` raw arrows for known transitions).
- A draft created via the public `/apply` flow produces a "Started an application" row in the feed.
- After submitting a draft, a "Application submitted" row appears (and no `pending → approved`-style noise).
- Approving an application produces a single "Approved" row, not both a status_changed and an approved row.
- Assigning an interviewer produces a row "Interviewer assigned: <interviewer name>".

On `/admin/applications`:
- Grouped table view shows "Application Started" and "Application Submitted" group headings.
- Kanban view shows "Application Started" as the leftmost column.

- [ ] **Step 3: Push**

```bash
git push -u origin <branch-name>
```

(Branch name decided when the work begins.)

---

## Done

When all eight tasks are complete and CI is green, the activity feed and applications page are aligned on the new humanized labels.
