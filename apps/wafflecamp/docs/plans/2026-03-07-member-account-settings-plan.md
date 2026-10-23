# Member Account Settings Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a top-right user menu dropdown and Account Settings page with password, email, and connected social login management.

**Architecture:** A shared `UserMenu` client component in a persistent top navbar for both admin and member layouts. Account Settings at `/member/account` with three card sections. Server actions for password/email; Supabase client APIs for OAuth identity linking.

**Tech Stack:** Next.js Server Components + Client Components, Supabase Auth JS (`getUserIdentities`, `linkIdentity`, `unlinkIdentity`, `updateUser`), DaisyUI (dropdown, cards, forms), Zod validation, existing `Avatar` component.

**Reference files:**
- Design doc: `docs/plans/2026-03-07-member-account-settings-design.md`
- Error handling pattern: `src/lib/errors/handler.ts` (`withErrorHandling`)
- Result type: `src/lib/errors/result.ts` (`Result<T>`, `ok()`, `err()`)
- Auth helper: `src/lib/errors/helpers.ts` (`requireAuth()`)
- Cache invalidation: `src/lib/cache/invalidate.ts`
- Avatar component: `src/components/ui/avatar.tsx`
- Sign out button (being replaced): `src/components/sign-out-button.tsx`
- Admin layout: `src/app/(portal)/admin/layout.tsx`
- Member layout: `src/app/(portal)/member/layout.tsx`
- Member settings hub: `src/app/(portal)/member/settings/page.tsx`

---

### Task 1: Create UserMenu Component

**Files:**
- Create: `src/components/user-menu.tsx`
- Create: `src/components/user-menu.test.tsx`

**Step 1: Write the failing test**

Create `src/components/user-menu.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { UserMenu } from "./user-menu";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

// Mock supabase client
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { signOut: vi.fn().mockResolvedValue({}) },
  }),
}));

describe("UserMenu", () => {
  const defaultProps = {
    name: "Jane Doe",
    email: "jane@example.com",
    photoUrl: null,
  };

  it("renders user name", () => {
    render(<UserMenu {...defaultProps} />);
    expect(screen.getByText("Jane Doe")).toBeInTheDocument();
  });

  it("shows dropdown items when clicked", async () => {
    const user = userEvent.setup();
    render(<UserMenu {...defaultProps} />);

    await user.click(screen.getByRole("button", { name: /jane doe/i }));

    expect(screen.getByText("View Profile")).toBeInTheDocument();
    expect(screen.getByText("Account Settings")).toBeInTheDocument();
    expect(screen.getByText("Sign Out")).toBeInTheDocument();
  });

  it("renders avatar initials when no photo", () => {
    render(<UserMenu {...defaultProps} />);
    expect(screen.getByText("JD")).toBeInTheDocument();
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- user-menu`
Expected: FAIL — `user-menu` module not found

**Step 3: Write the implementation**

Create `src/components/user-menu.tsx`:

```tsx
"use client";

import Link from "next/link";

import { LogOut, Settings, User } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { createClient } from "@/lib/supabase/client";

interface UserMenuProps {
  name: string;
  email: string;
  photoUrl?: string | null;
}

export function UserMenu({ name, email, photoUrl }: UserMenuProps) {
  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.href = "/login";
  }

  return (
    <div className="dropdown dropdown-end">
      <div tabIndex={0} role="button" className="btn btn-ghost gap-2">
        <Avatar name={name} photoUrl={photoUrl} size="sm" />
        <span className="hidden max-w-[120px] truncate sm:inline">{name}</span>
      </div>
      <ul tabIndex={0} className="dropdown-content menu z-50 mt-2 w-56 rounded-box bg-base-100 p-2 shadow-lg">
        <li>
          <Link href="/member/profile">
            <User className="h-4 w-4" />
            View Profile
          </Link>
        </li>
        <li>
          <Link href="/member/account">
            <Settings className="h-4 w-4" />
            Account Settings
          </Link>
        </li>
        <div className="divider my-0" />
        <li>
          <button type="button" onClick={handleSignOut}>
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </li>
      </ul>
    </div>
  );
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- user-menu`
Expected: PASS (3 tests)

**Step 5: Commit**

