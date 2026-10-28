# Password Auth Toggle — Design

## Problem

The sign-in screen gates password authentication behind `__DEV__`, making it unavailable in production. App Store reviewers need password-based test accounts to review the app across roles (admin, member, applicant). Maestro e2e tests also rely on password auth.

## Solution

Replace the `__DEV__` gate with a toggle that lets users switch between OTP and password sign-in. OTP remains the default.

## UI Behavior

### Default (OTP mode)

```
[Email Field]
[Send Verification Code]     <- primary button
"I have a password"           <- subtle text link
```

### After tapping "I have a password" (Password mode)

```
[Email Field]
[Password Field]              <- appears, replaces OTP button
[Sign In]                     <- primary button
"Email me a code instead"    <- text link to swap back
```

Social buttons (Apple/Google), the "or" divider, the email field, and the footer remain unchanged in both modes.

## Implementation

In `app/(auth)/sign-in.tsx`:

1. Add `authMode` state: `'otp' | 'password'` (default `'otp'`)
2. Remove the `__DEV__` conditional around password field and button
3. Conditionally render OTP button or password field+button based on `authMode`
4. Add toggle link below the primary action that flips `authMode`
5. Reuse existing `handlePasswordSignIn` and `handleEmailOTP` functions

## Linear Issues

- **WAF-57** — Add password sign-in toggle to login screen (Mobile, High)
- **WAF-58** — Add App Store reviewer test account credentials (Mobile, High, blocked by WAF-57)
- **WAFW-57** — Add password authentication as a sign-in option (Web, Medium)
