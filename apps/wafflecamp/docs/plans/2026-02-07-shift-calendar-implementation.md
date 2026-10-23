# Shift Calendar Improvements — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Improve the admin shift calendar with pod/shelter-aware batch assignment, quota tracking, and UX polish.

**Architecture:** Two-tab layout (Calendar + Roster). Calendar tab gets UX fixes (week start, today indicator, mobile, stale data). Roster tab is a new component showing members grouped by Pod → Shelter with shift quota badges and multi-select for batch assignment. A new `fetchRosterWithQuotas` server action provides the grouped data. The existing `assignUserToShift` action is reused for batch assignment via a client-side loop.

**Tech Stack:** Next.js 16, React 19, Supabase, DaisyUI, date-fns, Vitest

---

### Task 1: Calendar Polish — Week Start & Today Indicator

**Files:**
- Modify: `src/components/admin/shift-calendar.tsx:74` (week start already Sunday — verify)
- Modify: `src/components/admin/shift-calendar-grid.tsx:111-116` (change weekStartsOn from 1 to 0)
- Modify: `src/components/admin/shift-calendar.tsx:116` (add today highlight)
- Modify: `src/components/admin/shift-calendar-grid.tsx:167` (add today highlight)

**Step 1: Fix grid view week start**

In `src/components/admin/shift-calendar-grid.tsx`, change line 113:
```tsx
// Before:
return startOfWeek(eventStart, { weekStartsOn: 1 });
// After:
return startOfWeek(eventStart, { weekStartsOn: 0 });
```

And line 115:
```tsx
// Before:
return startOfWeek(new Date(), { weekStartsOn: 1 });
// After:
return startOfWeek(new Date(), { weekStartsOn: 0 });
```

**Step 2: Add today indicator to card view**

In `src/components/admin/shift-calendar.tsx`, add `isToday` import from `date-fns` (alongside existing imports on line 5). Then on line 116, add a conditional class to the day column:
```tsx
<div
  key={day.toISOString()}
  className={`card min-h-[200px] border bg-base-100 ${
    isToday(day) ? "border-primary ring-2 ring-primary" : "border-base-300"
  }`}
>
```

**Step 3: Add today indicator to grid view**

In `src/components/admin/shift-calendar-grid.tsx`, add `isToday` import from `date-fns`. On line 167, add a conditional class to the column header `<th>`:
```tsx
<th
  key={day.toISOString()}
  className={`min-w-[100px] text-center ${isToday(day) ? "bg-primary/10" : ""}`}
>
```

And on line 198, add the same background to the data cells:
```tsx
<td key={day.toISOString()} className={`p-1 ${isToday(day) ? "bg-primary/5" : ""}`}>
```

**Step 4: Verify it builds**

Run: `pnpm run build`
Expected: No TypeScript errors.

**Step 5: Commit**

```bash
git add src/components/admin/shift-calendar.tsx src/components/admin/shift-calendar-grid.tsx
git commit -m "fix(shifts): standardize week start to Sunday, add today indicator"
```

---

### Task 2: Calendar Polish — Formatted Dates & Mobile Responsive

**Files:**
- Modify: `src/components/admin/shift-detail-modal.tsx:177-179` (format date)
- Modify: `src/components/admin/shift-calendar.tsx:111` (responsive grid)

**Step 1: Format date in detail modal**

In `src/components/admin/shift-detail-modal.tsx`, add `format, parseISO` imports from `date-fns` at the top. Then change line 178:
```tsx
// Before:
{shift.shift_date} • {shift.start_time?.slice(0, 5)} - {shift.end_time?.slice(0, 5)}
// After:
{format(parseISO(shift.shift_date), "EEEE, MMMM d")} • {shift.start_time?.slice(0, 5)} - {shift.end_time?.slice(0, 5)}
```

Also update the delete confirmation dialog at line 348:
```tsx
// Before:
<strong>{shift.shift_date}</strong>?
// After:
<strong>{format(parseISO(shift.shift_date), "EEEE, MMMM d")}</strong>?
```

**Step 2: Make card view responsive**

In `src/components/admin/shift-calendar.tsx`, change line 111:
```tsx
// Before:
<div className="grid grid-cols-7 gap-2">
// After:
<div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
```

**Step 3: Verify it builds**

Run: `pnpm run build`
Expected: No TypeScript errors.

**Step 4: Commit**

```bash
git add src/components/admin/shift-detail-modal.tsx src/components/admin/shift-calendar.tsx
git commit -m "fix(shifts): format dates in modal, make card view responsive"
```

---

### Task 3: Calendar Polish — Stale Data Fix & Action Buttons

**Files:**
- Modify: `src/components/admin/shift-calendar-with-modal.tsx:84-165` (add router.refresh)
- Modify: `src/app/(portal)/admin/shifts/page.tsx:113-134` (responsive action buttons)

**Step 1: Add router.refresh after mutations**

In `src/components/admin/shift-calendar-with-modal.tsx`, add `useRouter` import from `next/navigation`. Add at the top of the component function:
```tsx
const router = useRouter();
```

Then update `handleRemoveSignup` (line 102) — after the `if (result.success)` block, add:
```tsx
router.refresh();
```

Update `handleAssignMember` (line 120) — after the `await onAssignMember(...)` call:
```tsx
if (!result.error) {
  router.refresh();
}
```

Update `handleUpdateRole` (line 129) — after the `if (result.success)` block:
```tsx
router.refresh();
```

Update `handleToggleSelfService` (line 147) — after the `if (result.success)` block:
```tsx
router.refresh();
```

**Step 2: Responsive action buttons**