```bash
git add src/components/user-menu.tsx src/components/user-menu.test.tsx
git commit -m "feat: add UserMenu dropdown component"
```

---

### Task 2: Integrate UserMenu into Admin Layout

**Files:**
- Modify: `src/app/(portal)/admin/layout.tsx`

**Step 1: Add `photo_url` to profile select and `UserMenu` import**

In `src/app/(portal)/admin/layout.tsx`:

- Add to imports: `import { UserMenu } from "@/components/user-menu";`
- Remove import: `import { SignOutButton } from "@/components/sign-out-button";`
- Change profile select (line 33) from `"name, email, role, admin_roles, is_developer"` to `"name, email, role, admin_roles, is_developer, profile_photo_path"`
- Add `profile_photo_path` to the profile type cast

**Step 2: Make navbar visible on all screen sizes and add UserMenu**

Replace the mobile-only navbar (lines 68-77) — remove the `lg:hidden` class, add `<UserMenu>` on the right:

```tsx
<div className="navbar sticky top-0 z-40 w-full bg-base-200">
  <div className="flex-none lg:hidden">
    <label htmlFor="admin-drawer" aria-label="open sidebar" className="btn btn-square btn-ghost">
      <Menu className="h-6 w-6" />
    </label>
  </div>
  <div className="flex-1 px-2">
    <span className="font-bold lg:hidden">W&H Admin</span>
  </div>
  <div className="flex-none">
    <UserMenu
      name={profile.name ?? ""}
      email={profile.email}
      photoUrl={(profile as { profile_photo_path?: string | null }).profile_photo_path}
    />
  </div>
</div>
```

**Step 3: Remove name + sign-out from sidebar**

- Remove the name paragraph (line 90): `<p className="text-base-content/60 text-sm">{profile.name}</p>`
- Remove the Super Admin badge block (lines 91-96) — move to sidebar header or keep if you want, but per design we remove name display. Keep the badge since it's role info, not user identity.
- Remove the Sign Out section (lines 124-127): the `<div className="mt-auto pt-4">` containing `<SignOutButton />`

**Step 4: Verify manually**

Run: `pnpm dev`
Navigate to any admin page. Verify:
- Top navbar shows avatar + name dropdown on right
- Dropdown has View Profile, Account Settings, Sign Out
- Sidebar no longer shows name text or Sign Out button
- Mobile: hamburger on left, user menu on right

**Step 5: Commit**

```bash
git add src/app/\(portal\)/admin/layout.tsx
git commit -m "feat: integrate UserMenu into admin layout, remove sidebar sign-out"
```

---

### Task 3: Integrate UserMenu into Member Layout

**Files:**
- Modify: `src/app/(portal)/member/layout.tsx`

**Step 1: Add `photo_url` to profile select and `UserMenu` import**

In `src/app/(portal)/member/layout.tsx`:

- Add import: `import { UserMenu } from "@/components/user-menu";`
- Remove import: `import { SignOutButton } from "@/components/sign-out-button";`
- Add `profile_photo_path` to the profile select (line 44-46) — append it to the select string
- Add `profile_photo_path` to the profile type cast (lines 65-77)

**Step 2: Make navbar visible on all screen sizes and add UserMenu**

Replace the mobile-only navbar (lines 164-181) — remove `lg:hidden`, add UserMenu:

```tsx
<div className="navbar sticky top-0 z-40 w-full bg-base-200">
  <div className="flex-none lg:hidden">
    <label htmlFor="member-drawer" aria-label="open sidebar" className="btn btn-square btn-ghost">
      <Menu className="h-6 w-6" />
    </label>
  </div>
  <div className="flex-1 px-2">
    <Image
      src="/images/mascots/disco-ball-logo.webp"
      alt="Waffles & House logo"
      width={927}
      height={888}
      className="h-8 w-auto lg:hidden"
      priority
    />
  </div>
  <div className="flex-none">
    <UserMenu
      name={profile?.name ?? ""}
      email={profile?.email ?? ""}
      photoUrl={(profile as { profile_photo_path?: string | null } | null)?.profile_photo_path}
    />
  </div>
</div>
```

**Step 3: Remove name + sign-out from sidebar**

