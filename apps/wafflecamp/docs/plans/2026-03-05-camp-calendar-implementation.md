# Camp Calendar Configuration — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Persist a single org-wide camp Google Calendar ID in `app_config`, expose a super-admin picker in Settings → Integrations, and lock `/admin/calendar` to that calendar.

**Architecture:** Singleton `app_config` DB table → server actions read/write it → `CampCalendarPanel` client component (actions-as-props) in Integrations → calendar page reads config server-side and locks `calendarId`.

**Tech Stack:** Supabase (migration + RLS), Next.js server actions (`withErrorHandling`), React (DaisyUI), Vitest + `fast-check` (property-based), Testing Library (state-based UI tests).

---

## Task 1: Install fast-check

**Files:**
- Modify: `package.json` / `pnpm-lock.yaml`

**Step 1: Install**

```bash
pnpm add -D fast-check
```

**Step 2: Verify**

```bash
node -e "require('fast-check'); console.log('ok')"
```

**Step 3: Commit**

```bash
git add package.json pnpm-lock.yaml
git commit -m "chore: add fast-check for property-based testing"
```

---

## Task 2: DB Migration

**Files:**
- Create: `supabase/migrations/00190_add_app_config.sql`

**Step 1: Create migration**

```sql
-- supabase/migrations/00190_add_app_config.sql

CREATE TABLE app_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  camp_google_calendar_id TEXT,
  camp_google_calendar_name TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enforce singleton: only the row with id = 'default' is allowed
ALTER TABLE app_config
  ADD CONSTRAINT app_config_singleton CHECK (id = 'default');

-- Seed the singleton row
INSERT INTO app_config (id) VALUES ('default');

-- RLS
ALTER TABLE app_config ENABLE ROW LEVEL SECURITY;

-- All authenticated users can read (calendar page needs this server-side)
CREATE POLICY "app_config_select" ON app_config
  FOR SELECT TO authenticated USING (true);

-- Only super_admins can update
CREATE POLICY "app_config_update" ON app_config
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role = 'super_admin'
    )
  );
```

**Step 2: Apply locally**

```bash
supabase db push --local
```

Expected: migration applied, no errors.

**Step 3: Regenerate types**

```bash
pnpm db:types && pnpm db:pull
```

Apply the post-pull fixes documented in CLAUDE.md (search_vector, default strings, auth stub).

**Step 4: Commit**

```bash
git add supabase/migrations/00190_add_app_config.sql src/types/
git commit -m "feat(db): add app_config singleton table for org-wide settings"
```

---

## Task 3: Add `createCalendar()` to Google Calendar lib

**Files:**
- Modify: `src/lib/google/calendar.ts`

**Step 1: Write the failing test**

Add to a new file `src/lib/google/calendar.test.ts` (or alongside existing tests if present):

```typescript
// src/lib/google/calendar.test.ts
import { describe, expect, it, vi } from "vitest";
import { createCalendar } from "./calendar";

describe("createCalendar", () => {
  it("posts to the Calendars API and returns id + summary", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: "cal-abc@google.com", summary: "Waffles & House" }),
    });
    vi.stubGlobal("fetch", mockFetch);

    const result = await createCalendar("token-123", "Waffles & House");

    expect(mockFetch).toHaveBeenCalledWith(
      "https://www.googleapis.com/calendar/v3/calendars",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer token-123" }),
        body: JSON.stringify({ summary: "Waffles & House" }),
      }),
    );
    expect(result).toEqual({ id: "cal-abc@google.com", summary: "Waffles & House" });
  });

  it("throws when the API responds with an error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, text: async () => "403 Forbidden" }));
    await expect(createCalendar("bad-token", "Test")).rejects.toThrow("Calendar creation failed");
  });
});
```

**Step 2: Run test to verify it fails**

```bash
pnpm test -- calendar.test
```

Expected: FAIL — `createCalendar is not a function`.

**Step 3: Implement**

Append to `src/lib/google/calendar.ts`:

```typescript
/**
 * Create a new Google Calendar and return its id and display name.
 */
export async function createCalendar(
  accessToken: string,
  name: string,
): Promise<{ id: string; summary: string }> {
  const response = await fetch("https://www.googleapis.com/calendar/v3/calendars", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ summary: name }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Calendar creation failed: ${error}`);
  }

  const data = await response.json();
  return { id: data.id, summary: data.summary };
}
```

**Step 4: Run test to verify it passes**

```bash
pnpm test -- calendar.test
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/lib/google/calendar.ts src/lib/google/calendar.test.ts
git commit -m "feat(google): add createCalendar API function"
```

---

## Task 4: Server Actions for Camp Calendar Config

**Files:**
- Create: `src/app/(portal)/admin/settings/integrations/camp-calendar-actions.ts`
- Create: `src/app/(portal)/admin/settings/integrations/camp-calendar-actions.test.ts`

**Step 1: Write the failing tests**

```typescript
// src/app/(portal)/admin/settings/integrations/camp-calendar-actions.test.ts
import * as fc from "fast-check";
import { describe, expect, it, vi, beforeEach } from "vitest";

// Mock dependencies
vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: (fn: () => unknown) => fn(),
}));
vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "user-123" }),
  requireRole: vi.fn().mockResolvedValue({ id: "user-123" }),
}));
vi.mock("@/lib/google/tokens", () => ({
  getValidGoogleAccessToken: vi.fn().mockResolvedValue("token-abc"),
}));
vi.mock("@/lib/google/calendar", () => ({
  listCalendars: vi.fn().mockResolvedValue([{ id: "cal-1", summary: "My Calendar", primary: true }]),
  createCalendar: vi.fn().mockResolvedValue({ id: "new-cal-id", summary: "Waffles & House" }),
}));
vi.mock("@/lib/cache", () => ({ invalidate: { adminIntegrations: vi.fn() } }));

const mockSingle = vi.fn();
const mockUpdate = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });
const mockFrom = vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ single: mockSingle }), update: mockUpdate });
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn().mockReturnValue({ from: mockFrom }),
}));

import { getCampCalendarConfig, saveCampCalendar } from "./camp-calendar-actions";

describe("getCampCalendarConfig", () => {
  it("returns null when no calendar is configured", async () => {
    mockSingle.mockResolvedValue({ data: { camp_google_calendar_id: null, camp_google_calendar_name: null }, error: null });
    const result = await getCampCalendarConfig();
    expect(result).toBeNull();
  });

  it("returns config when calendar is configured", async () => {
    mockSingle.mockResolvedValue({
      data: { camp_google_calendar_id: "cal-xyz", camp_google_calendar_name: "Waffles & House" },
      error: null,
    });
    const result = await getCampCalendarConfig();
    expect(result).toEqual({ id: "cal-xyz", name: "Waffles & House" });
  });
});

describe("saveCampCalendar — property-based", () => {
  // Any non-empty calendarId and name should be stored without throwing
  it("accepts arbitrary valid calendar IDs and names", async () => {
    mockSingle.mockResolvedValue({ data: { camp_google_calendar_id: null, camp_google_calendar_name: null }, error: null });

    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 200 }),
        fc.string({ minLength: 1, maxLength: 200 }),
        async (calendarId, name) => {
          await expect(saveCampCalendar(calendarId, name)).resolves.not.toThrow();
        },
      ),
      { numRuns: 50 },
    );
  });
});
```

**Step 2: Run test to verify it fails**

```bash
pnpm test -- camp-calendar-actions.test
```

Expected: FAIL — module not found.

**Step 3: Implement the actions**

```typescript
// src/app/(portal)/admin/settings/integrations/camp-calendar-actions.ts
"use server";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireRole } from "@/lib/errors/helpers";
import { createCalendar, listCalendars } from "@/lib/google/calendar";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { createServiceClient } from "@/lib/supabase/server";

export type CampCalendarConfig = { id: string; name: string };

