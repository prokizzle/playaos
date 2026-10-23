# Member Account Settings Design

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement the corresponding plan task-by-task.

**Goal:** Add a top-right user menu dropdown (View Profile, Account Settings, Sign Out) to both admin and member layouts, and build an Account Settings page for password, email, and connected social login management.

**Architecture:** A shared `UserMenu` client component renders in a persistent top navbar across both layouts. The Account Settings page at `/member/account` is a single page with three card sections. Supabase client-side APIs handle OAuth linking; server actions handle password and email changes.

**Tech Stack:** Next.js, Supabase Auth (`getUserIdentities`, `linkIdentity`, `unlinkIdentity`, `updateUser`), DaisyUI dropdown/cards, existing Avatar component.

---

## 1. UserMenu Component

**File:** `src/components/user-menu.tsx` (client component)

**Props:**
- `name: string` — display name
- `email: string` — for avatar fallback
- `photoUrl?: string | null` — profile photo
- `isAdmin: boolean` — reserved for future admin-specific menu items

**Behavior:**
- Renders existing `Avatar` (size `sm`) + truncated name
- DaisyUI `dropdown dropdown-end` anchored to the right side of the top navbar
- Menu items:
  - View Profile → `/member/profile`
  - Account Settings → `/member/account`
  - Divider
  - Sign Out → `supabase.auth.signOut()` + redirect to `/login`

## 2. Layout Changes

### Both Layouts (admin + member)

- Current mobile-only navbar becomes visible on **all screen sizes**
- Add `<UserMenu>` to the right side of the navbar
- Remove from sidebar: user name text and `<SignOutButton>`
- Add `photo_url` to the existing profile select query
- Keep all existing sidebar nav links

### Navbar structure:
```
[hamburger (mobile only)]   [Title/Logo]   [spacer]   [Avatar+Name dropdown]
```

### Files modified:
- `src/app/(portal)/admin/layout.tsx`
- `src/app/(portal)/member/layout.tsx`

## 3. Account Settings Page

**Route:** `src/app/(portal)/member/account/page.tsx` (server component)

Data fetching: `supabase.auth.getUser()` provides `user.identities` array, which reveals connected providers and whether a password (email identity) exists.

### Card 1: Password

**Has password (email identity exists):**
- "Change Password" form: current password, new password, confirm
- Server action verifies current password via `signInWithPassword()`, then calls `updateUser({ password })`

**No password (OAuth-only user):**
- "Set Password" form: new password, confirm (no current password field)
- Server action calls `updateUser({ password })` directly

### Card 2: Email

- Displays current email (read-only)
- "Change Email" form: new email input + Save button
- Server action calls `updateUser({ email: newEmail })`
- Shows info alert: "Confirmation link sent to [new email]. Your email will update after you confirm."
- No DB changes needed — Supabase handles confirmation, existing auth trigger syncs `profiles.email`

### Card 3: Connected Accounts

- Lists each provider (Google, Apple) with connection status
- **Connected:** provider name + connected email + Disconnect button
- **Not connected:** provider name + Connect button
- **Connect:** client-side `supabase.auth.linkIdentity({ provider })` (handles OAuth redirect)
- **Disconnect:** client-side `supabase.auth.unlinkIdentity(identity)`
- **Guard:** Disable Disconnect when only one identity remains. Tooltip: "You must have at least one sign-in method"

### Client components:
- `PasswordSection` — form with validation
- `EmailSection` — form with confirmation feedback
- `ConnectedAccountsSection` — provider list with connect/disconnect buttons

## 4. Server Actions

**File:** `src/app/(portal)/member/account/actions.ts`

### `changePassword(currentPassword, newPassword)`
- Uses `withErrorHandling()`, returns `Result<T>`
- Validates current password via `signInWithPassword()`
- Calls `updateUser({ password: newPassword })`

### `setPassword(newPassword)`
- Uses `withErrorHandling()`, returns `Result<T>`
- Calls `updateUser({ password: newPassword })` directly
- Only callable when no email identity exists

### `changeEmail(newEmail)`
- Uses `withErrorHandling()`, returns `Result<T>`
- Calls `updateUser({ email: newEmail })`
- Returns success message about confirmation email
- Calls `invalidate.memberProfile()` (for eventual sync)

## 5. Error Handling

**Password:**
- Wrong current password → "Current password is incorrect"
- Too short → client-side validation (min 8 chars)
- Mismatch → client-side validation before submit

**Email:**
- Invalid format → client-side `type="email"` validation
- Already in use → "This email is already associated with another account"
- Rate limited → "Please wait before requesting another email change"

**Connected accounts:**
- Last identity → Disconnect button disabled with tooltip
- Already linked elsewhere → "This account is already linked to a different user"
- Popup blocked → user can retry

**General:**
- Server actions use `withErrorHandling()` + `Result<T>`
- Loading states on all submit buttons
- Errors shown inline on forms

## 6. Cache Invalidation

- `invalidate.memberProfile()` after email change
- No new invalidation paths needed — `/member/account` is a new page, added to the existing invalidation module if needed later

## 7. Components Not Changing

- Existing `Avatar` component — reused as-is
- Existing `AdminNav` and `MemberNav` — unchanged
- Existing password reset flow (`/auth/reset-password`) — still works independently
- Sidebar navigation structure — only name + sign-out removed
