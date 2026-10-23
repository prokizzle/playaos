# Communication Preferences Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add opt-in/opt-out controls for marketing emails and admin notifications with one-click unsubscribe links.

**Architecture:** Database columns on `profiles` table for preferences, UI changes at email gate and profile page, JWT-based unsubscribe links for CAN-SPAM compliance.

**Tech Stack:** Supabase (PostgreSQL), Next.js 16 server actions, React 19, DaisyUI components, jose (JWT library).

---

## Task 1: Database Migration

**Files:**
- Create: `supabase/migrations/00088_add_communication_preferences.sql`

**Step 1: Write the migration**

```sql
-- Migration: Add communication preferences to profiles
-- Supports email marketing opt-in, future SMS/WhatsApp, and admin notification preferences

-- Member communication preferences
ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS email_marketing_opt_in BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS sms_opt_in BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS whatsapp_opt_in BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS marketing_opt_in_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS marketing_opt_out_at TIMESTAMPTZ;

-- Admin notification preferences (JSONB for flexibility)
ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS admin_notification_prefs JSONB DEFAULT '{}'::jsonb;

-- Comments for documentation
COMMENT ON COLUMN profiles.email_marketing_opt_in IS 'User opted in to marketing emails';
COMMENT ON COLUMN profiles.sms_opt_in IS 'User opted in to SMS messages (future)';
COMMENT ON COLUMN profiles.whatsapp_opt_in IS 'User opted in to WhatsApp messages (future)';
COMMENT ON COLUMN profiles.marketing_opt_in_at IS 'Timestamp when user opted in (for legal compliance)';
COMMENT ON COLUMN profiles.marketing_opt_out_at IS 'Timestamp when user opted out (for legal compliance)';
COMMENT ON COLUMN profiles.admin_notification_prefs IS 'Admin notification preferences: {applications: bool, payments: bool, shifts: bool}';

-- Set existing admins to receive all notifications (preserve current behavior)
UPDATE profiles
SET admin_notification_prefs = '{"applications": true, "payments": true, "shifts": true}'::jsonb
WHERE role IN ('admin', 'super_admin')
  AND admin_notification_prefs = '{}'::jsonb;
```

**Step 2: Apply migration locally**

Run: `supabase db reset`
Expected: Migration applies, database resets with new columns.

**Step 3: Regenerate TypeScript types**

Run: `supabase gen types typescript --local > src/types/database.ts`
Expected: New columns appear in `profiles` type definition.

**Step 4: Commit**

```bash
git add supabase/migrations/00088_add_communication_preferences.sql src/types/database.ts
git commit -m "feat(db): add communication preferences columns to profiles"
```

---

## Task 2: Unsubscribe Token Utilities

**Files:**
- Create: `src/lib/email/unsubscribe.ts`
- Test: `src/lib/email/unsubscribe.test.ts`

**Step 1: Write the failing test**

```typescript
// src/lib/email/unsubscribe.test.ts
import { describe, expect, it, vi, beforeEach } from "vitest";

// Mock jose before importing the module
vi.mock("jose", () => ({
  SignJWT: vi.fn().mockImplementation(() => ({
    setProtectedHeader: vi.fn().mockReturnThis(),
    setExpirationTime: vi.fn().mockReturnThis(),
    sign: vi.fn().mockResolvedValue("mock-token"),
  })),
  jwtVerify: vi.fn(),
}));

import { generateUnsubscribeToken, verifyUnsubscribeToken } from "./unsubscribe";
import { jwtVerify } from "jose";

describe("unsubscribe tokens", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("generates a token for a user ID", async () => {
    const token = await generateUnsubscribeToken("user-123");
    expect(token).toBe("mock-token");
  });

  it("verifies a valid token and returns user ID", async () => {
    vi.mocked(jwtVerify).mockResolvedValue({
      payload: { sub: "user-123", type: "unsubscribe" },
    } as any);

    const userId = await verifyUnsubscribeToken("valid-token");
    expect(userId).toBe("user-123");
  });

  it("returns null for invalid token", async () => {
    vi.mocked(jwtVerify).mockRejectedValue(new Error("Invalid token"));

    const userId = await verifyUnsubscribeToken("invalid-token");
    expect(userId).toBeNull();
  });

  it("returns null for wrong token type", async () => {
    vi.mocked(jwtVerify).mockResolvedValue({
      payload: { sub: "user-123", type: "other" },
    } as any);

    const userId = await verifyUnsubscribeToken("wrong-type-token");
    expect(userId).toBeNull();
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test src/lib/email/unsubscribe.test.ts`
Expected: FAIL - module not found