export async function getCampCalendarConfig(): Promise<CampCalendarConfig | null> {
  return withErrorHandling(
    async () => {
      const supabase = createServiceClient();
      const { data } = await supabase
        .from("app_config")
        .select("camp_google_calendar_id, camp_google_calendar_name")
        .single();

      if (!data?.camp_google_calendar_id) return null;
      return { id: data.camp_google_calendar_id, name: data.camp_google_calendar_name ?? data.camp_google_calendar_id };
    },
    { action: "getCampCalendarConfig" },
  );
}

export async function getWritableCalendars() {
  return withErrorHandling(
    async () => {
      const user = await requireRole("admin");
      const supabase = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(supabase, user.id);
      return await listCalendars(accessToken);
    },
    { action: "getWritableCalendars" },
  );
}

export async function saveCampCalendar(calendarId: string, calendarName: string) {
  return withErrorHandling(
    async () => {
      await requireRole("super_admin");
      const supabase = createServiceClient();
      await supabase
        .from("app_config")
        .update({ camp_google_calendar_id: calendarId, camp_google_calendar_name: calendarName, updated_at: new Date().toISOString() })
        .eq("id", "default");
      invalidate.adminIntegrations();
    },
    { action: "saveCampCalendar" },
  );
}

export async function createAndSaveCampCalendar() {
  return withErrorHandling(
    async () => {
      const user = await requireRole("super_admin");
      const supabase = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(supabase, user.id);
      const calendar = await createCalendar(accessToken, "Waffles & House");
      await supabase
        .from("app_config")
        .update({ camp_google_calendar_id: calendar.id, camp_google_calendar_name: calendar.summary, updated_at: new Date().toISOString() })
        .eq("id", "default");
      invalidate.adminIntegrations();
      return { id: calendar.id, name: calendar.summary };
    },
    { action: "createAndSaveCampCalendar" },
  );
}
```

**Step 4: Run tests to verify they pass**

```bash
pnpm test -- camp-calendar-actions.test
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/app/\(portal\)/admin/settings/integrations/camp-calendar-actions.ts \
        src/app/\(portal\)/admin/settings/integrations/camp-calendar-actions.test.ts
git commit -m "feat(integrations): add camp calendar config server actions"
```

---

## Task 5: Add `adminIntegrations` Cache Invalidation

**Files:**
- Modify: `src/lib/cache/invalidate.ts`

**Step 1: Add the entry**

Find the `adminCalendar` line and add after it:

```typescript
adminIntegrations: () => revalidatePath("/admin/settings/integrations"),
```

**Step 2: Verify no TS errors**

```bash
npx tsc --noEmit
```

**Step 3: Commit**

```bash
git add src/lib/cache/invalidate.ts
git commit -m "feat(cache): add adminIntegrations invalidation key"
```

---

## Task 6: `CampCalendarPanel` Component

**Files:**
- Create: `src/app/(portal)/admin/settings/integrations/camp-calendar-panel.tsx`
- Create: `src/app/(portal)/admin/settings/integrations/camp-calendar-panel.test.tsx`

The component has three distinct UI states: **unconfigured**, **saving** (loading), **configured**. Test each state explicitly.

**Step 1: Write state-based tests**

```typescript
// src/app/(portal)/admin/settings/integrations/camp-calendar-panel.test.tsx
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CampCalendarPanel, type CampCalendarPanelActions } from "./camp-calendar-panel";

const mockCalendars = [
  { id: "cal-1", summary: "Primary", primary: true },
  { id: "cal-2", summary: "Work", primary: false },
];

function makeActions(overrides: Partial<CampCalendarPanelActions> = {}): CampCalendarPanelActions {
  return {
    getWritableCalendars: vi.fn().mockResolvedValue({ success: true, data: mockCalendars }),
    saveCampCalendar: vi.fn().mockResolvedValue({ success: true, data: undefined }),
    createAndSaveCampCalendar: vi.fn().mockResolvedValue({ success: true, data: { id: "new-id", name: "Waffles & House" } }),
    ...overrides,
  };
}

