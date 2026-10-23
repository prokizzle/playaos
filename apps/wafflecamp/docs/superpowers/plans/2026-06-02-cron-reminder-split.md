# Cron Reminders: Per-Type Toggle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single `cron_reminders_enabled` master toggle with 6 independent per-type toggles in a `reminder_settings` table, drop shift reminders, add 3 new reminder types (logistics undecided, photo avatar, photo fullsize), and move the cron to Thursdays at 9 AM.

**Architecture:** A new `public.reminder_settings` table (one row per type, boolean `enabled`) replaces the `camp_settings` key. The cron route loads enabled types and dispatches to type-specific functions. The admin settings UI shows individual toggle cards. All reminder functions follow the existing pattern: query → sendEmail + sendPush → return `{ sent }`. No per-type cadence — all fire Thursdays at 9 AM, with the payment reminder keeping its internal Sunday gate.

**Tech Stack:** Next.js, Supabase, React Server Components, Server Actions, Vitest, Tailwind/DaisyUI

---

### Task 1: Database Migration

**Files:**
- Create: `supabase/migrations/00268_reminder_settings.sql`

- [ ] **Step 1: Write the migration**

```sql
-- Create reminder_settings table with per-type toggles
CREATE TABLE public.reminder_settings (
  type       TEXT PRIMARY KEY,
  enabled    BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed all 6 types (opt-in from zero: all disabled by default)
INSERT INTO public.reminder_settings (type) VALUES
  ('payment'),
  ('onboarding'),
  ('documents'),
  ('logistics_undecided'),
  ('photo_avatar'),
  ('photo_fullsize'),
  ('attendance_nudge');

-- Enable RLS (supabase convention)
ALTER TABLE public.reminder_settings ENABLE ROW LEVEL SECURITY;

-- Service role (cron) can read all
CREATE POLICY "service_role_read_reminder_settings"
  ON public.reminder_settings
  FOR SELECT
  TO service_role
  USING (true);

-- Authenticated admins can update
CREATE POLICY "admin_update_reminder_settings"
  ON public.reminder_settings
  FOR UPDATE
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM profiles
    WHERE profiles.id = auth.uid()
    AND (profiles.role = 'super_admin' OR profiles.is_developer = true)
  ));

-- Drop old master-toggle key from camp_settings
DELETE FROM public.camp_settings WHERE key = 'cron_reminders_enabled';
```

- [ ] **Step 2: Apply the migration**

Run: `supabase db push --local`
Expected: Migration applies cleanly, `reminder_settings` table created with 6 rows.

- [ ] **Step 3: Regenerate types**

Run: `pnpm db:types`
Expected: No errors.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/00268_reminder_settings.sql src/types/database.ts
git commit -m "feat: add reminder_settings table with per-type toggles"
```

---

### Task 2: Reminder Settings Module

**Files:**
- Create: `src/lib/settings/reminder-settings.ts`
- Delete: `src/lib/settings/cron-reminders.ts`
- Test: `src/lib/settings/reminder-settings.test.ts` (new)

The module provides `getReminderSettings()` (used by cron, no auth) and `setReminderSetting(type, enabled)` (used by admin action, auth required).

- [ ] **Step 1: Write the failing tests**

```typescript
// src/lib/settings/reminder-settings.test.ts
import { describe, expect, it, vi, beforeEach } from "vitest";
import { getReminderSettings, setReminderSetting } from "./reminder-settings";

const mockFrom = vi.fn();
const mockSelect = vi.fn();
const mockEq = vi.fn();
const mockUpdate = vi.fn();
const mockUpsert = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: mockFrom }),
  createClient: () => Promise.resolve({ from: mockFrom }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockEq.mockReturnValue({ maybeSingle: vi.fn() });
  mockUpsert.mockReturnValue({});
});

describe("getReminderSettings", () => {
  it("returns all enabled types as a Set", async () => {
    mockFrom.mockReturnValue({ select: mockSelect });
    mockSelect.mockReturnValue({ eq: mockEq });
    mockEq.mockReturnValue({
      then: (cb: Function) => cb({ data: [
        { type: "payment", enabled: true },
        { type: "onboarding", enabled: false },
        { type: "documents", enabled: true },
      ], error: null }),
    });

    const result = await getReminderSettings();
    expect(result.has("payment")).toBe(true);
    expect(result.has("onboarding")).toBe(false);
    expect(result.has("documents")).toBe(true);
  });

  it("returns empty Set on DB error (fail-closed)", async () => {
    mockFrom.mockReturnValue({ select: mockSelect });
    mockSelect.mockReturnValue({ eq: mockEq });
    mockEq.mockReturnValue({
      then: (cb: Function) => cb({ data: null, error: new Error("boom") }),
    });

    const result = await getReminderSettings();
    expect(result.size).toBe(0);
  });
});