**Step 3: Install jose and write implementation**

Run: `pnpm add jose`

```typescript
// src/lib/email/unsubscribe.ts
import { SignJWT, jwtVerify } from "jose";

const JWT_SECRET = new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET || "dev-secret-key");
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

/**
 * Generate a signed unsubscribe token for a user.
 * Token is valid for 30 days.
 */
export async function generateUnsubscribeToken(userId: string): Promise<string> {
  const token = await new SignJWT({ sub: userId, type: "unsubscribe" })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("30d")
    .sign(JWT_SECRET);

  return token;
}

/**
 * Verify an unsubscribe token and return the user ID.
 * Returns null if token is invalid, expired, or wrong type.
 */
export async function verifyUnsubscribeToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);

    if (payload.type !== "unsubscribe" || typeof payload.sub !== "string") {
      return null;
    }

    return payload.sub;
  } catch {
    return null;
  }
}

/**
 * Generate a full unsubscribe URL for use in email footers.
 */
export function generateUnsubscribeUrl(userId: string, token: string): string {
  return `${APP_URL}/api/unsubscribe?token=${token}`;
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test src/lib/email/unsubscribe.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/lib/email/unsubscribe.ts src/lib/email/unsubscribe.test.ts package.json pnpm-lock.yaml
git commit -m "feat(email): add unsubscribe token generation and verification"
```

---

## Task 3: Unsubscribe API Route

**Files:**
- Create: `src/app/api/unsubscribe/route.ts`

**Step 1: Write the API route**

```typescript
// src/app/api/unsubscribe/route.ts
import { redirect } from "next/navigation";
import { NextRequest } from "next/server";

import { verifyUnsubscribeToken } from "@/lib/email/unsubscribe";
import { createServiceClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");

  if (!token) {
    redirect("/unsubscribed?error=missing_token");
  }

  const userId = await verifyUnsubscribeToken(token);

  if (!userId) {
    redirect("/unsubscribed?error=invalid_token");
  }

  const supabase = createServiceClient();

  const { error } = await supabase
    .from("profiles")
    .update({
      email_marketing_opt_in: false,
      marketing_opt_out_at: new Date().toISOString(),
    })
    .eq("id", userId);

  if (error) {
    console.error("Unsubscribe error:", error);
    redirect("/unsubscribed?error=update_failed");
  }

  redirect("/unsubscribed?success=true");
}
```

**Step 2: Verify route compiles**

Run: `pnpm run build`
Expected: Build succeeds (route is valid)

**Step 3: Commit**

```bash
git add src/app/api/unsubscribe/route.ts
git commit -m "feat(api): add one-click unsubscribe endpoint"
```

---

## Task 4: Unsubscribed Confirmation Page

**Files:**
- Create: `src/app/(public)/unsubscribed/page.tsx`

**Step 1: Write the page**

```tsx
// src/app/(public)/unsubscribed/page.tsx
import Link from "next/link";

interface UnsubscribedPageProps {
  searchParams: Promise<{ success?: string; error?: string }>;
}

export default async function UnsubscribedPage({ searchParams }: UnsubscribedPageProps) {
  const params = await searchParams;
  const isSuccess = params.success === "true";
  const error = params.error;

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body text-center">
          {isSuccess ? (
            <>
              <div className="text-5xl">📭</div>
              <h1 className="card-title justify-center text-2xl">Unsubscribed</h1>
              <p className="text-base-content/70">
                You&apos;ve been unsubscribed from marketing emails. You&apos;ll still receive
                important account updates.
              </p>
            </>
          ) : (
            <>
              <div className="text-5xl">⚠️</div>
              <h1 className="card-title justify-center text-2xl">Something went wrong</h1>
              <p className="text-base-content/70">
                {error === "missing_token" && "The unsubscribe link is invalid."}
                {error === "invalid_token" && "This link has expired or is invalid."}
                {error === "update_failed" && "We couldn't update your preferences. Please try again."}
                {!error && "An unknown error occurred."}
              </p>
            </>
          )}

          <div className="card-actions mt-4 justify-center">
            <Link href="/" className="btn btn-primary">
              Go to Homepage
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
```