- Remove the name paragraph (line 201): `<p className="text-base-content/60 text-sm">{profile?.name}</p>`
- Remove the Sign Out section (lines 217-219): the `<div className="mt-auto pt-8">` containing `<SignOutButton />`

**Step 4: Verify manually**

Run: `pnpm dev`
Navigate to any member page. Verify same behavior as admin layout.

**Step 5: Commit**

```bash
git add src/app/\(portal\)/member/layout.tsx
git commit -m "feat: integrate UserMenu into member layout, remove sidebar sign-out"
```

---

### Task 4: Create Account Settings Server Actions

**Files:**
- Create: `src/app/(portal)/member/account/actions.ts`
- Create: `src/app/(portal)/member/account/actions.test.ts`

**Step 1: Write the failing tests**

Create `src/app/(portal)/member/account/actions.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest";

// Mock dependencies
const mockGetUser = vi.fn();
const mockSignInWithPassword = vi.fn();
const mockUpdateUser = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({
    auth: {
      getUser: () => mockGetUser(),
      signInWithPassword: (args: unknown) => mockSignInWithPassword(args),
      updateUser: (args: unknown) => mockUpdateUser(args),
    },
  }),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { memberProfile: vi.fn() },
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { changeEmail, changePassword, setPassword } from "./actions";

describe("changePassword", () => {
  it("returns error when current password is wrong", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1", email: "test@example.com" } } });
    mockSignInWithPassword.mockResolvedValue({ error: { message: "Invalid login credentials" } });

    const result = await changePassword("wrong-pass", "new-pass-123");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("Current password is incorrect");
    }
  });

  it("updates password when current password is correct", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1", email: "test@example.com" } } });
    mockSignInWithPassword.mockResolvedValue({ data: { user: {} }, error: null });
    mockUpdateUser.mockResolvedValue({ data: { user: {} }, error: null });

    const result = await changePassword("correct-pass", "new-pass-123");

    expect(result.success).toBe(true);
    expect(mockUpdateUser).toHaveBeenCalledWith({ password: "new-pass-123" });
  });
});

describe("setPassword", () => {
  it("sets password for OAuth-only user", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockUpdateUser.mockResolvedValue({ data: { user: {} }, error: null });

    const result = await setPassword("new-pass-123");

    expect(result.success).toBe(true);
    expect(mockUpdateUser).toHaveBeenCalledWith({ password: "new-pass-123" });
  });
});

describe("changeEmail", () => {
  it("sends confirmation to new email", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockUpdateUser.mockResolvedValue({ data: { user: {} }, error: null });

    const result = await changeEmail("new@example.com");

    expect(result.success).toBe(true);
    expect(mockUpdateUser).toHaveBeenCalledWith({ email: "new@example.com" });
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `pnpm test -- member/account/actions`
Expected: FAIL — module not found

**Step 3: Write the server actions**

Create `src/app/(portal)/member/account/actions.ts`:

```ts
"use server";

import { invalidate } from "@/lib/cache";
import { ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { createClient } from "@/lib/supabase/server";

const MIN_PASSWORD_LENGTH = 8;

export async function changePassword(currentPassword: string, newPassword: string) {
  return withErrorHandling(
    async () => {
      if (newPassword.length < MIN_PASSWORD_LENGTH) {
        throw new ValidationError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
      }

      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user?.email) throw new Error("Not authenticated");

      // Verify current password
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });
      if (signInError) {
        throw new ValidationError("Current password is incorrect");
      }

      // Update to new password
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) throw new Error(updateError.message);
    },
    { action: "changePassword" },
  );
}

export async function setPassword(newPassword: string) {
  return withErrorHandling(
    async () => {
      if (newPassword.length < MIN_PASSWORD_LENGTH) {
        throw new ValidationError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
      }

      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw new Error(error.message);
    },
    { action: "setPassword" },
  );
}