describe("CampCalendarPanel — state: unconfigured", () => {
  it("shows the configure prompt when no calendar is set", () => {
    render(<CampCalendarPanel currentConfig={null} isSuperAdmin={true} actions={makeActions()} />);
    expect(screen.getByText(/no camp calendar configured/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /create.*waffles/i })).toBeInTheDocument();
  });

  it("hides edit controls for non-super-admins", () => {
    render(<CampCalendarPanel currentConfig={null} isSuperAdmin={false} actions={makeActions()} />);
    expect(screen.queryByRole("button", { name: /create/i })).not.toBeInTheDocument();
    expect(screen.getByText(/contact a super.?admin/i)).toBeInTheDocument();
  });
});

describe("CampCalendarPanel — state: configured", () => {
  it("shows the calendar name when already configured", () => {
    render(
      <CampCalendarPanel
        currentConfig={{ id: "cal-xyz", name: "Waffles & House" }}
        isSuperAdmin={true}
        actions={makeActions()}
      />,
    );
    expect(screen.getByText("Waffles & House")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /change/i })).toBeInTheDocument();
  });

  it("reveals the calendar selector when Change is clicked", async () => {
    render(
      <CampCalendarPanel
        currentConfig={{ id: "cal-xyz", name: "Waffles & House" }}
        isSuperAdmin={true}
        actions={makeActions()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /change/i }));
    await waitFor(() => expect(screen.getByRole("combobox")).toBeInTheDocument());
  });
});

describe("CampCalendarPanel — state: saving", () => {
  it("disables the Save button while saving", async () => {
    let resolve!: (v: unknown) => void;
    const slow = new Promise((r) => { resolve = r; });
    const actions = makeActions({ saveCampCalendar: vi.fn().mockReturnValue(slow) });

    render(<CampCalendarPanel currentConfig={null} isSuperAdmin={true} actions={actions} />);

    // Open the selector
    fireEvent.click(screen.getByRole("button", { name: /select existing/i }));
    await waitFor(() => screen.getByRole("combobox"));
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    expect(screen.getByRole("button", { name: /saving/i })).toBeDisabled();
    resolve({ success: true, data: undefined });
  });
});
```

**Step 2: Run tests to verify they fail**

```bash
pnpm test -- camp-calendar-panel.test
```

Expected: FAIL — module not found.

**Step 3: Implement the component**

```typescript
// src/app/(portal)/admin/settings/integrations/camp-calendar-panel.tsx
"use client";

import { useEffect, useState } from "react";
import { CalendarCheck, ExternalLink, Loader2, PlusCircle } from "lucide-react";
import { logError } from "@/lib/errors/logger";
import type { CampCalendarConfig } from "./camp-calendar-actions";
import type { GoogleCalendar } from "@/lib/google/calendar";

export interface CampCalendarPanelActions {
  getWritableCalendars: () => Promise<{ success: true; data: GoogleCalendar[] } | { success: false; error: string }>;
  saveCampCalendar: (id: string, name: string) => Promise<{ success: true; data: undefined } | { success: false; error: string }>;
  createAndSaveCampCalendar: () => Promise<{ success: true; data: CampCalendarConfig } | { success: false; error: string }>;
}

interface Props {
  currentConfig: CampCalendarConfig | null;
  isSuperAdmin: boolean;
  actions: CampCalendarPanelActions;
}