**Step 2: Verify page compiles**

Run: `pnpm run build`
Expected: Build succeeds

**Step 3: Commit**

```bash
git add src/app/\(public\)/unsubscribed/page.tsx
git commit -m "feat(ui): add unsubscribed confirmation page"
```

---

## Task 5: Email Gate Opt-In Checkbox

**Files:**
- Modify: `src/app/(public)/apply/components/email-gate.tsx`
- Modify: `src/app/(public)/apply/actions.ts`

**Step 1: Update sendMagicLink action to accept opt-in**

In `src/app/(public)/apply/actions.ts`, update the `sendMagicLink` function signature and store preference:

```typescript
// Update function signature (around line 431)
export async function sendMagicLink(email: string, marketingOptIn: boolean = false) {
  const supabase = await createClient();
  const serviceClient = createServiceClient();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;

  try {
    // Store marketing opt-in preference if user opted in
    if (marketingOptIn) {
      // Check if profile exists
      const { data: existingProfile } = await serviceClient
        .from("profiles")
        .select("id")
        .eq("email", email)
        .single();

      if (existingProfile) {
        // Update existing profile
        await serviceClient
          .from("profiles")
          .update({
            email_marketing_opt_in: true,
            marketing_opt_in_at: new Date().toISOString(),
          })
          .eq("id", existingProfile.id);
      }
      // If no profile yet, the opt-in will be stored when profile is created
      // via user metadata passed to auth
    }

    // Send magic link using Supabase auth
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: `${appUrl}/auth/callback`,
        data: marketingOptIn ? { email_marketing_opt_in: true } : undefined,
      },
    });

    if (error) {
      Sentry.captureException(error, { tags: { action: "sendMagicLink" } });
      return { error: "Failed to send magic link. Please try again." };
    }

    return { success: true };
  } catch (err) {
    Sentry.captureException(err, { tags: { action: "sendMagicLink" } });
    return { error: "Failed to send magic link. Please try again." };
  }
}
```

**Step 2: Update email-gate.tsx to include checkbox**

```tsx
// src/app/(public)/apply/components/email-gate.tsx
// Add state for marketing opt-in (around line 11)
const [marketingOptIn, setMarketingOptIn] = useState(false);

// Update handleSubmit to pass opt-in (around line 20)
const result = await sendMagicLink(email, marketingOptIn);

// Add checkbox before submit button (around line 101, after the fieldset)
<label className="flex cursor-pointer items-start gap-3">
  <input
    type="checkbox"
    className="checkbox mt-0.5"
    checked={marketingOptIn}
    onChange={(e) => setMarketingOptIn(e.target.checked)}
    disabled={isLoading}
  />
  <span className="text-base-content/80 text-sm">
    Send me updates about Waffles & House events and community news
  </span>
</label>
```

**Step 3: Verify build and test manually**

Run: `pnpm run build && pnpm dev`
Expected: Build succeeds, checkbox appears on /apply page

**Step 4: Commit**

```bash
git add src/app/\(public\)/apply/components/email-gate.tsx src/app/\(public\)/apply/actions.ts
git commit -m "feat(apply): add marketing opt-in checkbox to email gate"
```

---

## Task 6: Communication Preferences Component

**Files:**
- Create: `src/components/member/communication-preferences.tsx`

**Step 1: Write the component**