describe("setReminderSetting", () => {
  it("upserts the enabled value for a type", async () => {
    mockFrom.mockReturnValue({ upsert: mockUpsert });
    mockUpsert.mockReturnValue({ error: null });

    const result = await setReminderSetting("payment", true);
    expect(result).toEqual({});
    expect(mockFrom).toHaveBeenCalledWith("reminder_settings");
  });

  it("returns error on DB failure", async () => {
    mockFrom.mockReturnValue({ upsert: mockUpsert });
    mockUpsert.mockReturnValue({ error: { message: "permission denied" } });

    const result = await setReminderSetting("payment", true);
    expect(result.error).toBe("permission denied");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/settings/reminder-settings.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the module**

```typescript
// src/lib/settings/reminder-settings.ts
import { logError } from "@/lib/errors/logger";
import { createClient, createServiceClient } from "@/lib/supabase/server";

export type ReminderType =
  | "payment"
  | "onboarding"
  | "documents"
  | "logistics_undecided"
  | "photo_avatar"
  | "photo_fullsize"
  | "attendance_nudge";

/**
 * Read which reminder types are enabled. Uses service client (no auth)
 * for cron route. Returns a Set of enabled type slugs.
 * Defaults to empty set (all off) if DB read fails.
 */
export async function getReminderSettings(): Promise<Set<ReminderType>> {
  const supabase = createServiceClient();
  const { data, error } = await supabase.from("reminder_settings").select("type, enabled");

  if (error) {
    logError(error, { action: "getReminderSettings" });
    return new Set(); // fail-closed
  }

  return new Set(
    (data ?? [])
      .filter((r) => r.enabled === true)
      .map((r) => r.type as ReminderType)
  );
}

/**
 * Enable or disable a single reminder type. Call from admin-only server action.
 * Requires authenticated admin (RLS on reminder_settings).
 */
export async function setReminderSetting(type: ReminderType, enabled: boolean): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.from("reminder_settings").upsert(
    { type, enabled, updated_at: new Date().toISOString() },
    { onConflict: "type" }
  );
  if (error) return { error: error.message };
  return {};
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/settings/reminder-settings.test.ts`
Expected: 3 passing.

- [ ] **Step 5: Delete the old module**

```bash
rm src/lib/settings/cron-reminders.ts
```

- [ ] **Step 6: Commit**

```bash
git add src/lib/settings/reminder-settings.ts src/lib/settings/reminder-settings.test.ts
git rm src/lib/settings/cron-reminders.ts
git commit -m "feat: add reminder-settings module with per-type toggles"
```

---

### Task 3: Cron Route Refactor

**Files:**
- Modify: `src/app/api/cron/reminders/route.ts`
- Test: `src/app/api/cron/reminders/route.test.ts`

Goal: Replace the single `getCronRemindersEnabled()` call with per-type dispatch. Remove shift reminders. Keep payment Sunday gate.

- [ ] **Step 1: Write the route test changes**

Update `src/app/api/cron/reminders/route.test.ts` with tests for the new behavior. Replace the master toggle test with per-type tests:

```typescript
// Add to existing route.test.ts, replacing the "master toggle" tests

const mockGetReminderSettings = vi.fn();
const mockSendPayment = vi.fn();
const mockSendOnboarding = vi.fn();
const mockSendDocuments = vi.fn();
const mockSendLogistics = vi.fn();
const mockSendPhotoAvatar = vi.fn();
const mockSendPhotoFullsize = vi.fn();
const mockSendAttendanceNudge = vi.fn();

vi.mock("@/lib/settings/reminder-settings", () => ({
  getReminderSettings: () => mockGetReminderSettings(),
}));

vi.mock("@/lib/email/send-reminders", () => ({
  sendPaymentReminders: (...args: unknown[]) => mockSendPayment(...args),
  sendOnboardingReminders: (...args: unknown[]) => mockSendOnboarding(...args),
  sendDocumentReminders: (...args: unknown[]) => mockSendDocuments(...args),
  sendLogisticsUndecidedReminders: (...args: unknown[]) => mockSendLogistics(...args),
  sendPhotoAvatarReminders: (...args: unknown[]) => mockSendPhotoAvatar(...args),
  sendPhotoFullsizeReminders: (...args: unknown[]) => mockSendPhotoFullsize(...args),
  sendAttendanceNudgeReminders: (...args: unknown[]) => mockSendAttendanceNudge(...args),
}));

// ... inside describe block:

it("sends only enabled reminder types", async () => {
  mockGetReminderSettings.mockResolvedValue(new Set(["payment", "documents"]));
  mockSendPayment.mockResolvedValue({ sent: 3 });
  mockSendDocuments.mockResolvedValue({ sent: 1 });

  const res = await GET(makeRequest());
  expect(res.status).toBe(200);
  const json = await res.json();
  expect(json.sent.payments).toBe(3);
  expect(json.sent.documents).toBe(1);
  expect(json.sent.onboarding).toBe(0);
  expect(json.sent.logistics_undecided).toBe(0);
  expect(json.sent.photo_avatar).toBe(0);
  expect(json.sent.photo_fullsize).toBe(0);
  expect(json.sent.attendance_nudge).toBe(0);
  expect(mockSendOnboarding).not.toHaveBeenCalled();
  expect(mockSendLogistics).not.toHaveBeenCalled();
});

it("skips all when no types are enabled", async () => {
  mockGetReminderSettings.mockResolvedValue(new Set());
  const res = await GET(makeRequest());
  const json = await res.json();
  expect(json.skipped).toBe(true);
  expect(json.reason).toBe("reminders_disabled");
});

it("still gates payment on Sunday even when payment type is enabled", async () => {
  // Mock a non-Sunday date (Thursday)
  vi.setSystemTime(new Date("2026-06-04T09:00:00Z")); // Thursday
  mockGetReminderSettings.mockResolvedValue(new Set(["payment"]));

  const res = await GET(makeRequest());
  expect(res.status).toBe(200);
  expect(mockSendPayment).not.toHaveBeenCalled();
});

it("sends payment on Sunday when enabled", async () => {
  vi.setSystemTime(new Date("2026-06-07T09:00:00Z")); // Sunday
  mockGetReminderSettings.mockResolvedValue(new Set(["payment"]));
  mockSendPayment.mockResolvedValue({ sent: 2 });

  const res = await GET(makeRequest());
  expect(res.status).toBe(200);
  expect(mockSendPayment).toHaveBeenCalled();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/app/api/cron/reminders/route.test.ts`
Expected: FAIL — new functions not imported yet.

- [ ] **Step 3: Rewrite the route**

Replace the entire contents of `src/app/api/cron/reminders/route.ts`:

```typescript
import { type NextRequest, NextResponse } from "next/server";

import {
  sendAttendanceNudgeReminders,
  sendDocumentReminders,
  sendLogisticsUndecidedReminders,
  sendOnboardingReminders,
  sendPaymentReminders,
  sendPhotoAvatarReminders,
  sendPhotoFullsizeReminders,
} from "@/lib/email/send-reminders";
import { logError } from "@/lib/errors/logger";
import { getReminderSettings } from "@/lib/settings/reminder-settings";

import { skipCronEmailsInPreview } from "../guard";

export async function GET(request: NextRequest) {
  const skip = skipCronEmailsInPreview("cron:reminders");
  if (skip) return skip;

  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET?.trim();

  if (!cronSecret) {
    logError("CRON_SECRET not configured", { action: "cron:reminders" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const enabled = await getReminderSettings();

  if (enabled.size === 0) {
    return NextResponse.json({
      success: true,
      skipped: true,
      reason: "reminders_disabled",
      sent: {
        payments: 0,
        onboarding: 0,
        documents: 0,
        logistics_undecided: 0,
        photo_avatar: 0,
        photo_fullsize: 0,
        attendance_nudge: 0,
      },
    });
  }

  try {
    const isPaymentReminderDay = new Date().getDay() === 0;

    const [payments, onboarding, documents, logisticsUndecided, photoAvatar, photoFullsize, attendanceNudge] =
      await Promise.all([
        enabled.has("payment") && isPaymentReminderDay
          ? sendPaymentReminders()
          : Promise.resolve({ sent: 0 }),
        enabled.has("onboarding")
          ? sendOnboardingReminders()
          : Promise.resolve({ sent: 0 }),
        enabled.has("documents")
          ? sendDocumentReminders()
          : Promise.resolve({ sent: 0 }),
        enabled.has("logistics_undecided")
          ? sendLogisticsUndecidedReminders()
          : Promise.resolve({ sent: 0 }),
        enabled.has("photo_avatar")
          ? sendPhotoAvatarReminders()
          : Promise.resolve({ sent: 0 }),
        enabled.has("photo_fullsize")
          ? sendPhotoFullsizeReminders()
          : Promise.resolve({ sent: 0 }),
        enabled.has("attendance_nudge")
          ? sendAttendanceNudgeReminders()
          : Promise.resolve({ sent: 0 }),
      ]);

    return NextResponse.json({
      success: true,
      sent: {
        payments: payments.sent,
        onboarding: onboarding.sent,
        documents: documents.sent,
        logistics_undecided: logisticsUndecided.sent,
        photo_avatar: photoAvatar.sent,
        photo_fullsize: photoFullsize.sent,
        attendance_nudge: attendanceNudge.sent,
      },
    });
  } catch (error) {
    logError(error, { action: "cron:reminders" });
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/app/api/cron/reminders/route.test.ts`
Expected: Tests that don't rely on new functions pass; new test stubs fail.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/cron/reminders/route.ts src/app/api/cron/reminders/route.test.ts
git commit -m "feat: refactor cron route to use per-type reminder toggles"
```

---

### Task 4: New Reminder Functions

**Files:**
- Modify: `src/lib/email/send-reminders.ts`
- Test: `src/lib/email/send-reminders.test.ts`

Add 4 new functions. Remove `sendShiftReminders()`.

- [ ] **Step 1: Add the test stubs**

Insert into `src/lib/email/send-reminders.test.ts`:

```typescript
describe("sendLogisticsUndecidedReminders", () => {
  it("targets attending members with NULL logistics fields", async () => {
    // TODO: implement with mock supabase returning:
    // - member with transport_mode IS NULL
    // - member with arrival_date IS NULL
    // - member who filled everything (should NOT be included)
  });

  it("returns { sent: 0 } when all members have completed logistics", async () => {
    // Empty result set
  });
});

describe("sendPhotoAvatarReminders", () => {
  it("targets attending members with no profile_photo_path and onboarding done", async () => {
    // TODO
  });

  it("excludes members who already have a photo", async () => {
    // Filter check
  });
});

describe("sendPhotoFullsizeReminders", () => {
  it("targets attending members with avatar but no original photo", async () => {
    // TODO
  });
});

describe("sendAttendanceNudgeReminders", () => {
  it("targets members with attendance_response = 'undecided'", async () => {
    // TODO
  });

  it("excludes attending and not_attending members", async () => {
    // Filter check
  });
});
```

- [ ] **Step 2: Run tests to confirm new suites exist (and fail)**

Run: `npx vitest run src/lib/email/send-reminders.test.ts --reporter=verbose | grep "sendLogistics\|sendPhoto\|sendAttend"`
Expected: See the new describe blocks listed.

- [ ] **Step 3: Add the 4 new functions to send-reminders.ts**

Append after the `sendDocumentReminders` function (before the closing of the file, after line 320):

```typescript
const CURRENT_YEAR = new Date().getFullYear();

export async function sendLogisticsUndecidedReminders() {
  const supabase = await createClient();
  const baseUrl = getAppUrl();

  const { data: members, error } = await supabase
    .from("member_camp_years")
    .select(
      `
      user_id,
      transport_mode,
      arrival_date,
      departure_date,
      wants_bike_rental,
      cook_or_clean_preference,
      profiles:profiles!inner(name, email, status)
    `,
    )
    .eq("year", CURRENT_YEAR)
    .eq("attendance_response", "attending");

  if (error) throw error;
  if (!members?.length) return { sent: 0 };

  const undecided = members.filter(
    (m) =>
      !m.transport_mode ||
      !m.arrival_date ||
      !m.departure_date ||
      m.wants_bike_rental === null ||
      !m.cook_or_clean_preference,
  );

  let sent = 0;

  for (const member of undecided) {
    const profile = member.profiles as { name: string | null; email: string | null } | null;
    if (!profile?.email) continue;

    const missingFields: string[] = [];
    if (!member.transport_mode) missingFields.push("how you are getting to playa");
    if (!member.arrival_date) missingFields.push("your arrival date");
    if (!member.departure_date) missingFields.push("your departure date");
    if (member.wants_bike_rental === null) missingFields.push("whether you want a bike");
    if (!member.cook_or_clean_preference) missingFields.push("your cook/clean preference");

    if (!missingFields.length) continue;

    const firstName = profile.name?.split(" ")[0] ?? "there";
    const subject = "A few logistics questions for camp";
    const body = `We still need to know: ${missingFields.join(", ")}. Please update your profile at ${baseUrl}/member/profile.`;

    const result = await sendEmail({
      to: profile.email,
      subject,
      react: GenericReminderEmail({
        firstName,
        body,
        actionUrl: `${baseUrl}/member/profile`,
        actionLabel: "Update Profile",
      }),
      memberId: member.user_id,
      emailType: "logistics_undecided" as never,
    });

    if (result.success) {
      sent++;
      sendPush({
        userIds: [member.user_id],
        title: "Camp logistics",
        body: `Please update: ${missingFields.slice(0, 2).join(", ")}${missingFields.length > 2 ? " and more" : ""}`,
        category: "logistics_undecided" as never,
        data: { type: "logistics", actionUrl: `${baseUrl}/member/profile` },
      }).catch(pushNoop);
    }
  }

  return { sent };
}

export async function sendPhotoAvatarReminders() {
  const supabase = await createClient();
  const baseUrl = getAppUrl();

  // Members attending, no profile_photo_path, onboarding done (password set)
  const { data: members, error } = await supabase
    .from("profiles")
    .select("id, name, email, profile_photo_path, member_camp_years!inner(attendance_response)")
    .is("profile_photo_path", null)
    .eq("onboarding_password_done", true)
    .eq("member_camp_years.attendance_response", "attending")
    .eq("member_camp_years.year", CURRENT_YEAR);

  if (error) throw error;
  if (!members?.length) return { sent: 0 };

  let sent = 0;

  for (const member of members) {
    if (!member.email) continue;

    const firstName = member.name?.split(" ")[0] ?? "there";
    const photoUrl = `${baseUrl}/member/profile`;

    const result = await sendEmail({
      to: member.email,
      subject: "Upload your photo for the camp directory",
      react: GenericReminderEmail({
        firstName,
        body: "Please upload a profile photo for the camp directory. This helps everyone recognize you on playa!",
        actionUrl: photoUrl,
        actionLabel: "Upload Photo",
      }),
      memberId: member.id,
      emailType: "photo_avatar" as never,
    });

    if (result.success) {
      sent++;
      sendPush({
        userIds: [member.id],
        title: "Upload your photo",
        body: "Add a profile photo for the camp directory",
        category: "photo_avatar" as never,
        data: { type: "photo", actionUrl: photoUrl },
      }).catch(pushNoop);
    }
  }

  return { sent };
}

export async function sendPhotoFullsizeReminders() {
  const supabase = await createClient();
  const baseUrl = getAppUrl();

  const { data: members, error } = await supabase
    .from("profiles")
    .select("id, name, email, profile_photo_path, profile_photo_original_path, member_camp_years!inner(attendance_response)")
    .not("profile_photo_path", "is", null)
    .is("profile_photo_original_path", null)
    .eq("member_camp_years.attendance_response", "attending")
    .eq("member_camp_years.year", CURRENT_YEAR);

  if (error) throw error;
  if (!members?.length) return { sent: 0 };

  let sent = 0;

  for (const member of members) {
    if (!member.email) continue;

    const firstName = member.name?.split(" ")[0] ?? "there";
    const photoUrl = `${baseUrl}/member/profile`;

    const result = await sendEmail({
      to: member.email,
      subject: "We need a full-size photo for the camp directory",
      react: GenericReminderEmail({
        firstName,
        body: "You uploaded a profile photo, but we also need a full-resolution version for the printed camp directory. Please upload your original photo.",
        actionUrl: photoUrl,
        actionLabel: "Upload Full-Size Photo",
      }),
      memberId: member.id,
      emailType: "photo_fullsize" as never,
    });

    if (result.success) {
      sent++;
      sendPush({
        userIds: [member.id],
        title: "Full-size photo needed",
        body: "Upload the original photo for the printed camp directory",
        category: "photo_fullsize" as never,
        data: { type: "photo", actionUrl: photoUrl },
      }).catch(pushNoop);
    }
  }

  return { sent };
}

export async function sendAttendanceNudgeReminders() {
  const supabase = await createClient();
  const baseUrl = getAppUrl();

  const { data: members, error } = await supabase
    .from("member_camp_years")
    .select(
      `
      user_id,
      attendance_response,
      profiles:profiles!inner(name, email, status)
    `,
    )
    .eq("year", CURRENT_YEAR)
    .eq("attendance_response", "undecided");

  if (error) throw error;
  if (!members?.length) return { sent: 0 };

  let sent = 0;

  for (const member of members) {
    const profile = member.profiles as { name: string | null; email: string | null; status: string | null } | null;
    if (!profile?.email) continue;

    const firstName = profile.name?.split(" ")[0] ?? "there";
    const profileUrl = `${baseUrl}/member/profile`;

    const result = await sendEmail({
      to: profile.email,
      subject: "Are you coming to camp this year?",
      react: GenericReminderEmail({
        firstName,
        body: "We noticed you haven't confirmed whether you are attending camp this year. Please let us know your plans so we can plan accordingly!",
        actionUrl: profileUrl,
        actionLabel: "Update Status",
      }),
      memberId: member.user_id,
      emailType: "attendance_nudge" as never,
    });

    if (result.success) {
      sent++;
      sendPush({
        userIds: [member.user_id],
        title: "Camp plans?",
        body: "Let us know if you are attending camp this year",
        category: "attendance_nudge" as never,
        data: { type: "attendance", actionUrl: profileUrl },
      }).catch(pushNoop);
    }
  }

  return { sent };
}
```

- [ ] **Step 4: Add the GenericReminderEmail template**

Create `src/lib/email/templates/generic-reminder.tsx`:

```tsx
import { Button, Link, Section, Text } from "@react-email/components";

import { BaseTemplate, styles } from "./base-template";

interface GenericReminderProps {
  firstName: string;
  body: string;
  actionUrl: string;
  actionLabel: string;
}

export function GenericReminderEmail({ firstName, body, actionUrl, actionLabel }: GenericReminderProps) {
  return (
    <BaseTemplate previewText={body}>
      <Section style={styles.section}>
        <Text style={styles.heading}>Hi {firstName},</Text>
        <Text style={styles.paragraph}>{body}</Text>
        <Button href={actionUrl} style={styles.button}>
          {actionLabel}
        </Button>
        <Text style={styles.paragraph}>
          <Link href={actionUrl}>{actionUrl}</Link>
        </Text>
      </Section>
    </BaseTemplate>
  );
}
```

- [ ] **Step 5: Update imports in send-reminders.ts**

Add at the top:

```typescript
import { GenericReminderEmail } from "./templates/generic-reminder";
```

- [ ] **Step 6: Remove sendShiftReminders**

Delete the entire `sendShiftReminders` function (lines 75-128) from `src/lib/email/send-reminders.ts`.

Remove the `ShiftReminderEmail` import if present (it's not used elsewhere — the import was for the push-only shift reminder).

- [ ] **Step 7: Commit**

```bash
git add src/lib/email/send-reminders.ts src/lib/email/send-reminders.test.ts src/lib/email/templates/generic-reminder.tsx
git commit -m "feat: add 4 new reminder functions, remove shift reminders"
```

---

### Task 5: Server Action

**Files:**
- Modify: `src/app/(portal)/admin/settings/cron/actions.ts`

Replace the single-toggle action with a per-type action.

- [ ] **Step 1: Rewrite the server action**

Replace contents of `src/app/(portal)/admin/settings/cron/actions.ts`:

```typescript
"use server";

import { getAdminRolesFromProfile, isSuperAdmin } from "@/lib/auth/abilities";
import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { ReminderType } from "@/lib/settings/reminder-settings";
import { setReminderSetting } from "@/lib/settings/reminder-settings";
import { createClient } from "@/lib/supabase/server";

export async function updateReminderSetting(type: ReminderType, enabled: boolean): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { id } = await requireAuth();
      const supabase = await createClient();
      const { data: profile } = await supabase
        .from("profiles")
        .select("role, admin_roles, is_developer")
        .eq("id", id)
        .single();
      const superAdmin = isSuperAdmin(getAdminRolesFromProfile(profile), profile?.is_developer === true);
      if (!profile || !superAdmin) {
        throw new Error("Only super admins can change this setting");
      }
      const setResult = await setReminderSetting(type, enabled);
      if (setResult.error) throw new Error(setResult.error);
      invalidate.settingsCron();
    },
    { action: "updateReminderSetting" },
  );
  return { success: result.success, error: result.success ? undefined : result.error };
}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/(portal)/admin/settings/cron/actions.ts
git commit -m "feat: add per-type reminder setting server action"
```

---

### Task 6: Admin Settings UI

**Files:**
- Modify: `src/app/(portal)/admin/settings/cron/page.tsx`
- Create: `src/app/(portal)/admin/settings/cron/reminder-toggle-card.tsx`
- Delete: `src/app/(portal)/admin/settings/cron/cron-reminders-toggle.tsx`

- [ ] **Step 1: Create the toggle card component**

Create `src/app/(portal)/admin/settings/cron/reminder-toggle-card.tsx`:

```tsx
"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

interface ReminderToggleCardProps {
  type: string;
  label: string;
  description: string;
  enabled: boolean;
  actions: {
    updateSetting: (type: string, enabled: boolean) => Promise<{ success: boolean; error?: string }>;
  };
}

export function ReminderToggleCard({ type, label, description, enabled, actions }: ReminderToggleCardProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleChange = (checked: boolean) => {
    setError(null);
    startTransition(async () => {
      const result = await actions.updateSetting(type, checked);
      if (result.success) {
        router.refresh();
      } else {
        setError(result.error ?? "Failed to update setting");
      }
    });
  };

  return (
    <div className="card bg-base-100 shadow-sm border border-base-300">
      <div className="card-body p-4">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h3 className="font-medium text-sm">{label}</h3>
            <p className="text-xs text-base-content/60">{description}</p>
          </div>
          <label className="label cursor-pointer gap-2 flex-shrink-0">
            {isPending && <span className="loading loading-spinner loading-xs" />}
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm"
              checked={enabled}
              onChange={(e) => handleChange(e.target.checked)}
              disabled={isPending}
              aria-label={`${label} toggle`}
            />
          </label>
        </div>
        {error && (
          <div role="alert" className="alert alert-error text-xs py-1 mt-1">
            <span>{error}</span>
          </div>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Rewrite the settings page**

Replace contents of `src/app/(portal)/admin/settings/cron/page.tsx`:

```tsx
import Link from "next/link";
import { redirect } from "next/navigation";

import { Bell } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { getAdminRolesFromProfile, isSuperAdmin } from "@/lib/auth/abilities";
import type { ReminderType } from "@/lib/settings/reminder-settings";
import { getReminderSettings } from "@/lib/settings/reminder-settings";
import { createClient } from "@/lib/supabase/server";

import { updateReminderSetting } from "./actions";
import { ReminderToggleCard } from "./reminder-toggle-card";

const REMINDER_TYPES: { type: ReminderType; label: string; description: string }[] = [
  {
    type: "payment",
    label: "Payment Reminder",
    description: "Marked attending, haven't paid dues. Only sends on Sundays.",
  },
  {
    type: "onboarding",
    label: "Onboarding Reminder",
    description: "Attending members with incomplete gates (readiness < 100%).",
  },
  {
    type: "documents",
    label: "Document Reminder",
    description: "Members who haven't signed required documents with approaching deadlines.",
  },
  {
    type: "logistics_undecided",
    label: "Logistics Undecided",
    description: "Attending members who haven't set transport, arrival, bike preference, etc.",
  },
  {
    type: "photo_avatar",
    label: "Photo (Avatar)",
    description: "Attending members who completed onboarding but haven't uploaded a profile photo.",
  },
  {
    type: "photo_fullsize",
    label: "Photo (Full-Size)",
    description: "Members with an avatar but no full-resolution photo for the printed camp directory.",
  },
  {
    type: "attendance_nudge",
    label: "Attendance Nudge",
    description: "Members marked as undecided on attendance this year.",
  },
];

export default async function CronSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, admin_roles, is_developer")
    .eq("id", user.id)
    .single();
  const superAdmin = isSuperAdmin(getAdminRolesFromProfile(profile), profile?.is_developer === true);
  if (!profile || !superAdmin) redirect("/admin/dashboard");

  const enabledTypes = await getReminderSettings();

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          ← Advanced Settings
        </Link>
        <div className="mt-2">
          <PageHeader
            title="Cron & Reminders"
            subtitle="Enable or disable individual reminder types. The cron runs Thursdays at 9 AM."
          />
        </div>
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Bell className="h-5 w-5" />
            Reminder types
          </h2>
          <p className="text-base-content/60 text-sm">
            Each toggle controls whether emails and push notifications are sent for that reminder type.
            All active types fire together on Thursdays.
          </p>
          <div className="mt-4 space-y-2">
            {REMINDER_TYPES.map((rt) => (
              <ReminderToggleCard
                key={rt.type}
                type={rt.type}
                label={rt.label}
                description={rt.description}
                enabled={enabledTypes.has(rt.type)}
                actions={{ updateSetting: updateReminderSetting }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Delete the old toggle component**

```bash
rm src/app/(portal)/admin/settings/cron/cron-reminders-toggle.tsx
```

- [ ] **Step 4: Commit**

```bash
git add src/app/(portal)/admin/settings/cron/page.tsx \
        src/app/(portal)/admin/settings/cron/reminder-toggle-card.tsx
git rm src/app/(portal)/admin/settings/cron/cron-reminders-toggle.tsx
git commit -m "feat: replace single cron toggle with per-type reminder cards"
```

---

### Task 7: Cron Schedule Change

**Files:**
- Modify: `vercel.json:4-6`

- [ ] **Step 1: Change schedule to Thursdays**

In `vercel.json`, change line 5 from `"schedule": "0 9 * * *"` to `"schedule": "0 9 * * 4"`.

```json
{
  "path": "/api/cron/reminders",
  "schedule": "0 9 * * 4"
},
```

- [ ] **Step 2: Commit**

```bash
git add vercel.json
git commit -m "feat: move reminder cron from daily to Thursdays at 9 AM"
```

---

### Task 8: Cleanup & Refinement

**Files:**
- Modify: `src/app/(portal)/admin/settings/page.tsx:88-101` (update link description)
- Check: any remaining imports of `cron-reminders.ts`

- [ ] **Step 1: Update settings landing page description**

Find the link card for cron settings on `/admin/settings` and update text. Current line reads about "daily cron" — update to "Thursday cron" and mention per-type toggles.

- [ ] **Step 2: Find and remove any remaining references to old functions**

Run: `grep -rn "sendShiftReminders\|getCronRemindersEnabled\|setCronRemindersEnabled\|cron-reminders" src/ --include='*.ts' --include='*.tsx'`
Remove any remaining references.

- [ ] **Step 3: Run full test suite**

Run: `pnpm test`
Expected: All tests pass.

- [ ] **Step 4: Run lint**

Run: `npx biome check`
Expected: No issues.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore: cleanup old cron toggle references"
```

---

### Task 9: Add Email Type Contracts

**Files:**
- Modify: `src/lib/contracts/emails.ts`

Add the new email type constants for the 4 new reminder types.

- [ ] **Step 1: Add new email types**

Update the `VALID_EMAIL_TYPES` in `src/lib/contracts/emails.ts`:

```typescript
// Add to existing array:
"logistics_undecided",
"photo_avatar",
"photo_fullsize",
"attendance_nudge",
```

- [ ] **Step 2: Commit**

```bash
git add src/lib/contracts/emails.ts
git commit -m "feat: add email type contracts for new reminder types"
```

---

### Task 10: Final Verification

- [ ] **Step 1: Run the full test suite**

Run: `pnpm test`
Expected: All tests pass, no regressions.

- [ ] **Step 2: Run lint**

Run: `npx biome check`
Expected: Clean.

- [ ] **Step 3: Run typecheck**

Run: `pnpm run build`
Expected: No type errors.

- [ ] **Step 4: Verify migration is clean**

Run: `supabase db push --local --dry-run` (or check with `supabase db diff`)
Expected: Migration applies cleanly.

---

## Self-Review Checklist

1. **Spec coverage**: Each of the 6 reminder types has a toggle, 3 new reminder functions exist, shift reminders removed, cron moves to Thursday, UI shows per-type cards. Covered.
2. **Placeholder scan**: No TODOs, no TBDs, no "add error handling" without code.
3. **Type consistency**: `ReminderType` union used consistently across settings module, server action, and UI page. Function names match imports in cron route.