export async function changeEmail(newEmail: string) {
  return withErrorHandling(
    async () => {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const { error } = await supabase.auth.updateUser({ email: newEmail });
      if (error) throw new Error(error.message);

      invalidate.memberProfile();
    },
    { action: "changeEmail" },
  );
}
```

**Step 4: Run tests to verify they pass**

Run: `pnpm test -- member/account/actions`
Expected: PASS (4 tests)

**Step 5: Commit**

```bash
git add src/app/\(portal\)/member/account/actions.ts src/app/\(portal\)/member/account/actions.test.ts
git commit -m "feat: add account settings server actions (password, email)"
```

---

### Task 5: Create PasswordSection Component

**Files:**
- Create: `src/app/(portal)/member/account/password-section.tsx`

**Step 1: Write the component**

```tsx
"use client";

import { useState } from "react";

import { isErr } from "@/lib/errors/result";

interface PasswordSectionActions {
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ success: boolean; error?: string }>;
  setPassword: (newPassword: string) => Promise<{ success: boolean; error?: string }>;
}

interface PasswordSectionProps {
  hasPassword: boolean;
  actions: PasswordSectionActions;
}

export function PasswordSection({ hasPassword, actions }: PasswordSectionProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setLoading(true);
    const result = hasPassword
      ? await actions.changePassword(currentPassword, newPassword)
      : await actions.setPassword(newPassword);
    setLoading(false);

    if (isErr(result)) {
      setError(result.error);
    } else {
      setSuccess(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    }
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">{hasPassword ? "Change Password" : "Set Password"}</h2>
        {!hasPassword && (
          <p className="text-base-content/60 text-sm">
            You signed up with a social login. Set a password to also sign in with email.
          </p>
        )}
        <form onSubmit={handleSubmit} className="mt-2 space-y-4">
          {hasPassword && (
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="current-password">
                Current Password
              </label>
              <input
                id="current-password"
                type="password"
                className="input input-bordered w-full"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </fieldset>
          )}
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="new-password">
              New Password
            </label>
            <input
              id="new-password"
              type="password"
              className="input input-bordered w-full"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={8}
              autoComplete="new-password"
            />
          </fieldset>
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="confirm-password">
              Confirm Password
            </label>
            <input
              id="confirm-password"
              type="password"
              className="input input-bordered w-full"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              minLength={8}
              autoComplete="new-password"
            />
          </fieldset>
          {error && <div className="alert alert-error text-sm">{error}</div>}
          {success && (
            <div className="alert alert-success text-sm">
              Password {hasPassword ? "updated" : "set"} successfully.
            </div>
          )}
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? <span className="loading loading-spinner loading-sm" /> : null}
            {hasPassword ? "Update Password" : "Set Password"}
          </button>
        </form>
      </div>
    </div>
  );
}
```

**Step 2: Verify lint passes**

Run: `npx biome check src/app/\(portal\)/member/account/password-section.tsx`
Expected: No errors

**Step 3: Commit**

```bash
git add src/app/\(portal\)/member/account/password-section.tsx
git commit -m "feat: add PasswordSection component for account settings"
```

---

### Task 6: Create EmailSection Component

**Files:**
- Create: `src/app/(portal)/member/account/email-section.tsx`

**Step 1: Write the component**

```tsx
"use client";

import { useState } from "react";

import { isErr } from "@/lib/errors/result";

interface EmailSectionActions {
  changeEmail: (newEmail: string) => Promise<{ success: boolean; error?: string }>;
}

interface EmailSectionProps {
  currentEmail: string;
  actions: EmailSectionActions;
}

export function EmailSection({ currentEmail, actions }: EmailSectionProps) {
  const [newEmail, setNewEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationSent, setConfirmationSent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setConfirmationSent(false);

    if (newEmail === currentEmail) {
      setError("New email is the same as your current email");
      return;
    }

    setLoading(true);
    const result = await actions.changeEmail(newEmail);
    setLoading(false);

    if (isErr(result)) {
      setError(result.error);
    } else {
      setConfirmationSent(true);
      setNewEmail("");
    }
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">Email Address</h2>
        <p className="text-base-content/60 text-sm">
          Current email: <span className="font-medium text-base-content">{currentEmail}</span>
        </p>
        <form onSubmit={handleSubmit} className="mt-2 space-y-4">
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="new-email">
              New Email
            </label>
            <input
              id="new-email"
              type="email"
              className="input input-bordered w-full"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              required
              placeholder="Enter new email address"
              autoComplete="email"
            />
          </fieldset>
          {error && <div className="alert alert-error text-sm">{error}</div>}
          {confirmationSent && (
            <div className="alert alert-info text-sm">
              Confirmation link sent to your new email. Your email will update after you confirm.
            </div>
          )}
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? <span className="loading loading-spinner loading-sm" /> : null}
            Change Email
          </button>
        </form>
      </div>
    </div>
  );
}
```

**Step 2: Verify lint passes**

Run: `npx biome check src/app/\(portal\)/member/account/email-section.tsx`
Expected: No errors

**Step 3: Commit**

```bash
git add src/app/\(portal\)/member/account/email-section.tsx
git commit -m "feat: add EmailSection component for account settings"
```

---

### Task 7: Create ConnectedAccountsSection Component

**Files:**
- Create: `src/app/(portal)/member/account/connected-accounts-section.tsx`

**Step 1: Write the component**

Note: This component uses Supabase client-side APIs (`linkIdentity`, `unlinkIdentity`) because OAuth linking requires browser redirects.

```tsx
"use client";