```tsx
// src/components/member/communication-preferences.tsx
"use client";

import { useState } from "react";

export interface CommunicationPreferencesProps {
  emailMarketingOptIn: boolean;
  onToggle: (optIn: boolean) => Promise<{ error?: string }>;
}

export function CommunicationPreferences({ emailMarketingOptIn, onToggle }: CommunicationPreferencesProps) {
  const [optIn, setOptIn] = useState(emailMarketingOptIn);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleToggle() {
    setLoading(true);
    setError(null);

    const newValue = !optIn;
    const result = await onToggle(newValue);

    if (result.error) {
      setError(result.error);
    } else {
      setOptIn(newValue);
    }

    setLoading(false);
  }

  return (
    <div className="card border border-base-300 bg-base-100">
      <div className="card-body">
        <h3 className="card-title text-lg">Communication Preferences</h3>

        {error && (
          <div className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        {/* Transactional - always on */}
        <div className="flex items-center justify-between py-2">
          <div>
            <p className="font-medium">Account & Application Updates</p>
            <p className="text-sm text-base-content/60">
              Status changes, payment confirmations, shift reminders
            </p>
          </div>
          <span className="badge badge-neutral">Required</span>
        </div>

        <div className="divider my-1 before:bg-base-300 after:bg-base-300" />

        {/* Marketing - toggleable */}
        <div className="flex items-center justify-between py-2">
          <div>
            <p className="font-medium">Community Updates</p>
            <p className="text-sm text-base-content/60">Events, news, and announcements</p>
          </div>
          <input
            type="checkbox"
            className={`toggle toggle-primary ${loading ? "opacity-50" : ""}`}
            checked={optIn}
            onChange={handleToggle}
            disabled={loading}
          />
        </div>
      </div>
    </div>
  );
}
```

**Step 2: Commit**

```bash
git add src/components/member/communication-preferences.tsx
git commit -m "feat(ui): add CommunicationPreferences component"
```

---

## Task 7: Profile Page Integration

**Files:**
- Modify: `src/app/(portal)/member/profile/page.tsx`
- Modify: `src/app/(portal)/member/profile/actions.ts`

**Step 1: Add action to update communication preferences**

Add to `src/app/(portal)/member/profile/actions.ts`:

```typescript
// Add at end of file
export async function updateCommunicationPreferences(emailMarketingOptIn: boolean) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  const updateData: Record<string, unknown> = {
    email_marketing_opt_in: emailMarketingOptIn,
  };

  // Track opt-in/opt-out timestamps for legal compliance
  if (emailMarketingOptIn) {
    updateData.marketing_opt_in_at = new Date().toISOString();
  } else {
    updateData.marketing_opt_out_at = new Date().toISOString();
  }

  const { error } = await supabase
    .from("profiles")
    .update(updateData)
    .eq("id", user.id);

  if (error) {
    return { error: error.message };
  }

  invalidate.memberProfile();
  return { success: true };
}
```

**Step 2: Update profile page to include preferences component**

Update `src/app/(portal)/member/profile/page.tsx`:

```tsx
// Add imports at top
import { CommunicationPreferences } from "@/components/member/communication-preferences";
import { getMember, getReferrerById, updateCommunicationPreferences } from "./actions";

// Update component to fetch and pass preferences
export default async function ProfilePage() {
  const member = await getMember();

  if (!member) {
    redirect("/login");
  }

  const gravatarUrl = getGravatarUrl(member.email, 192);

  // Get referrer info if set (cast to include new field not yet in generated types)
  const memberWithExtras = member as typeof member & {
    referred_by_user_id?: string | null;
    email_marketing_opt_in?: boolean;
  };
  const referrer = memberWithExtras.referred_by_user_id
    ? await getReferrerById(memberWithExtras.referred_by_user_id)
    : null;

  return (
    <div className="container max-w-2xl py-8">
      <h1 className="mb-8 font-bold text-3xl">Edit Profile</h1>

      <div className="card mb-8 bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Profile Photo</h2>
          <div className="flex justify-center">
            <PhotoUpload currentPhotoUrl={member.profile_photo_path} gravatarUrl={gravatarUrl} name={member.name} />
          </div>
        </div>
      </div>

      <div className="mb-8">
        <CommunicationPreferences
          emailMarketingOptIn={memberWithExtras.email_marketing_opt_in ?? false}
          onToggle={updateCommunicationPreferences}
        />
      </div>

      <ProfileForm member={member} initialReferrer={referrer} />
    </div>
  );
}
```