In `src/app/(portal)/admin/shifts/page.tsx`, replace the action buttons div (lines 113-134) with a responsive layout. On desktop show all buttons; on mobile collapse to a dropdown:
```tsx
{/* Desktop action buttons */}
<div className="hidden flex-wrap gap-2 md:flex">
  <PublishShiftsButton onPublish={publishShiftAssignments} />
  <ExportShiftsButton shifts={transformedShifts} />
  <BulkEditShiftsDialog
    eventStartDate={eventStartDate ?? undefined}
    eventEndDate={eventEndDate ?? undefined}
    onClearDay={clearShiftsForDate}
    onCopyDay={copyShiftDay}
  />
  <BulkCreateShiftsDialog
    shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
    eventStartDate={eventStartDate ?? undefined}
    eventEndDate={eventEndDate ?? undefined}
    onBulkCreate={bulkCreateShifts}
  />
  <CreateShiftDialog
    shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
    eventStartDate={eventStartDate ?? undefined}
    eventEndDate={eventEndDate ?? undefined}
    actions={shiftDialogActions}
  />
</div>

{/* Mobile dropdown */}
<div className="dropdown dropdown-end md:hidden">
  <div tabIndex={0} role="button" className="btn btn-outline btn-sm">
    Actions
  </div>
  <div tabIndex={0} className="dropdown-content z-10 mt-1 flex flex-col gap-1 rounded-box bg-base-100 p-2 shadow">
    <PublishShiftsButton onPublish={publishShiftAssignments} />
    <ExportShiftsButton shifts={transformedShifts} />
    <BulkEditShiftsDialog
      eventStartDate={eventStartDate ?? undefined}
      eventEndDate={eventEndDate ?? undefined}
      onClearDay={clearShiftsForDate}
      onCopyDay={copyShiftDay}
    />
    <BulkCreateShiftsDialog
      shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
      eventStartDate={eventStartDate ?? undefined}
      eventEndDate={eventEndDate ?? undefined}
      onBulkCreate={bulkCreateShifts}
    />
    <CreateShiftDialog
      shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
      eventStartDate={eventStartDate ?? undefined}
      eventEndDate={eventEndDate ?? undefined}
      actions={shiftDialogActions}
    />
  </div>
</div>
```

**Step 3: Verify it builds**

Run: `pnpm run build`
Expected: No TypeScript errors.

**Step 4: Commit**

```bash
git add src/components/admin/shift-calendar-with-modal.tsx src/app/\(portal\)/admin/shifts/page.tsx
git commit -m "fix(shifts): refresh data after mutations, responsive action buttons"
```

---

### Task 4: fetchRosterWithQuotas Server Action

**Files:**
- Modify: `src/app/(portal)/admin/shifts/actions.ts` (add new action)
- Test: `src/app/(portal)/admin/shifts/actions.test.ts` (add tests)

**Step 1: Write the failing test**

Add to `src/app/(portal)/admin/shifts/actions.test.ts`:
```ts
describe("fetchRosterWithQuotas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns members grouped by pod and shelter with quota status", async () => {
    const year = new Date().getFullYear();

    // Mock: profiles with shelter + pod data and shift signups
    const mockData = [
      {
        id: "user-1",
        name: "Alice",
        arrival_date: "2025-08-25",
        departure_date: "2025-09-01",
        shelter_assignment: {
          shelter: {
            id: "shelter-1",
            name: "RV Paradise",
            pod: { id: "pod-1", name: "The Neighborhood" },
          },
        },
        shift_signups: [
          { status: "confirmed", shift: { year, shift_type: { name: "Waffle Service" } } },
        ],
      },
      {
        id: "user-2",
        name: "Bob",
        arrival_date: "2025-08-26",
        departure_date: "2025-09-01",
        shelter_assignment: {
          shelter: {
            id: "shelter-1",
            name: "RV Paradise",
            pod: { id: "pod-1", name: "The Neighborhood" },
          },
        },
        shift_signups: [],
      },
      {
        id: "user-3",
        name: "Carol",
        arrival_date: "2025-08-25",
        departure_date: "2025-09-01",
        shelter_assignment: null,
        shift_signups: [],
      },
    ];

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(() => Promise.resolve({ data: mockData, error: null })),
          })),
        })),
      })),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas();

    expect(result.error).toBeUndefined();
    expect(result.roster).toBeDefined();

    // Should have one pod group and one "no pod" group
    const pods = result.roster!;
    const namedPod = pods.find((p) => p.podName === "The Neighborhood");
    const noPod = pods.find((p) => p.podId === null);

    expect(namedPod).toBeDefined();
    expect(namedPod!.shelters).toHaveLength(1);
    expect(namedPod!.shelters[0].members).toHaveLength(2);

    expect(noPod).toBeDefined();
    // Carol has no shelter assignment → goes to "No Pod / No Shelter"
    const noShelterMembers = noPod!.shelters.find((s) => s.shelterId === null);
    expect(noShelterMembers?.members).toHaveLength(1);
    expect(noShelterMembers?.members[0].name).toBe("Carol");

    // Alice has 1 waffle signup → incomplete (needs dinner)
    const alice = namedPod!.shelters[0].members.find((m) => m.name === "Alice");
    expect(alice?.quota.waffleComplete).toBe(true);
    expect(alice?.quota.dinnerComplete).toBe(false);

    // Bob has no signups → none
    const bob = namedPod!.shelters[0].members.find((m) => m.name === "Bob");
    expect(bob?.quota.status).toBe("none");
  });

  it("returns error when query fails", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(() => Promise.resolve({ data: null, error: { message: "DB error" } })),
          })),
        })),
      })),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas();

    expect(result).toEqual({ error: "DB error" });
  });
});
```

**Step 2: Run the test to verify it fails**

