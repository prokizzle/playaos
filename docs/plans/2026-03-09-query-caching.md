# Query Caching Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Wrap the hottest DB query functions with `unstable_cache` to eliminate redundant Neon round-trips on repeated page loads, and add `revalidateTag` calls to the relevant `invalidate.*` functions so mutations bust the cache immediately.

**Architecture:** Three tasks — (1) cache `fetchGateCheckInput` (called on every member portal page), (2) cache all five admin dashboard section queries, (3) cache `getOnboardingProgress` / `getAuthSignInSettings` / `getYearsAttended` and wire up all tags in `invalidate.ts`. No new files needed. No app code changes beyond the cache wrappers. Uses the existing pattern from `src/lib/content/get-org-content.ts` as the reference implementation.

**Tech Stack:** Next.js `unstable_cache`, React `cache()`, tag-based invalidation via `revalidateTag` (already imported in `invalidate.ts`)

---

## Background

Every call to the Neon HTTP driver costs ~20–50ms of network overhead regardless of query complexity. The functions below hit the DB on every request. With `unstable_cache` + a reasonable TTL, repeated requests within the window return instantly from the Next.js Data Cache (in-memory, edge-local). Tag-based invalidation ensures mutations clear stale data immediately.

**Key constraint:** `unstable_cache` callbacks cannot call `requireOrgContext()` (it reads request headers). The pattern is:

```ts
// CORRECT — auth outside, pure DB inside the cache boundary
const _fetchData = unstable_cache(
  async (orgId: string) => {
    return db.query....; // only DB calls
  },
  ["cache-key"],
  { revalidate: 60, tags: ["my-tag"] },
);

export async function MySection() {
  const { orgId } = await requireOrgContext(); // outside
  const data = await _fetchData(orgId);        // inside gets orgId as param
  return <Foo data={data} />;
}
```

**Reference implementation:** `src/lib/content/get-org-content.ts`

---

### Task 1: Cache `fetchGateCheckInput`

**Files:**
- Modify: `src/lib/gates/server.ts`
- Modify: `src/lib/cache/invalidate.ts`

`fetchGateCheckInput` runs 6–7 sequential/parallel Neon queries on every member portal page (member dashboard, shifts, shelter, profile, checklist, docs). It's the single highest-impact caching target.

We combine two cache layers:
- `unstable_cache` — persists across requests (cross-request cache)
- React `cache()` — deduplicates within a single request (if multiple components call it with same args)

**Step 1: Add unstable_cache + React cache to fetchGateCheckInput**

Open `src/lib/gates/server.ts`. Add these two imports at the top (alongside existing imports):

```ts
import { cache } from "react";
import { unstable_cache } from "next/cache";
```

Then wrap the existing `fetchGateCheckInput` implementation:

```ts
// Replace the existing export async function fetchGateCheckInput(...) with:

const _fetchGateCheckInputCached = unstable_cache(
  async (profileId: string, orgId: string): Promise<GateCheckInput> => {
    const year = new Date().getFullYear();

    const profile = await db
      .select({
        name: profiles.name,
        phone: profiles.phone,
        emergencyContactName: profiles.emergencyContactName,
        emergencyContactPhone: profiles.emergencyContactPhone,
        dietaryRestrictions: profiles.dietaryRestrictions,
        tshirtSize: profiles.tshirtSize,
        role: profiles.role,
        adminTitle: profiles.adminTitle,
      })
      .from(profiles)
      .where(eq(profiles.id, profileId))
      .limit(1)
      .then((rows) => rows[0] ?? null);

    const campYear = await db
      .select({
        arrivalDate: memberCampYears.arrivalDate,
        departureDate: memberCampYears.departureDate,
        transportMode: memberCampYears.transportMode,
      })
      .from(memberCampYears)
      .where(and(eq(memberCampYears.userId, profileId), eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)))
      .limit(1)
      .then((rows) => rows[0] ?? null);

    const duesStatus = await db
      .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues, hasPaidRvDues: memberDuesStatus.hasPaidRvDues })
      .from(memberDuesStatus)
      .where(and(eq(memberDuesStatus.userId, profileId), eq(memberDuesStatus.orgId, orgId)))
      .limit(1)
      .then((rows) => rows[0] ?? null);

    const signedWaiver = await db
      .select({ id: documents.id })
      .from(documents)
      .innerJoin(
        documentSignatures,
        and(eq(documentSignatures.documentId, documents.id), eq(documentSignatures.userId, profileId)),
      )
      .where(
        and(
          eq(documents.year, year),
          eq(documents.isActive, true),
          eq(documents.documentType, "required"),
          sql`lower(${documents.name}) like '%waiver%'`,
          eq(documents.orgId, orgId),
        ),
      )
      .limit(1);

    const ownedRvShelter = await db
      .select({ id: shelters.id, rvLengthFt: shelters.rvLengthFt, rvAmperage: shelters.rvAmperage })
      .from(shelters)
      .where(
        and(
          eq(shelters.ownerUserId, profileId),
          inArray(shelters.shelterType, RV_SHELTER_TYPES),
          eq(shelters.year, year),
          eq(shelters.orgId, orgId),
        ),
      )
      .limit(1);

    const isAdmin = profile?.role === "admin" || profile?.role === "super_admin";
    let hasInterviewerSetup = false;

    if (isAdmin) {
      const interviewer = await db
        .select({
          externalSchedulingUrl: interviewers.externalSchedulingUrl,
          schedulingType: interviewers.schedulingType,
        })
        .from(interviewers)
        .where(and(eq(interviewers.userId, profileId), eq(interviewers.isActive, true), eq(interviewers.orgId, orgId)))
        .limit(1)
        .then((rows) => rows[0] ?? null);

      if (interviewer) {
        const schedulingType = interviewer.schedulingType ?? "google";
        const hasExternal = !!interviewer.externalSchedulingUrl;

        if (schedulingType === "google") {
          const tokens = await db
            .select({ userId: adminGoogleTokens.userId })
            .from(adminGoogleTokens)
            .where(and(eq(adminGoogleTokens.userId, profileId), eq(adminGoogleTokens.orgId, orgId)))
            .limit(1)
            .then((rows) => rows[0] ?? null);
          hasInterviewerSetup = !!tokens;
        } else if (schedulingType === "manual") {
          hasInterviewerSetup = true;
        } else {
          hasInterviewerSetup = hasExternal;
        }
      }
    }

    const ownedRv = ownedRvShelter[0] ?? null;

    return {
      hasPaidBaseDues: duesStatus?.hasPaidBaseDues ?? false,
      hasPaidRvDues: duesStatus?.hasPaidRvDues ?? false,
      ownsRvShelter: ownedRvShelter.length > 0,
      hasSignedWaiver: signedWaiver.length > 0,
      arrivalDate: campYear?.arrivalDate ?? null,
      departureDate: campYear?.departureDate ?? null,
      rvLengthFt: ownedRv?.rvLengthFt ?? null,
      rvAmperage: ownedRv?.rvAmperage ?? null,
      name: profile?.name ?? null,
      phone: profile?.phone ?? null,
      emergencyContactName: profile?.emergencyContactName ?? null,
      emergencyContactPhone: profile?.emergencyContactPhone ?? null,
      dietaryRestrictions: profile?.dietaryRestrictions ?? null,
      tshirtSize: profile?.tshirtSize ?? null,
      transportMode: campYear?.transportMode ?? null,
      isAdmin,
      adminTitle: profile?.adminTitle ?? null,
      hasInterviewerSetup,
    };
  },
  ["gate-input"],
  { revalidate: 30, tags: ["gate-input"] },
);

export const fetchGateCheckInput = cache(_fetchGateCheckInputCached);
```

The rest of the file (`getGateStatuses`, `isActiveGateUnlocked`, etc.) remains unchanged — they already call `fetchGateCheckInput`.

**Step 2: Add revalidateTag("gate-input") to relevant invalidators**

In `src/lib/cache/invalidate.ts`, add `revalidateTag("gate-input")` to these existing invalidators:

```ts
// memberProfile: profile field changes affect gate (name, phone, emergency contact, t-shirt, diet)
memberProfile: () => {
  revalidateTag("gate-input");
  revalidatePath("/member/profile");
},

// memberShelter: shelter ownership changes affect ownsRvShelter gate
memberShelter: () => {
  revalidateTag("gate-input");
  revalidatePath("/member/shelter");
},

// memberDocuments: waiver signatures affect hasSignedWaiver gate
memberDocuments: () => {
  revalidateTag("gate-input");
  revalidatePath("/member/documents");
},

// adminPayments: dues paid status affects hasPaidBaseDues / hasPaidRvDues
adminPayments: () => {
  revalidateTag("gate-input");
  revalidatePath("/admin/payments");
},

// adminProfiles: role/status changes affect isAdmin gate
adminProfiles: () => {
  revalidateTag("gate-input");
  revalidatePath("/admin/profiles");
  revalidatePath("/admin/members");
},
```

**Step 3: Verify Biome and tests pass**

```bash
npx biome check --write src/lib/gates/server.ts src/lib/cache/invalidate.ts
pnpm test --run src/lib/gates
```

Expected: All existing gate tests pass.

**Step 4: Commit**

```bash
git add src/lib/gates/server.ts src/lib/cache/invalidate.ts
git commit -m "perf(cache): cache fetchGateCheckInput with 30s TTL + tag invalidation"
```

---

### Task 2: Cache admin dashboard section queries

**Files:**
- Modify: `src/app/(portal)/admin/dashboard/sections/dashboard-stats.tsx`
- Modify: `src/app/(portal)/admin/dashboard/sections/unpaid-section.tsx`
- Modify: `src/app/(portal)/admin/dashboard/sections/recent-apps-section.tsx`
- Modify: `src/app/(portal)/admin/dashboard/sections/shift-gap-section.tsx`
- Modify: `src/lib/cache/invalidate.ts`

Each section component calls `requireOrgContext()` then runs queries. The pattern: extract the queries into a `_fetch*` function wrapped with `unstable_cache`, keep `requireOrgContext()` in the component.

**Step 1: Cache dashboard-stats.tsx**

Add `import { unstable_cache } from "next/cache";` to `dashboard-stats.tsx`.

Add this cached function before `DashboardStats`:

```ts
const _fetchDashboardStats = unstable_cache(
  async (orgId: string, year: number) => {
    const [
      memberCountRow,
      adminCountRow,
      pendingAppsRow,
      duesSummaryRows,
      unpaidRows,
      docsWithSignatureCounts,
      upcomingShiftsRow,
    ] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)` })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active"), eq(profiles.role, "member")))
        .then((rows) => rows[0]),
      db
        .select({ count: sql<number>`count(*)` })
        .from(profiles)
        .where(
          and(
            eq(profiles.orgId, orgId),
            eq(profiles.status, "active"),
            inArray(profiles.role, ["admin", "super_admin"]),
          ),
        )
        .then((rows) => rows[0]),
      db
        .select({ count: sql<number>`count(*)` })
        .from(applications)
        .where(and(eq(applications.orgId, orgId), eq(applications.status, "pending"), eq(applications.year, year)))
        .then((rows) => rows[0]),
      db
        .select({ totalCollected: duesSummary.totalCollected })
        .from(duesSummary)
        .where(and(eq(duesSummary.year, year), eq(duesSummary.orgId, orgId))),
      db
        .select({ count: sql<number>`count(*)` })
        .from(memberDuesStatus)
        .where(and(eq(memberDuesStatus.hasPaidBaseDues, false), eq(memberDuesStatus.orgId, orgId)))
        .then((rows) => rows[0]),
      db
        .select({
          id: documents.id,
          signedCount: sql<number>`(SELECT COUNT(*) FROM document_signatures ds WHERE ds.document_id = ${documents.id})`,
        })
        .from(documents)
        .where(
          and(
            eq(documents.orgId, orgId),
            eq(documents.documentType, "required"),
            eq(documents.isActive, true),
            eq(documents.year, year),
          ),
        ),
      db
        .select({ count: sql<number>`count(*)` })
        .from(shifts)
        .where(
          and(
            eq(shifts.orgId, orgId),
            eq(shifts.year, year),
            gte(shifts.shiftDate, new Date().toISOString().split("T")[0]),
          ),
        )
        .then((rows) => rows[0]),
    ]);

    return {
      memberCountRow,
      adminCountRow,
      pendingAppsRow,
      duesSummaryRows,
      unpaidRows,
      docsWithSignatureCounts,
      upcomingShiftsRow,
    };
  },
  ["dashboard-stats"],
  { revalidate: 60, tags: ["dashboard-stats"] },
);
```

Update `DashboardStats` to use the cached function:

```ts
export async function DashboardStats() {
  try {
    const { orgId } = await requireOrgContext();
    const year = new Date().getFullYear();

    const {
      memberCountRow,
      adminCountRow,
      pendingAppsRow,
      duesSummaryRows,
      unpaidRows,
      docsWithSignatureCounts,
      upcomingShiftsRow,
    } = await _fetchDashboardStats(orgId, year);

    const memberCount = Number(memberCountRow?.count ?? 0);
    // ... rest of aggregation logic unchanged
```

**Step 2: Cache unpaid-section.tsx**

Add `import { unstable_cache } from "next/cache";`.

Add before `UnpaidSection`:

```ts
const _fetchUnpaidMembers = unstable_cache(
  async (orgId: string) => {
    return db
      .select({
        userId: memberDuesStatus.userId,
        name: memberDuesStatus.name,
        email: memberDuesStatus.email,
        memberStatus: memberDuesStatus.memberStatus,
        totalPaid: memberDuesStatus.totalPaid,
      })
      .from(memberDuesStatus)
      .where(and(eq(memberDuesStatus.hasPaidBaseDues, false), eq(memberDuesStatus.orgId, orgId)));
  },
  ["dashboard-unpaid"],
  { revalidate: 60, tags: ["dashboard-unpaid"] },
);
```

Update `UnpaidSection`:

```ts
export async function UnpaidSection() {
  try {
    const { orgId } = await requireOrgContext();
    const unpaidMembers = await _fetchUnpaidMembers(orgId);
    // rest unchanged
```

**Step 3: Cache recent-apps-section.tsx**

Add `import { unstable_cache } from "next/cache";`.

Add before `RecentAppsSection`:

```ts
const _fetchRecentApps = unstable_cache(
  async (orgId: string, year: number) => {
    return db.query.applications.findMany({
      where: and(eq(applications.orgId, orgId), eq(applications.year, year)),
      orderBy: (a, { desc }) => [desc(a.submittedAt)],
      limit: 5,
      with: {
        profile_userId: {
          columns: { name: true, email: true },
        },
      },
    });
  },
  ["dashboard-recent-apps"],
  { revalidate: 60, tags: ["dashboard-recent-apps"] },
);
```

Update `RecentAppsSection`:

```ts
export async function RecentAppsSection() {
  try {
    const { orgId } = await requireOrgContext();
    const year = new Date().getFullYear();
    const recentApps = await _fetchRecentApps(orgId, year);
    // rest unchanged
```

**Step 4: Cache shift-gap-section.tsx**

Add `import { unstable_cache } from "next/cache";`.

Add before `ShiftGapSection`:

```ts
const _fetchShiftGapData = unstable_cache(
  async (orgId: string, year: number) => {
    const campYearsWithDates = await db
      .select({
        userId: memberCampYears.userId,
        arrivalDate: memberCampYears.arrivalDate,
        departureDate: memberCampYears.departureDate,
      })
      .from(memberCampYears)
      .where(
        and(
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.year, year),
          isNotNull(memberCampYears.arrivalDate),
          isNotNull(memberCampYears.departureDate),
        ),
      );

    if (campYearsWithDates.length === 0) return { campYearsWithDates: [], activeProfilesRaw: [], memberShiftSignups: [] };

    const campYearUserIds = campYearsWithDates.map((cy) => cy.userId);

    const activeProfilesRaw = await db
      .select({ id: profiles.id, name: profiles.name, email: profiles.email, phone: profiles.phone })
      .from(profiles)
      .where(
        and(
          eq(profiles.orgId, orgId),
          inArray(profiles.role, ["member", "admin", "super_admin"]),
          eq(profiles.status, "active"),
          inArray(profiles.id, campYearUserIds),
        ),
      );

    const activeIds = activeProfilesRaw.map((p) => p.id);
    const memberShiftSignups =
      activeIds.length > 0
        ? await db
            .select({ userId: shiftSignups.userId })
            .from(shiftSignups)
            .where(and(inArray(shiftSignups.userId, activeIds), ne(shiftSignups.status, "cancelled")))
        : [];

    return { campYearsWithDates, activeProfilesRaw, memberShiftSignups };
  },
  ["dashboard-shift-gap"],
  { revalidate: 120, tags: ["dashboard-shift-gap"] },
);
```

Update `ShiftGapSection` to use cached data (the aggregation logic after the queries stays in the component):

```ts
export async function ShiftGapSection() {
  try {
    const { orgId } = await requireOrgContext();
    const year = new Date().getFullYear();

    const { campYearsWithDates, activeProfilesRaw, memberShiftSignups } = await _fetchShiftGapData(orgId, year);

    if (campYearsWithDates.length === 0) return null;

    const campYearDateMap = new Map(
      campYearsWithDates.map((cy) => [cy.userId, { arrival_date: cy.arrivalDate, departure_date: cy.departureDate }]),
    );
    // ... rest of aggregation and render unchanged
```

**Step 5: Add revalidateTag calls for dashboard tags to invalidate.ts**

```ts
adminDashboard: () => {
  revalidateTag("dashboard-stats");
  revalidateTag("dashboard-unpaid");
  revalidateTag("dashboard-recent-apps");
  revalidateTag("dashboard-shift-gap");
  revalidatePath("/admin/dashboard");
},

adminApplications: () => {
  revalidateTag("dashboard-stats");
  revalidateTag("dashboard-recent-apps");
  revalidatePath("/admin/applications");
},

adminPayments: () => {
  revalidateTag("gate-input");
  revalidateTag("dashboard-stats");
  revalidateTag("dashboard-unpaid");
  revalidatePath("/admin/payments");
},

adminShifts: () => {
  revalidateTag("dashboard-stats");
  revalidateTag("dashboard-shift-gap");
  revalidatePath("/admin/shifts");
},

memberShifts: () => {
  revalidateTag("dashboard-shift-gap");
  revalidatePath("/member/shifts");
},

adminProfiles: () => {
  revalidateTag("gate-input");
  revalidateTag("dashboard-stats");
  revalidatePath("/admin/profiles");
  revalidatePath("/admin/members");
},

adminDocuments: () => {
  revalidateTag("dashboard-stats");
  revalidatePath("/admin/documents");
},
```

**Step 6: Format and test**

```bash
npx biome check --write \
  src/app/\(portal\)/admin/dashboard/sections/dashboard-stats.tsx \
  src/app/\(portal\)/admin/dashboard/sections/unpaid-section.tsx \
  src/app/\(portal\)/admin/dashboard/sections/recent-apps-section.tsx \
  src/app/\(portal\)/admin/dashboard/sections/shift-gap-section.tsx \
  src/lib/cache/invalidate.ts
pnpm test --run
```

Expected: all tests pass.

**Step 7: Commit**

```bash
git add \
  src/app/\(portal\)/admin/dashboard/sections/dashboard-stats.tsx \
  src/app/\(portal\)/admin/dashboard/sections/unpaid-section.tsx \
  src/app/\(portal\)/admin/dashboard/sections/recent-apps-section.tsx \
  src/app/\(portal\)/admin/dashboard/sections/shift-gap-section.tsx \
  src/lib/cache/invalidate.ts
git commit -m "perf(cache): cache admin dashboard section queries with 60-120s TTL"
```

---

### Task 3: Cache getOnboardingProgress, getAuthSignInSettings, getYearsAttended

**Files:**
- Modify: `src/lib/onboarding/progress.ts`
- Modify: `src/lib/settings/auth-sign-in.ts`
- Modify: `src/lib/queries/camp-years.ts`
- Modify: `src/lib/cache/invalidate.ts`

**Step 1: Cache getOnboardingProgress**

Open `src/lib/onboarding/progress.ts`. Add import:

```ts
import { unstable_cache } from "next/cache";
```

Wrap the async body of `getOnboardingProgress` into a cached function. The existing exported function becomes a thin wrapper:

```ts
const _fetchOnboardingProgress = unstable_cache(
  async (orgId: string) => {
    const year = new Date().getFullYear();

    const org = await db.query.organizations.findFirst({
      where: eq(organizations.id, orgId),
      columns: { preset: true, onboardingDismissed: true },
    });

    if (!org) {
      logError(new Error(`Org not found for orgId: ${orgId}`), {
        action: "getOnboardingProgress",
        extra: { orgId },
      });
      return { items: [] as OnboardingItem[], allComplete: false, dismissed: true };
    }
    if (org.onboardingDismissed) return { items: [] as OnboardingItem[], allComplete: false, dismissed: true };

    const preset = org.preset ?? "other";
    const itemDefs = getOnboardingItems(preset);

    const [adminCount, feeCount, givebutterCount, shiftTypeCount, docCount] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)` })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), inArray(profiles.role, ["admin", "super_admin"])))
        .then((rows) => Number(rows[0]?.count ?? 0)),
      db
        .select({ count: sql<number>`count(*)` })
        .from(feeTiers)
        .where(eq(feeTiers.orgId, orgId))
        .then((rows) => Number(rows[0]?.count ?? 0)),
      db
        .select({ count: sql<number>`count(*)` })
        .from(givebutterWidgets)
        .where(and(eq(givebutterWidgets.orgId, orgId), eq(givebutterWidgets.year, year)))
        .then((rows) => Number(rows[0]?.count ?? 0)),
      db
        .select({ count: sql<number>`count(*)` })
        .from(shiftTypes)
        .where(eq(shiftTypes.orgId, orgId))
        .then((rows) => Number(rows[0]?.count ?? 0)),
      db
        .select({ count: sql<number>`count(*)` })
        .from(documents)
        .where(and(eq(documents.orgId, orgId), eq(documents.isActive, true)))
        .then((rows) => Number(rows[0]?.count ?? 0)),
    ]);

    const completionMap: Record<string, boolean> = {
      invite_team: adminCount >= 2,
      setup_fees: feeCount > 0,
      connect_givebutter: givebutterCount > 0,
      create_shifts: shiftTypeCount > 0,
      add_document: docCount > 0,
      open_applications: false,
      connect_google: false,
    };

    const items: OnboardingItem[] = itemDefs.map((def) => ({
      ...def,
      completed: completionMap[def.id] ?? false,
    }));

    const allComplete = items.every((item) => item.completed);

    return { items, allComplete, dismissed: false };
  },
  ["onboarding"],
  { revalidate: 120, tags: ["onboarding"] },
);

/** Returns full onboarding progress for an org, including completion status. */
export async function getOnboardingProgress(
  orgId: string,
): Promise<{ items: OnboardingItem[]; allComplete: boolean; dismissed: boolean }> {
  return _fetchOnboardingProgress(orgId);
}
```

**Step 2: Run existing onboarding tests to verify they still pass**

```bash
pnpm test --run src/lib/onboarding/progress.test.ts
```

Expected: All tests pass.

Note: the existing test mocks `@/lib/drizzle` at the module level, which means `unstable_cache` won't interfere — the mock intercepts `db` calls before they run.

**Step 3: Cache getAuthSignInSettings**

Open `src/lib/settings/auth-sign-in.ts`. Add import:

```ts
import { unstable_cache } from "next/cache";
```

Wrap the DB read in a cached helper (the write function `setAuthSignInSettings` is unchanged):

```ts
const _fetchAuthSignInSettings = unstable_cache(
  async () => {
    const rows = await db
      .select({ key: campSettings.key, value: campSettings.value })
      .from(campSettings)
      .where(inArray(campSettings.key, [KEY_GOOGLE, KEY_APPLE]));

    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      googleEnabled: map.get(KEY_GOOGLE) === "true",
      appleEnabled: map.get(KEY_APPLE) === "true",
    };
  },
  ["auth-settings"],
  { revalidate: 300, tags: ["auth-settings"] },
);

export async function getAuthSignInSettings(): Promise<AuthSignInSettings> {
  try {
    return await _fetchAuthSignInSettings();
  } catch (error) {
    logError(error, { action: "getAuthSignInSettings" });
    return { googleEnabled: false, appleEnabled: false };
  }
}
```

**Step 4: Cache getYearsAttended**

Open `src/lib/queries/camp-years.ts`. Add import:

```ts
import { unstable_cache } from "next/cache";
```

Wrap `getYearsAttended` (the other functions are write operations, leave them unchanged):

```ts
const _fetchYearsAttended = unstable_cache(
  async (userId: string, orgId: string) => {
    const rows = await db.query.memberCampYears.findMany({
      columns: { year: true },
      where: and(eq(memberCampYears.userId, userId), eq(memberCampYears.orgId, orgId)),
      orderBy: [asc(memberCampYears.year)],
    });
    return rows.map((r) => r.year);
  },
  ["years-attended"],
  { revalidate: 3600, tags: ["years-attended"] },
);

export async function getYearsAttended(userId: string, orgId: string) {
  return _fetchYearsAttended(userId, orgId);
}
```

**Step 5: Add remaining revalidateTag calls to invalidate.ts**

```ts
// onboarding tag: bust when any onboarding checklist item could change
settingsFees: () => {
  revalidateTag("onboarding");
  revalidatePath("/admin/settings/fees");
},

settingsPricing: () => {
  revalidatePath("/admin/settings/pricing");
},

settingsGivebutterWidgets: () => {
  revalidateTag("onboarding");
  revalidatePath("/admin/settings/givebutter-widgets");
  revalidatePath("/member/pay-dues");
  revalidatePath("/member/pay-rv-fees");
},

adminShifts: () => {
  revalidateTag("onboarding");         // create_shifts step
  revalidateTag("dashboard-stats");
  revalidateTag("dashboard-shift-gap");
  revalidatePath("/admin/shifts");
},

adminDocuments: () => {
  revalidateTag("onboarding");         // add_document step
  revalidateTag("dashboard-stats");
  revalidatePath("/admin/documents");
},

adminProfiles: () => {
  revalidateTag("gate-input");
  revalidateTag("dashboard-stats");
  revalidateTag("onboarding");         // invite_team step (admin count)
  revalidatePath("/admin/profiles");
  revalidatePath("/admin/members");
},

// auth-settings tag: bust when sign-in provider toggles change
settingsAuth: () => {
  revalidateTag("auth-settings");
  revalidatePath("/admin/settings/auth");
  revalidatePath("/login");
},

// years-attended tag: bust when attendance RSVP or camp year data changes
memberSummerCamp: () => {
  revalidateTag("years-attended");
  revalidatePath("/member/summer-camp");
},
```

**Step 6: Run full test suite**

```bash
npx biome check --write \
  src/lib/onboarding/progress.ts \
  src/lib/settings/auth-sign-in.ts \
  src/lib/queries/camp-years.ts \
  src/lib/cache/invalidate.ts
pnpm test --run
```

Expected: All tests pass.

**Step 7: Commit**

```bash
git add \
  src/lib/onboarding/progress.ts \
  src/lib/settings/auth-sign-in.ts \
  src/lib/queries/camp-years.ts \
  src/lib/cache/invalidate.ts
git commit -m "perf(cache): cache onboarding progress, auth settings, years-attended + wire invalidate tags"
```

---

## Verification Checklist

- [ ] `fetchGateCheckInput` wrapped with `unstable_cache` (30s) + React `cache()`
- [ ] `DashboardStats` query extracted and cached (60s, `dashboard-stats` tag)
- [ ] `UnpaidSection` query cached (60s, `dashboard-unpaid` tag)
- [ ] `RecentAppsSection` query cached (60s, `dashboard-recent-apps` tag)
- [ ] `ShiftGapSection` query cached (120s, `dashboard-shift-gap` tag)
- [ ] `getOnboardingProgress` wrapped with `unstable_cache` (120s, `onboarding` tag)
- [ ] `getAuthSignInSettings` wrapped with `unstable_cache` (300s, `auth-settings` tag)
- [ ] `getYearsAttended` wrapped with `unstable_cache` (1h, `years-attended` tag)
- [ ] All `revalidateTag` calls wired in `invalidate.ts` for each tag
- [ ] `pnpm test --run` passes
- [ ] `npx biome check` exits 0
- [ ] `pnpm run build` passes clean