**Step 3: Verify build**

Run: `pnpm run build`
Expected: Build succeeds

**Step 4: Commit**

```bash
git add src/app/\(portal\)/member/profile/page.tsx src/app/\(portal\)/member/profile/actions.ts
git commit -m "feat(profile): integrate communication preferences into profile page"
```

---

## Task 8: Admin Notification Preferences Component

**Files:**
- Create: `src/components/member/admin-notification-preferences.tsx`

**Step 1: Write the component**

```tsx
// src/components/member/admin-notification-preferences.tsx
"use client";

import { useState } from "react";

export type AdminNotificationPrefs = {
  applications: boolean;
  payments: boolean;
  shifts: boolean;
};

export interface AdminNotificationPreferencesProps {
  prefs: AdminNotificationPrefs;
  onUpdate: (prefs: AdminNotificationPrefs) => Promise<{ error?: string }>;
}

const NOTIFICATION_TYPES = [
  {
    key: "applications" as const,
    label: "Applications",
    description: "New applications, status changes, interviews",
  },
  {
    key: "payments" as const,
    label: "Payments",
    description: "Payment received, failed, dues reminders",
  },
  {
    key: "shifts" as const,
    label: "Shifts & Scheduling",
    description: "Coverage gaps, no-shows, schedule changes",
  },
];

export function AdminNotificationPreferences({ prefs, onUpdate }: AdminNotificationPreferencesProps) {
  const [localPrefs, setLocalPrefs] = useState(prefs);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleToggle(key: keyof AdminNotificationPrefs) {
    setLoading(key);
    setError(null);

    const newPrefs = { ...localPrefs, [key]: !localPrefs[key] };
    const result = await onUpdate(newPrefs);

    if (result.error) {
      setError(result.error);
    } else {
      setLocalPrefs(newPrefs);
    }

    setLoading(null);
  }

  return (
    <div className="card border border-base-300 bg-base-100">
      <div className="card-body">
        <h3 className="card-title text-lg">Admin Notifications</h3>
        <p className="text-sm text-base-content/60">Choose which admin emails you receive</p>

        {error && (
          <div className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <div className="mt-4 space-y-3">
          {NOTIFICATION_TYPES.map(({ key, label, description }) => (
            <label key={key} className="flex cursor-pointer items-center justify-between">
              <div>
                <p className="font-medium">{label}</p>
                <p className="text-sm text-base-content/60">{description}</p>
              </div>
              <input
                type="checkbox"
                className={`toggle toggle-primary ${loading === key ? "opacity-50" : ""}`}
                checked={localPrefs[key]}
                onChange={() => handleToggle(key)}
                disabled={loading !== null}
              />
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
```

**Step 2: Commit**

```bash
git add src/components/member/admin-notification-preferences.tsx
git commit -m "feat(ui): add AdminNotificationPreferences component"
```

---

## Task 9: Admin Preferences Profile Integration

**Files:**
- Modify: `src/app/(portal)/member/profile/actions.ts`
- Modify: `src/app/(portal)/member/profile/page.tsx`

**Step 1: Add action for admin notification preferences**

Add to `src/app/(portal)/member/profile/actions.ts`:

```typescript
import type { AdminNotificationPrefs } from "@/components/member/admin-notification-preferences";

// Add at end of file
export async function updateAdminNotificationPreferences(prefs: AdminNotificationPrefs) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  // Verify user is an admin
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
    return { error: "Not authorized" };
  }

  const { error } = await supabase
    .from("profiles")
    .update({ admin_notification_prefs: prefs })
    .eq("id", user.id);

  if (error) {
    return { error: error.message };
  }

  invalidate.memberProfile();
  return { success: true };
}
```

**Step 2: Update profile page to show admin prefs for admins**

Update `src/app/(portal)/member/profile/page.tsx`:

```tsx
// Add import
import { AdminNotificationPreferences, type AdminNotificationPrefs } from "@/components/member/admin-notification-preferences";
import { getMember, getReferrerById, updateCommunicationPreferences, updateAdminNotificationPreferences } from "./actions";

// In the component, add admin preferences section after communication preferences:
const memberWithExtras = member as typeof member & {
  referred_by_user_id?: string | null;
  email_marketing_opt_in?: boolean;
  admin_notification_prefs?: AdminNotificationPrefs;
  role?: string;
};

const isAdmin = memberWithExtras.role === "admin" || memberWithExtras.role === "super_admin";

// In the return, add after CommunicationPreferences:
{isAdmin && (
  <div className="mb-8">
    <AdminNotificationPreferences
      prefs={memberWithExtras.admin_notification_prefs ?? { applications: true, payments: true, shifts: true }}
      onUpdate={updateAdminNotificationPreferences}
    />
  </div>
)}
```

**Step 3: Verify build**

Run: `pnpm run build`
Expected: Build succeeds

**Step 4: Commit**

```bash
git add src/app/\(portal\)/member/profile/page.tsx src/app/\(portal\)/member/profile/actions.ts
git commit -m "feat(profile): add admin notification preferences for admins"
```

---

## Task 10: Email Template Footer Helper

**Files:**
- Create: `src/lib/email/components/unsubscribe-footer.tsx`

**Step 1: Write the footer component**

```tsx
// src/lib/email/components/unsubscribe-footer.tsx
import * as React from "react";

interface UnsubscribeFooterProps {
  unsubscribeUrl: string;
}

export function UnsubscribeFooter({ unsubscribeUrl }: UnsubscribeFooterProps) {
  return (
    <div
      style={{
        marginTop: "32px",
        paddingTop: "16px",
        borderTop: "1px solid #e5e7eb",
        textAlign: "center",
        fontSize: "12px",
        color: "#6b7280",
      }}
    >
      <p style={{ margin: 0 }}>
        You received this email because you signed up for Waffles & House updates.
      </p>
      <p style={{ margin: "8px 0 0 0" }}>
        <a href={unsubscribeUrl} style={{ color: "#6b7280", textDecoration: "underline" }}>
          Unsubscribe from marketing emails
        </a>
      </p>
    </div>
  );
}
```

**Step 2: Commit**

```bash
git add src/lib/email/components/unsubscribe-footer.tsx
git commit -m "feat(email): add UnsubscribeFooter component for email templates"
```

---

## Task 11: Final Integration Test

**Step 1: Reset database and verify migration**

Run: `supabase db reset`
Expected: All migrations apply successfully

**Step 2: Start dev server and test flow**

Run: `pnpm dev`

Manual tests:
1. Go to `/apply` - verify checkbox appears
2. Enter email with checkbox checked - verify magic link is sent
3. Log in as existing member - go to profile, verify Communication Preferences card appears
4. Toggle marketing opt-in - verify it saves
5. Log in as admin - verify Admin Notifications card appears
6. Toggle an admin notification - verify it saves

**Step 3: Run existing tests**

Run: `pnpm test`
Expected: All tests pass (no regressions)

**Step 4: Final commit and push**

```bash
git push -u origin feat/communication-preferences
```

---

## Summary of Files

| File | Action |
|------|--------|
| `supabase/migrations/00088_add_communication_preferences.sql` | Create |
| `src/types/database.ts` | Regenerate |
| `src/lib/email/unsubscribe.ts` | Create |
| `src/lib/email/unsubscribe.test.ts` | Create |
| `src/app/api/unsubscribe/route.ts` | Create |
| `src/app/(public)/unsubscribed/page.tsx` | Create |
| `src/app/(public)/apply/components/email-gate.tsx` | Modify |
| `src/app/(public)/apply/actions.ts` | Modify |
| `src/components/member/communication-preferences.tsx` | Create |
| `src/components/member/admin-notification-preferences.tsx` | Create |
| `src/app/(portal)/member/profile/page.tsx` | Modify |
| `src/app/(portal)/member/profile/actions.ts` | Modify |
| `src/lib/email/components/unsubscribe-footer.tsx` | Create |