Run: `pnpm test src/app/\(portal\)/admin/shifts/actions.test.ts -- --grep "fetchRosterWithQuotas"`
Expected: FAIL — `fetchRosterWithQuotas` is not exported.

**Step 3: Write the implementation**

Add to `src/app/(portal)/admin/shifts/actions.ts`:

```ts
// Types for the roster view
export interface RosterMember {
  id: string;
  name: string;
  arrival_date: string | null;
  departure_date: string | null;
  quota: {
    waffleComplete: boolean;
    dinnerComplete: boolean;
    status: "complete" | "incomplete" | "none";
    waffleCount: number;
    dinnerCount: number;
  };
}

export interface RosterShelter {
  shelterId: string | null;
  shelterName: string | null;
  members: RosterMember[];
}

export interface RosterPod {
  podId: string | null;
  podName: string | null;
  shelters: RosterShelter[];
}

/**
 * Fetches all active members grouped by pod → shelter with shift quota status.
 * Used by the Roster tab for batch shift assignment.
 */
export async function fetchRosterWithQuotas(): Promise<{ roster?: RosterPod[]; error?: string }> {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Fetch members with their shelter/pod assignments and shift signups for the current year
  const { data: members, error } = await supabase
    .from("profiles")
    .select(`
      id,
      name,
      arrival_date,
      departure_date,
      shelter_assignment:shelter_assignments(
        shelter:shelters!shelter_id(
          id,
          name,
          pod:pods!pod_id(id, name)
        )
      ),
      shift_signups(
        status,
        shift:shifts!inner(
          year,
          shift_type:shift_types(name)
        )
      )
    `)
    .eq("status", "active")
    .in("role", ["member", "admin", "super_admin"]);

  if (error) return { error: error.message };

  // Build the pod → shelter → member hierarchy
  const podMap = new Map<string | null, {
    podName: string | null;
    shelterMap: Map<string | null, { shelterName: string | null; members: RosterMember[] }>;
  }>();

  for (const member of members || []) {
    // Extract shelter/pod from the first shelter assignment (members typically have one)
    const assignment = Array.isArray(member.shelter_assignment)
      ? member.shelter_assignment[0]
      : member.shelter_assignment;
    const shelter = assignment?.shelter as { id: string; name: string; pod: { id: string; name: string } | null } | null;
    const pod = shelter?.pod ?? null;

    const podId = pod?.id ?? null;
    const podName = pod?.name ?? null;
    const shelterId = shelter?.id ?? null;
    const shelterName = shelter?.name ?? null;

    // Calculate quota from this year's confirmed signups
    const yearSignups = (member.shift_signups || [])
      .filter((s: { status: string; shift: { year: number; shift_type: { name: string } | null } }) =>
        s.status === "confirmed" && s.shift?.year === year
      )
      .map((s: { shift: { shift_type: { name: string } | null } }) => ({
        shift_type_name: s.shift?.shift_type?.name || "",
        status: "confirmed",
      }));

    const quota = getMemberShiftQuotaStatus(yearSignups);

    const rosterMember: RosterMember = {
      id: member.id,
      name: member.name || "Unknown",
      arrival_date: member.arrival_date,
      departure_date: member.departure_date,
      quota,
    };

    // Insert into hierarchy
    if (!podMap.has(podId)) {
      podMap.set(podId, { podName, shelterMap: new Map() });
    }
    const podEntry = podMap.get(podId)!;
    if (!podEntry.shelterMap.has(shelterId)) {
      podEntry.shelterMap.set(shelterId, { shelterName, members: [] });
    }
    podEntry.shelterMap.get(shelterId)!.members.push(rosterMember);
  }

  // Convert maps to arrays, named pods first, null pod last
  const roster: RosterPod[] = [];
  const entries = [...podMap.entries()].sort((a, b) => {
    if (a[0] === null) return 1;
    if (b[0] === null) return -1;
    return (a[1].podName || "").localeCompare(b[1].podName || "");
  });

  for (const [podId, { podName, shelterMap }] of entries) {
    const shelters: RosterShelter[] = [...shelterMap.entries()]
      .sort((a, b) => {
        if (a[0] === null) return 1;
        if (b[0] === null) return -1;
        return (a[1].shelterName || "").localeCompare(b[1].shelterName || "");
      })
      .map(([sId, s]) => ({
        shelterId: sId,
        shelterName: s.shelterName,
        members: s.members.sort((a, b) => a.name.localeCompare(b.name)),
      }));

    roster.push({ podId, podName, shelters });
  }

  return { roster };
}
```

Also add the `getMemberShiftQuotaStatus` import at the top of the file:
```ts
import { getMemberShiftQuotaStatus, validateShiftAssignment } from "./utils";
```

(Replace the existing `import { validateShiftAssignment } from "./utils"` on line 10.)

**Step 4: Run the test to verify it passes**

Run: `pnpm test src/app/\(portal\)/admin/shifts/actions.test.ts -- --grep "fetchRosterWithQuotas"`
Expected: PASS

**Step 5: Commit**

```bash
git add src/app/\(portal\)/admin/shifts/actions.ts src/app/\(portal\)/admin/shifts/actions.test.ts
git commit -m "feat(shifts): add fetchRosterWithQuotas action with pod/shelter grouping"
```

---

### Task 5: Roster Tab Component

**Files:**
- Create: `src/components/admin/shift-roster-tab.tsx`

**Step 1: Create the Roster Tab component**

Create `src/components/admin/shift-roster-tab.tsx`:

```tsx
"use client";

import { useCallback, useEffect, useState } from "react";

import { CheckSquare, RefreshCw, Square, UserPlus, Users } from "lucide-react";

import type { RosterMember, RosterPod } from "@/app/(portal)/admin/shifts/actions";

type QuotaFilter = "all" | "needs_waffle" | "needs_dinner" | "unassigned";

interface ShiftRosterTabProps {
  fetchRoster: () => Promise<{ roster?: RosterPod[]; error?: string }>;
  onAssignSelected: (memberIds: string[]) => void;
}

function QuotaBadge({ quota }: { quota: RosterMember["quota"] }) {
  return (
    <div className="flex gap-1">
      <span
        className={`badge badge-sm ${quota.waffleComplete ? "badge-success" : "badge-error"}`}
        title={quota.waffleComplete ? "Waffle shift done" : "Needs waffle shift"}
      >
        {quota.waffleComplete ? "W ✓" : "W ✗"}
      </span>
      <span
        className={`badge badge-sm ${quota.dinnerComplete ? "badge-success" : "badge-error"}`}
        title={quota.dinnerComplete ? "Dinner shift done" : "Needs dinner shift"}
      >
        {quota.dinnerComplete ? "D ✓" : "D ✗"}
      </span>
    </div>
  );
}

export function ShiftRosterTab({ fetchRoster, onAssignSelected }: ShiftRosterTabProps) {
  const [roster, setRoster] = useState<RosterPod[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<QuotaFilter>("all");

  const loadRoster = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const result = await fetchRoster();
    setIsLoading(false);

    if (result.error) {
      setError(result.error);
    } else if (result.roster) {
      setRoster(result.roster);
    }
  }, [fetchRoster]);

  useEffect(() => {
    loadRoster();
  }, [loadRoster]);

  // Filter members based on quota status
  function matchesFilter(member: RosterMember): boolean {
    switch (filter) {
      case "needs_waffle":
        return !member.quota.waffleComplete;
      case "needs_dinner":
        return !member.quota.dinnerComplete;
      case "unassigned":
        return member.quota.status === "none";
      default:
        return true;
    }
  }

  // Toggle individual member
  function toggleMember(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  // Toggle all members in a shelter
  function toggleShelter(members: RosterMember[]) {
    const filtered = members.filter(matchesFilter);
    const allSelected = filtered.every((m) => selectedIds.has(m.id));

    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const m of filtered) {
        if (allSelected) {
          next.delete(m.id);
        } else {
          next.add(m.id);
        }
      }
      return next;
    });
  }

  // Toggle all members in a pod
  function togglePod(pod: RosterPod) {
    const allMembers = pod.shelters.flatMap((s) => s.members).filter(matchesFilter);
    const allSelected = allMembers.every((m) => selectedIds.has(m.id));

    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const m of allMembers) {
        if (allSelected) {
          next.delete(m.id);
        } else {
          next.add(m.id);
        }
      }
      return next;
    });
  }

  // Get total visible member count
  const totalVisible = roster
    .flatMap((p) => p.shelters.flatMap((s) => s.members))
    .filter(matchesFilter).length;

  if (isLoading) {
    return (
      <div className="flex justify-center py-12">
        <span className="loading loading-spinner loading-lg" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="alert alert-error">
        <span>{error}</span>
        <button type="button" className="btn btn-sm" onClick={loadRoster}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <div className="flex items-center justify-between">
        <div className="join">
          {(
            [
              { value: "all", label: "All" },
              { value: "needs_waffle", label: "Needs Waffle" },
              { value: "needs_dinner", label: "Needs Dinner" },
              { value: "unassigned", label: "Unassigned" },
            ] as const
          ).map((f) => (
            <button
              key={f.value}
              type="button"
              className={`btn btn-sm join-item ${filter === f.value ? "btn-active" : ""}`}
              onClick={() => setFilter(f.value)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-base-content/60 text-sm">{totalVisible} members</span>
          <button type="button" className="btn btn-ghost btn-sm btn-square" onClick={loadRoster} title="Refresh">
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Pod/Shelter groups */}
      {roster.map((pod) => {
        const podMembers = pod.shelters.flatMap((s) => s.members).filter(matchesFilter);
        if (podMembers.length === 0) return null;

        const allPodSelected = podMembers.every((m) => selectedIds.has(m.id));

        return (
          <div key={pod.podId ?? "no-pod"} className="card bg-base-100 shadow">
            <div className="card-body p-4">
              {/* Pod header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => togglePod(pod)}
                    className="btn btn-ghost btn-xs btn-square"
                    title={allPodSelected ? "Deselect all in pod" : "Select all in pod"}
                  >
                    {allPodSelected ? (
                      <CheckSquare className="h-4 w-4 text-primary" />
                    ) : (
                      <Square className="h-4 w-4" />
                    )}
                  </button>
                  <h3 className="font-semibold">
                    {pod.podName ?? "No Pod Assigned"}
                  </h3>
                  <span className="badge badge-ghost badge-sm">{podMembers.length}</span>
                </div>
              </div>

              {/* Shelters within pod */}
              <div className="mt-2 space-y-3">
                {pod.shelters.map((shelter) => {
                  const filteredMembers = shelter.members.filter(matchesFilter);
                  if (filteredMembers.length === 0) return null;

                  const allShelterSelected = filteredMembers.every((m) => selectedIds.has(m.id));

                  return (
                    <div key={shelter.shelterId ?? "no-shelter"} className="ml-4">
                      {/* Shelter header */}
                      <div className="mb-1 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleShelter(shelter.members)}
                          className="btn btn-ghost btn-xs btn-square"
                          title={allShelterSelected ? "Deselect shelter" : "Select shelter"}
                        >
                          {allShelterSelected ? (
                            <CheckSquare className="h-3 w-3 text-primary" />
                          ) : (
                            <Square className="h-3 w-3" />
                          )}
                        </button>
                        <Users className="h-3 w-3 text-base-content/40" />
                        <span className="font-medium text-sm">
                          {shelter.shelterName ?? "No Shelter"}
                        </span>
                        <span className="text-base-content/40 text-xs">({filteredMembers.length})</span>
                      </div>

                      {/* Members */}
                      <ul className="ml-6 space-y-1">
                        {filteredMembers.map((member) => (
                          <li key={member.id} className="flex items-center gap-3 rounded px-2 py-1 hover:bg-base-200">
                            <input
                              type="checkbox"
                              className="checkbox checkbox-sm checkbox-primary"
                              checked={selectedIds.has(member.id)}
                              onChange={() => toggleMember(member.id)}
                            />
                            <span className="flex-1 text-sm">{member.name}</span>
                            <QuotaBadge quota={member.quota} />
                            {member.arrival_date && member.departure_date && (
                              <span className="text-base-content/40 text-xs">
                                {member.arrival_date} → {member.departure_date}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}

      {/* Sticky action bar */}
      {selectedIds.size > 0 && (
        <div className="sticky bottom-4 z-20 flex items-center justify-between rounded-lg bg-primary p-3 text-primary-content shadow-lg">
          <span className="font-medium">{selectedIds.size} member{selectedIds.size !== 1 ? "s" : ""} selected</span>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setSelectedIds(new Set())}
            >
              Clear
            </button>
            <button
              type="button"
              className="btn btn-sm bg-primary-content text-primary"
              onClick={() => onAssignSelected(Array.from(selectedIds))}
            >
              <UserPlus className="h-4 w-4" />
              Assign to Shift
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
```