export function CampCalendarPanel({ currentConfig, isSuperAdmin, actions }: Props) {
  const [config, setConfig] = useState(currentConfig);
  const [showSelector, setShowSelector] = useState(false);
  const [calendars, setCalendars] = useState<GoogleCalendar[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (showSelector && calendars.length === 0) {
      actions.getWritableCalendars().then((result) => {
        if (result.success) {
          setCalendars(result.data);
          setSelectedId(result.data[0]?.id ?? "");
        }
      });
    }
  }, [showSelector, calendars.length, actions]);

  async function handleSave() {
    const cal = calendars.find((c) => c.id === selectedId);
    if (!cal) return;
    setSaving(true);
    setError(null);
    const result = await actions.saveCampCalendar(cal.id, cal.summary);
    setSaving(false);
    if (result.success) {
      setConfig({ id: cal.id, name: cal.summary });
      setShowSelector(false);
    } else {
      setError(result.error);
      logError(result.error, { action: "saveCampCalendar" });
    }
  }

  async function handleCreate() {
    setCreating(true);
    setError(null);
    const result = await actions.createAndSaveCampCalendar();
    setCreating(false);
    if (result.success) {
      setConfig(result.data);
    } else {
      setError(result.error);
      logError(result.error, { action: "createAndSaveCampCalendar" });
    }
  }

  const calendarUrl = config
    ? `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(config.id)}`
    : null;

  return (
    <div className="card border border-base-300 bg-base-100">
      <div className="card-body gap-4">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-semibold text-base-content">Camp Calendar</h3>
            <p className="mt-0.5 text-base-content/70 text-sm">
              The shared Google Calendar for all camp events. Used by the Calendar page.
            </p>
          </div>
          {config && (
            <span className="badge badge-success gap-1">
              <CalendarCheck className="h-3 w-3" />
              Configured
            </span>
          )}
        </div>

        {error && (
          <div role="alert" className="alert alert-error py-2 text-sm">
            {error}
          </div>
        )}

        {config && !showSelector && (
          <div className="flex items-center justify-between rounded-lg bg-base-200 px-3 py-2">
            <div className="flex items-center gap-2">
              <CalendarCheck className="h-4 w-4 text-success" />
              <span className="font-medium text-sm">{config.name}</span>
            </div>
            <div className="flex items-center gap-2">
              {calendarUrl && (
                <a href={calendarUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-xs">
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {isSuperAdmin && (
                <button type="button" className="btn btn-ghost btn-xs" onClick={() => setShowSelector(true)}>
                  Change
                </button>
              )}
            </div>
          </div>
        )}

        {!isSuperAdmin && !config && (
          <p className="text-base-content/60 text-sm italic">Contact a super-admin to configure the camp calendar.</p>
        )}

        {isSuperAdmin && (!config || showSelector) && (
          <div className="space-y-3">
            {!showSelector && (
              <button
                type="button"
                className="btn btn-outline btn-sm w-full"
                onClick={() => setShowSelector(true)}
              >
                Select existing calendar
              </button>
            )}

            {showSelector && (
              <div className="space-y-2">
                {calendars.length === 0 ? (
                  <div className="flex items-center gap-2 text-sm text-base-content/60">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading calendars…
                  </div>
                ) : (
                  <>
                    <fieldset className="fieldset">
                      <legend className="fieldset-legend text-base-content text-sm">Select calendar</legend>
                      <select
                        className="select select-bordered w-full"
                        value={selectedId}
                        onChange={(e) => setSelectedId(e.target.value)}
                      >
                        {calendars.map((cal) => (
                          <option key={cal.id} value={cal.id}>
                            {cal.summary}
                            {cal.primary ? " (Primary)" : ""}
                          </option>
                        ))}
                      </select>
                    </fieldset>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handleSave}
                        disabled={saving || !selectedId}
                      >
                        {saving ? (
                          <>
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Saving…
                          </>
                        ) : (
                          "Save"
                        )}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setShowSelector(false)}
                        disabled={saving}
                      >
                        Cancel
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="divider text-xs text-base-content/40">or</div>

            <button
              type="button"
              className="btn btn-outline btn-sm w-full"
              onClick={handleCreate}
              disabled={creating}
            >
              {creating ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Creating…
                </>
              ) : (
                <>
                  <PlusCircle className="h-4 w-4" />
                  Create new &quot;Waffles &amp; House&quot; calendar
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
```

**Step 4: Run tests to verify they pass**

```bash
pnpm test -- camp-calendar-panel.test
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/app/\(portal\)/admin/settings/integrations/camp-calendar-panel.tsx \
        src/app/\(portal\)/admin/settings/integrations/camp-calendar-panel.test.tsx
git commit -m "feat(integrations): add CampCalendarPanel component with state-based tests"
```

---

## Task 7: Wire into Integrations Settings Page

**Files:**
- Modify: `src/app/(portal)/admin/settings/integrations/page.tsx`

**Step 1: Update the page**

The page already checks `profile.role`. Pass `isSuperAdmin` and the current config to the panel.

Add to imports at top:
```typescript
import { getCampCalendarConfig, getWritableCalendars, saveCampCalendar, createAndSaveCampCalendar } from "./camp-calendar-actions";
import { CampCalendarPanel } from "./camp-calendar-panel";
```

Add data fetching after the existing `grantedScopes` fetch (only when Google Calendar is connected):
```typescript
const isCalendarConnected = GOOGLE_CALENDAR_SCOPES.every((s) => grantedScopes.includes(s));
const campCalendarConfig = isCalendarConnected ? await getCampCalendarConfig() : null;
const isSuperAdmin = profile.role === "super_admin";
```

Add a new section below the Google Services section in the JSX:
```tsx
{isCalendarConnected && (
  <section className="space-y-4">
    <div>
      <h2 className="font-semibold text-base-content text-lg">Camp Calendar</h2>
      <p className="mt-1 text-base-content/70 text-sm">
        Designate a shared Google Calendar for camp events. All admins will see this calendar on the Calendar page.
      </p>
    </div>
    <CampCalendarPanel
      currentConfig={campCalendarConfig}
      isSuperAdmin={isSuperAdmin}
      actions={{ getWritableCalendars, saveCampCalendar, createAndSaveCampCalendar }}
    />
  </section>
)}
```

Also add to imports at top:
```typescript
import { GOOGLE_CALENDAR_SCOPES } from "@/lib/google/constants";
```

**Step 2: Verify no TS errors**

```bash
npx tsc --noEmit
```

**Step 3: Commit**

```bash
git add src/app/\(portal\)/admin/settings/integrations/page.tsx
git commit -m "feat(integrations): add Camp Calendar panel to integrations settings"
```

---

## Task 8: Lock Calendar Page to Camp Calendar

**Files:**
- Modify: `src/app/(portal)/admin/calendar/page.tsx`

**Step 1: Update the page**

Replace the current calendar selection logic. The page currently does:
```typescript
const selectedCalId = params.cal ?? calendars.find((c) => c.primary)?.id ?? calendars[0]?.id;
```

Replace the entire block from `const accessToken = ...` down to the end of the `if (!connected)` branch with:

```typescript
const accessToken = await getValidGoogleAccessToken(serviceClient, user.id);

// Read org-wide camp calendar config
const campCalendar = await getCampCalendarConfig();

// If no camp calendar is configured, show a prompt
if (!campCalendar) {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Calendar className="h-6 w-6 text-primary" />
          Calendar
        </h1>
        <p className="mt-1 text-base-content/60">Manage camp events on Google Calendar</p>
      </div>
      <div className="rounded-lg border py-12 text-center">
        <Calendar className="mx-auto mb-4 h-12 w-12 text-base-content/30" />
        <p className="text-base-content/60">No camp calendar has been configured yet.</p>
        <Link href="/admin/settings/integrations" className="btn btn-primary btn-sm mt-4">
          <Settings className="h-4 w-4" />
          Configure in Integrations
        </Link>
      </div>
    </div>
  );
}

const selectedCalId = campCalendar.id;
```

Also add at the top of the file:
```typescript
import { getCampCalendarConfig } from "../settings/integrations/camp-calendar-actions";
```

Remove the `searchParams` prop and its usage (`params.cal`) — it is no longer needed.

Remove the `{calendars.length > 1 && (...)}` calendar selector block from the JSX entirely.

Update the heading to show the calendar name:
```tsx
<p className="mt-1 text-base-content/60">
  {campCalendar.name} · <Link href="/admin/settings/integrations" className="text-primary hover:underline">Change</Link>
</p>
```

**Step 2: Verify no TS errors**

```bash
npx tsc --noEmit
```

**Step 3: Commit**

```bash
git add src/app/\(portal\)/admin/calendar/page.tsx
git commit -m "feat(calendar): lock page to configured camp calendar"
```

---

## Task 9: Full Test Run

**Step 1: Run all tests**

```bash
pnpm test
```

Expected: all tests pass.

**Step 2: Lint**

```bash
npx biome check
```

Fix any issues with:
```bash
npx biome check --write
```

**Step 3: Final commit if any lint fixes**

```bash
git add -A
git commit -m "chore: fix lint issues"
```