import { useState } from "react";

import type { UserIdentity } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/client";

const PROVIDERS = [
  { id: "google", label: "Google", icon: "G" },
  { id: "apple", label: "Apple", icon: "" },
] as const;

interface ConnectedAccountsSectionProps {
  identities: UserIdentity[];
}

export function ConnectedAccountsSection({ identities }: ConnectedAccountsSectionProps) {
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Count all identities (including email/password) for the guard
  const totalIdentities = identities.length;

  function getIdentityForProvider(providerId: string) {
    return identities.find((i) => i.provider === providerId);
  }

  async function handleConnect(providerId: string) {
    setError(null);
    setLoading(providerId);
    try {
      const supabase = createClient();
      const { error: linkError } = await supabase.auth.linkIdentity({
        provider: providerId as "google" | "apple",
        options: { redirectTo: `${window.location.origin}/member/account` },
      });
      if (linkError) {
        setError(linkError.message);
      }
      // On success, Supabase redirects to OAuth provider — page will reload after callback
    } catch {
      setError("Failed to connect account. Please try again.");
    } finally {
      setLoading(null);
    }
  }

  async function handleDisconnect(identity: UserIdentity) {
    setError(null);
    setLoading(identity.provider);
    try {
      const supabase = createClient();
      const { error: unlinkError } = await supabase.auth.unlinkIdentity(identity);
      if (unlinkError) {
        setError(unlinkError.message);
      } else {
        // Reload to reflect updated identities
        window.location.reload();
      }
    } catch {
      setError("Failed to disconnect account. Please try again.");
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">Connected Accounts</h2>
        <p className="text-base-content/60 text-sm">
          Link social accounts for easier sign-in. You must always have at least one sign-in method.
        </p>
        <div className="mt-2 space-y-3">
          {PROVIDERS.map(({ id, label, icon }) => {
            const identity = getIdentityForProvider(id);
            const isConnected = !!identity;
            const isLastIdentity = totalIdentities <= 1;
            const isLoading = loading === id;

            return (
              <div key={id} className="flex items-center justify-between rounded-lg border p-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-base-200 font-bold text-sm">
                    {icon}
                  </span>
                  <div>
                    <p className="font-medium">{label}</p>
                    {isConnected && identity.identity_data?.email && (
                      <p className="text-base-content/60 text-xs">{identity.identity_data.email as string}</p>
                    )}
                  </div>
                </div>
                {isConnected ? (
                  <div className="tooltip" data-tip={isLastIdentity ? "You must have at least one sign-in method" : ""}>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => handleDisconnect(identity)}
                      disabled={isLastIdentity || isLoading}
                    >
                      {isLoading ? <span className="loading loading-spinner loading-xs" /> : "Disconnect"}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => handleConnect(id)}
                    disabled={isLoading}
                  >
                    {isLoading ? <span className="loading loading-spinner loading-xs" /> : "Connect"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {error && <div className="alert alert-error mt-3 text-sm">{error}</div>}
      </div>
    </div>
  );
}
```

**Step 2: Verify lint passes**

Run: `npx biome check src/app/\(portal\)/member/account/connected-accounts-section.tsx`
Expected: No errors

**Step 3: Commit**

```bash
git add src/app/\(portal\)/member/account/connected-accounts-section.tsx
git commit -m "feat: add ConnectedAccountsSection for OAuth identity management"
```

---

### Task 8: Create Account Settings Page

**Files:**
- Create: `src/app/(portal)/member/account/page.tsx`

**Step 1: Write the page**

This is a server component that fetches the user's identities and renders the three section components.

```tsx
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

import { changeEmail, changePassword, setPassword } from "./actions";
import { ConnectedAccountsSection } from "./connected-accounts-section";
import { EmailSection } from "./email-section";
import { PasswordSection } from "./password-section";

export default async function AccountSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const hasPassword = (user.identities ?? []).some((i) => i.provider === "email");

  return (
    <div className="container max-w-2xl py-8">
      <div className="mb-8">
        <h1 className="font-bold text-3xl">Account Settings</h1>
        <p className="mt-2 text-base-content/60">Manage your password, email, and connected accounts</p>
      </div>

      <div className="space-y-6">
        <PasswordSection hasPassword={hasPassword} actions={{ changePassword, setPassword }} />
        <EmailSection currentEmail={user.email ?? ""} actions={{ changeEmail }} />
        <ConnectedAccountsSection identities={user.identities ?? []} />
      </div>
    </div>
  );
}
```

**Step 2: Verify the page renders**

Run: `pnpm dev`
Navigate to: `/member/account`
Expected: Page shows three cards — Password, Email, Connected Accounts

**Step 3: Commit**

```bash
git add src/app/\(portal\)/member/account/page.tsx
git commit -m "feat: add Account Settings page with password, email, and connected accounts"
```

---

### Task 9: Add Account Settings Link to Member Settings Hub

**Files:**
- Modify: `src/app/(portal)/member/settings/page.tsx`

**Step 1: Add Account Settings card**

In `src/app/(portal)/member/settings/page.tsx`, add a `KeyRound` icon import from lucide-react, then add a new card linking to `/member/account` in the grid (after the existing cards):

```tsx
{/* Account Settings */}
<Link href="/member/account">
  <div className="card h-full bg-base-100 shadow transition-colors hover:border-primary/50">
    <div className="card-body">
      <h2 className="card-title flex items-center gap-2">
        <KeyRound className="h-5 w-5" />
        Account
      </h2>
      <p className="text-base-content/60">Password, email, and connected accounts</p>
      <p className="text-base-content/60 text-sm">
        Change your password, update your email address, or manage connected social logins.
      </p>
    </div>
  </div>
</Link>
```

**Step 2: Verify**

Run: `pnpm dev`
Navigate to: `/member/settings`
Expected: New "Account" card appears in the grid, links to `/member/account`

**Step 3: Commit**

```bash
git add src/app/\(portal\)/member/settings/page.tsx
git commit -m "feat: add Account Settings card to member settings hub"
```

---

### Task 10: Build Verification

**Step 1: Run lint**

Run: `npx biome check src/components/user-menu.tsx src/app/\(portal\)/member/account/ src/app/\(portal\)/admin/layout.tsx src/app/\(portal\)/member/layout.tsx src/app/\(portal\)/member/settings/page.tsx`
Expected: No errors

**Step 2: Run tests**

Run: `pnpm test`
Expected: All tests pass (existing + new)

**Step 3: Run build**

Run: `pnpm run build`
Expected: Build succeeds with no errors

**Step 4: Manual smoke test**

1. Login as member → verify top-right user menu dropdown works
2. Click Account Settings → verify page loads with 3 cards
3. Test password change flow (if you have a password set)
4. Verify Connected Accounts shows Google/Apple with correct status
5. Switch to admin panel → verify user menu works there too
6. Mobile viewport → verify hamburger + user menu both work

**Step 5: Commit (if any fixes needed)**

```bash
git add -A
git commit -m "fix: address build verification issues"
```

---

### Task 11: Cleanup

**Step 1: Check if SignOutButton is still used anywhere**

Run: `npx grep -r "SignOutButton\|sign-out-button" src/ --include="*.tsx" --include="*.ts"`

If no remaining imports, the component can be left in place (it's a general utility) or removed if truly unused.

**Step 2: Final commit**

```bash
git add -A
git commit -m "chore: cleanup after account settings feature"
```