**Step 2: Verify it builds**

Run: `pnpm run build`
Expected: No TypeScript errors (component is created but not wired to a page yet).

**Step 3: Commit**

```bash
git add src/components/admin/shift-roster-tab.tsx
git commit -m "feat(shifts): add Roster tab component with pod/shelter grouping"
```

---

### Task 6: Batch Assign Modal

**Files:**
- Create: `src/components/admin/batch-assign-modal.tsx`

**Step 1: Create the Batch Assign Modal**

Create `src/components/admin/batch-assign-modal.tsx`:

```tsx
"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { AlertTriangle, CheckCircle, UserPlus } from "lucide-react";

import { getShiftCoverageStatus } from "@/app/(portal)/admin/shifts/utils";

interface Shift {
  id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  max_slots: number;
  shift_type_name: string;
  signups: { id: string }[];
}

interface BatchAssignModalProps {
  /** Member IDs to assign */
  memberIds: string[];
  /** All available shifts */
  shifts: Shift[];
  /** Assign a single member to a shift */
  onAssign: (
    shiftId: string,
    userId: string,
    adminUserId: string,
    options?: { forceAssign?: boolean },
  ) => Promise<{ error?: string; success?: boolean; conflictType?: string }>;
  /** Current admin user ID */
  currentUserId: string;
  /** Close the modal */
  onClose: () => void;
  /** Called after all assignments complete */
  onComplete: () => void;
}

interface AssignResult {
  memberId: string;
  success: boolean;
  error?: string;
}

export function BatchAssignModal({
  memberIds,
  shifts,
  onAssign,
  currentUserId,
  onClose,
  onComplete,
}: BatchAssignModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedShiftId, setSelectedShiftId] = useState<string | null>(null);
  const [isAssigning, setIsAssigning] = useState(false);
  const [results, setResults] = useState<AssignResult[] | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (memberIds.length > 0 && dialogRef.current && !dialogRef.current.open) {
      dialogRef.current.showModal();
      setSelectedShiftId(null);
      setResults(null);
    }
    if (memberIds.length === 0 && dialogRef.current?.open) {
      dialogRef.current.close();
    }
  }, [memberIds.length]);

  // Filter shifts to those with enough open slots
  const availableShifts = shifts.filter((s) => {
    const openSlots = s.max_slots - s.signups.length;
    return openSlots >= 1; // Show if at least 1 slot open
  });

  // Group available shifts by date
  const shiftsByDate = availableShifts.reduce(
    (acc, shift) => {
      if (!acc[shift.shift_date]) {
        acc[shift.shift_date] = [];
      }
      acc[shift.shift_date].push(shift);
      return acc;
    },
    {} as Record<string, Shift[]>,
  );

  async function handleAssignAll() {
    if (!selectedShiftId) return;

    setIsAssigning(true);
    const assignResults: AssignResult[] = [];

    startTransition(async () => {
      for (const memberId of memberIds) {
        const result = await onAssign(selectedShiftId, memberId, currentUserId, { forceAssign: false });

        assignResults.push({
          memberId,
          success: !!result.success,
          error: result.error,
        });
      }

      setResults(assignResults);
      setIsAssigning(false);
    });
  }

  function handleDone() {
    dialogRef.current?.close();
    onComplete();
    onClose();
  }

  function handleCancel() {
    dialogRef.current?.close();
    onClose();
  }

  const selectedShift = selectedShiftId ? shifts.find((s) => s.id === selectedShiftId) : null;
  const successCount = results?.filter((r) => r.success).length ?? 0;
  const failCount = results?.filter((r) => !r.success).length ?? 0;

  if (memberIds.length === 0) return null;

  return (
    <dialog ref={dialogRef} className="modal">
      <div className="modal-box max-w-lg">
        <h3 className="mb-2 font-bold text-lg">
          Assign {memberIds.length} Member{memberIds.length !== 1 ? "s" : ""} to Shift
        </h3>

        {/* Results view */}
        {results ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-lg bg-base-200 p-4">
              <CheckCircle className="h-6 w-6 text-success" />
              <div>
                <p className="font-medium">
                  Assigned {successCount} of {memberIds.length} member{memberIds.length !== 1 ? "s" : ""}
                </p>
                {failCount > 0 && (
                  <p className="text-warning text-sm">{failCount} skipped due to conflicts</p>
                )}
              </div>
            </div>

            {failCount > 0 && (
              <div className="space-y-1">
                <p className="font-medium text-sm">Skipped:</p>
                {results
                  .filter((r) => !r.success)
                  .map((r) => (
                    <div key={r.memberId} className="flex items-center gap-2 text-sm">
                      <AlertTriangle className="h-3 w-3 text-warning" />
                      <span className="text-base-content/60">{r.error}</span>
                    </div>
                  ))}
              </div>
            )}

            <div className="modal-action">
              <button type="button" className="btn btn-primary" onClick={handleDone}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Shift picker */}
            <p className="mb-4 text-base-content/60 text-sm">
              Select a shift to assign the selected members to:
            </p>

            <div className="max-h-64 space-y-4 overflow-y-auto">
              {Object.keys(shiftsByDate).length === 0 ? (
                <p className="py-8 text-center text-base-content/60">No shifts with open slots available</p>
              ) : (
                Object.entries(shiftsByDate)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([date, dateShifts]) => (
                    <div key={date}>
                      <p className="mb-1 font-medium text-base-content/60 text-xs">{date}</p>
                      <div className="space-y-1">
                        {dateShifts.map((shift) => {
                          const coverage = getShiftCoverageStatus(shift.signups.length, shift.max_slots);
                          const openSlots = shift.max_slots - shift.signups.length;
                          const isSelected = selectedShiftId === shift.id;
                          const hasEnoughSlots = openSlots >= memberIds.length;

                          return (
                            <button
                              key={shift.id}
                              type="button"
                              onClick={() => setSelectedShiftId(shift.id)}
                              className={`btn btn-sm btn-block justify-start gap-2 text-left ${
                                isSelected ? "btn-primary" : "btn-outline"
                              }`}
                            >
                              <span className="flex-1 truncate">
                                {shift.shift_type_name} ({shift.start_time.slice(0, 5)} - {shift.end_time.slice(0, 5)})
                              </span>
                              <span className={`badge badge-sm ${!hasEnoughSlots ? "badge-warning" : "badge-ghost"}`}>
                                {openSlots} open
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
              )}
            </div>

            {/* Warning if not enough slots */}
            {selectedShift && (selectedShift.max_slots - selectedShift.signups.length) < memberIds.length && (
              <div className="alert alert-warning mt-4">
                <AlertTriangle className="h-4 w-4" />
                <span className="text-sm">
                  This shift only has {selectedShift.max_slots - selectedShift.signups.length} open slot
                  {selectedShift.max_slots - selectedShift.signups.length !== 1 ? "s" : ""} but you selected{" "}
                  {memberIds.length} member{memberIds.length !== 1 ? "s" : ""}. Some may not be assigned.
                </span>
              </div>
            )}

            {/* Actions */}
            <div className="modal-action">
              <button type="button" className="btn" onClick={handleCancel} disabled={isAssigning}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary gap-1"
                onClick={handleAssignAll}
                disabled={!selectedShiftId || isAssigning || isPending}
              >
                {isAssigning ? (
                  <span className="loading loading-spinner loading-sm" />
                ) : (
                  <UserPlus className="h-4 w-4" />
                )}
                {isAssigning ? "Assigning..." : "Assign All"}
              </button>
            </div>
          </>
        )}
      </div>

      <form method="dialog" className="modal-backdrop">
        <button type="submit" onClick={handleCancel}>
          close
        </button>
      </form>
    </dialog>
  );
}
```

**Step 2: Verify it builds**

Run: `pnpm run build`
Expected: No TypeScript errors.

**Step 3: Commit**

```bash
git add src/components/admin/batch-assign-modal.tsx
git commit -m "feat(shifts): add batch assign modal for multi-member shift assignment"
```

---

### Task 7: Wire Tabs, Remove Sidebar

**Files:**
- Modify: `src/app/(portal)/admin/shifts/page.tsx` (add tabs, remove sidebar)
- Modify: `src/components/admin/shift-calendar-with-modal.tsx` (remove sidebar dependency)
- Delete: `src/components/admin/unassigned-members-sidebar.tsx`

**Step 1: Update the shifts page to use tabs**

Replace the contents of `src/app/(portal)/admin/shifts/page.tsx` with:

```tsx
import { BulkCreateShiftsDialog } from "@/components/admin/bulk-create-shifts-dialog";
import { BulkEditShiftsDialog } from "@/components/admin/bulk-edit-shifts-dialog";
import { CreateShiftDialog, type CreateShiftDialogActions } from "@/components/admin/create-shift-dialog";
import { ExportShiftsButton } from "@/components/admin/export-shifts-button";
import { PublishShiftsButton } from "@/components/admin/publish-shifts-button";
import { ShiftCalendarWithModal } from "@/components/admin/shift-calendar-with-modal";
import { ShiftPageTabs } from "@/components/admin/shift-page-tabs";
import { createClient } from "@/lib/supabase/server";

import {
  assignUserToShift,
  bulkCreateShifts,
  clearShiftsForDate,
  copyShiftDay,
  createShift,
  deleteShift,
  fetchRosterWithQuotas,
  getAvailableMembersForShift,
  publishShiftAssignments,
  removeShiftSignup,
  toggleShiftSelfService,
  updateSignupRole,
} from "./actions";

export default async function AdminShiftsPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: allImportantDates } = await supabase
    .from("important_dates")
    .select("date, title, category")
    .eq("year", year)
    .order("date", { ascending: true });

  const eventDates = allImportantDates?.filter((d) => d.category === "event") || [];
  const eventStartDate = eventDates?.[0]?.date || null;
  const eventEndDate = eventDates?.[eventDates.length - 1]?.date || null;

  const importantDates = (allImportantDates || []).map((d) => ({
    date: d.date,
    title: d.title,
    category: d.category,
  }));

  const { data: shiftTypes } = await supabase.from("shift_types").select("id, name, duration_hours").order("name");

  const { data: shifts } = await supabase
    .from("shifts")
    .select(`
      id,
      shift_date,
      start_time,
      end_time,
      max_slots,
      notes,
      self_service_open,
      shift_type:shift_types(name),
      shift_signups(
        id,
        status,
        role,
        force_assigned,
        profile:profiles!shift_signups_user_id_fkey(name, dietary_restrictions)
      )
    `)
    .eq("year", year)
    .order("shift_date", { ascending: true });

  const transformedShifts =
    shifts?.map((s) => ({
      id: s.id,
      shift_date: s.shift_date,
      start_time: s.start_time ?? "09:00",
      end_time: s.end_time ?? "11:00",
      max_slots: s.max_slots ?? 2,
      notes: s.notes ?? undefined,
      self_service_open: s.self_service_open ?? false,
      shift_type_name: s.shift_type?.name || "Unknown",
      signups: s.shift_signups.map((su) => ({
        id: su.id,
        member_name: su.profile?.name || "Unknown",
        status: su.status ?? "signed_up",
        role: su.role ?? "volunteer",
        force_assigned: su.force_assigned ?? false,
        dietary_restrictions: su.profile?.dietary_restrictions ?? null,
      })),
    })) || [];

  const shiftDialogActions: CreateShiftDialogActions = {
    create: createShift,
  };

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center justify-between">
        <h1 className="font-bold text-2xl">Shift Calendar</h1>

        {/* Desktop action buttons */}
        <div className="hidden flex-wrap gap-2 md:flex">
          <PublishShiftsButton onPublish={publishShiftAssignments} />
          <ExportShiftsButton shifts={transformedShifts} />
          <BulkEditShiftsDialog
            eventStartDate={eventStartDate ?? undefined}
            eventEndDate={eventEndDate ?? undefined}
            onClearDay={clearShiftsForDate}
            onCopyDay={copyShiftDay}
          />
          <BulkCreateShiftsDialog
            shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
            eventStartDate={eventStartDate ?? undefined}
            eventEndDate={eventEndDate ?? undefined}
            onBulkCreate={bulkCreateShifts}
          />
          <CreateShiftDialog
            shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
            eventStartDate={eventStartDate ?? undefined}
            eventEndDate={eventEndDate ?? undefined}
            actions={shiftDialogActions}
          />
        </div>

        {/* Mobile dropdown */}
        <div className="dropdown dropdown-end md:hidden">
          <div tabIndex={0} role="button" className="btn btn-outline btn-sm">
            Actions
          </div>
          <div tabIndex={0} className="dropdown-content z-10 mt-1 flex flex-col gap-1 rounded-box bg-base-100 p-2 shadow">
            <PublishShiftsButton onPublish={publishShiftAssignments} />
            <ExportShiftsButton shifts={transformedShifts} />
            <BulkEditShiftsDialog
              eventStartDate={eventStartDate ?? undefined}
              eventEndDate={eventEndDate ?? undefined}
              onClearDay={clearShiftsForDate}
              onCopyDay={copyShiftDay}
            />
            <BulkCreateShiftsDialog
              shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
              eventStartDate={eventStartDate ?? undefined}
              eventEndDate={eventEndDate ?? undefined}
              onBulkCreate={bulkCreateShifts}
            />
            <CreateShiftDialog
              shiftTypes={(shiftTypes || []).map((t) => ({ ...t, duration_hours: t.duration_hours ?? 2 }))}
              eventStartDate={eventStartDate ?? undefined}
              eventEndDate={eventEndDate ?? undefined}
              actions={shiftDialogActions}
            />
          </div>
        </div>
      </div>

      {!eventStartDate && (
        <p className="text-base-content/60 text-sm">
          No event dates configured. Add dates with category &quot;event&quot; in{" "}
          <a href="/admin/settings/dates" className="underline">
            Settings → Dates
          </a>{" "}
          to constrain the calendar.
        </p>
      )}

      <ShiftPageTabs
        shifts={transformedShifts}
        eventStartDate={eventStartDate ?? undefined}
        eventEndDate={eventEndDate ?? undefined}
        importantDates={importantDates}
        onRemoveSignup={removeShiftSignup}
        onAssignMember={assignUserToShift}
        onDeleteShift={deleteShift}
        onUpdateRole={updateSignupRole}
        onToggleSelfService={toggleShiftSelfService}
        fetchAvailableMembers={getAvailableMembersForShift}
        fetchRoster={fetchRosterWithQuotas}
        currentUserId={user?.id}
      />
    </div>
  );
}
```

**Step 2: Create ShiftPageTabs wrapper component**

Create `src/components/admin/shift-page-tabs.tsx`:

```tsx
"use client";

import { useState } from "react";

import { Calendar, Users } from "lucide-react";

import type { RosterPod } from "@/app/(portal)/admin/shifts/actions";

import { BatchAssignModal } from "./batch-assign-modal";
import { ShiftCalendarWithModal } from "./shift-calendar-with-modal";
import { ShiftRosterTab } from "./shift-roster-tab";

interface Shift {
  id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  max_slots: number;
  shift_type_name: string;
  signups: { id: string; member_name: string; status: string; role?: string; force_assigned?: boolean; dietary_restrictions?: string[] | null }[];
  notes?: string;
  self_service_open?: boolean;
}

interface ImportantDate {
  date: string;
  title: string;
  category: string | null;
}

type ShiftRole = "lead" | "grill_master" | "batter_maker" | "fluffer" | "volunteer";

interface ShiftPageTabsProps {
  shifts: Shift[];
  eventStartDate?: string;
  eventEndDate?: string;
  importantDates?: ImportantDate[];
  onRemoveSignup?: (signupId: string) => Promise<{ error?: string; success?: boolean }>;
  onAssignMember?: (
    shiftId: string,
    userId: string,
    adminUserId: string,
    options?: { forceAssign?: boolean },
  ) => Promise<{ error?: string; success?: boolean; conflictType?: string }>;
  onDeleteShift?: (shiftId: string) => Promise<{ error?: string; success?: boolean }>;
  onUpdateRole?: (signupId: string, role: ShiftRole) => Promise<{ error?: string; success?: boolean }>;
  onToggleSelfService?: (shiftId: string, selfServiceOpen: boolean) => Promise<{ error?: string; success?: boolean }>;
  fetchAvailableMembers?: (shiftDate: string) => Promise<{ members?: Array<{ id: string; name: string; arrival_date: string | null; departure_date: string | null; dietary_restrictions?: string[] | null }>; error?: string }>;
  fetchRoster: () => Promise<{ roster?: RosterPod[]; error?: string }>;
  currentUserId?: string;
}

export function ShiftPageTabs({
  shifts,
  eventStartDate,
  eventEndDate,
  importantDates,
  onRemoveSignup,
  onAssignMember,
  onDeleteShift,
  onUpdateRole,
  onToggleSelfService,
  fetchAvailableMembers,
  fetchRoster,
  currentUserId,
}: ShiftPageTabsProps) {
  const [activeTab, setActiveTab] = useState<"calendar" | "roster">("calendar");
  const [batchMemberIds, setBatchMemberIds] = useState<string[]>([]);

  function handleAssignSelected(memberIds: string[]) {
    setBatchMemberIds(memberIds);
  }

  function handleBatchClose() {
    setBatchMemberIds([]);
  }

  function handleBatchComplete() {
    setBatchMemberIds([]);
    // The roster will be refreshed on next render since it fetches data on mount
  }

  return (
    <>
      {/* Tab toggle */}
      <div role="tablist" className="tabs tabs-bordered">
        <button
          type="button"
          role="tab"
          className={`tab gap-2 ${activeTab === "calendar" ? "tab-active" : ""}`}
          onClick={() => setActiveTab("calendar")}
        >
          <Calendar className="h-4 w-4" />
          Calendar
        </button>
        <button
          type="button"
          role="tab"
          className={`tab gap-2 ${activeTab === "roster" ? "tab-active" : ""}`}
          onClick={() => setActiveTab("roster")}
        >
          <Users className="h-4 w-4" />
          Roster
        </button>
      </div>

      {/* Tab content */}
      {activeTab === "calendar" ? (
        <ShiftCalendarWithModal
          shifts={shifts}
          eventStartDate={eventStartDate}
          eventEndDate={eventEndDate}
          importantDates={importantDates}
          onRemoveSignup={onRemoveSignup}
          onAssignMember={onAssignMember}
          onDeleteShift={onDeleteShift}
          onUpdateRole={onUpdateRole}
          onToggleSelfService={onToggleSelfService}
          fetchAvailableMembers={fetchAvailableMembers}
          currentUserId={currentUserId}
        />
      ) : (
        <ShiftRosterTab
          fetchRoster={fetchRoster}
          onAssignSelected={handleAssignSelected}
        />
      )}

      {/* Batch assign modal (shared across tabs) */}
      {onAssignMember && currentUserId && (
        <BatchAssignModal
          memberIds={batchMemberIds}
          shifts={shifts}
          onAssign={onAssignMember}
          currentUserId={currentUserId}
          onClose={handleBatchClose}
          onComplete={handleBatchComplete}
        />
      )}
    </>
  );
}
```

**Step 3: Delete the sidebar**

Delete: `src/components/admin/unassigned-members-sidebar.tsx`

Also remove the sidebar-related imports and usage from `shift-calendar-with-modal.tsx` if any remain (check that the sidebar was only used in `page.tsx`, which it was — the page already directly imported and rendered it, not the calendar-with-modal component).

**Step 4: Verify it builds**

Run: `pnpm run build`
Expected: No TypeScript errors.

**Step 5: Run existing tests**

Run: `pnpm test src/app/\(portal\)/admin/shifts/`
Expected: All existing tests pass.

**Step 6: Commit**

```bash
git add src/app/\(portal\)/admin/shifts/page.tsx src/components/admin/shift-page-tabs.tsx
git rm src/components/admin/unassigned-members-sidebar.tsx
git commit -m "feat(shifts): add Calendar/Roster tabs, remove unassigned sidebar"
```

---

### Task 8: Final Verification & Tests

**Step 1: Run full test suite**

Run: `pnpm test`
Expected: No regressions from shift changes.

**Step 2: Run build**

Run: `pnpm run build`
Expected: Clean build with no TypeScript errors.

**Step 3: Run biome lint**

Run: `npx biome check src/components/admin/shift-roster-tab.tsx src/components/admin/batch-assign-modal.tsx src/components/admin/shift-page-tabs.tsx`
Expected: No new warnings (pre-existing warnings are OK).

**Step 4: Commit any lint fixes if needed**

```bash
git add -A && git commit -m "chore(shifts): lint fixes"
```
