# Anti-pattern: Pathname exceptions in persistent layouts

## Problem
A server layout reads the initial pathname and skips onboarding for account settings. Client navigation reuses that layout: leaving settings can retain the exception, and entering settings can retain an old gate. Direct component-call tests do not exercise that cache lifecycle.

## Use Instead
Keep credential settings outside the gated route hierarchy. The portal uses `app/account/settings/page.tsx`; the old member-settings URL redirects there in authenticated middleware. The settings navigation targets the independent route, and other settings links mount the member layout normally. Preserve rotated cookies and callback query parameters when redirecting.

## Related
- [Decision: Authentication and session model](../../decisions/004-authentication.md)
- [Feature: Authentication](../../intent/feature-authentication.md)

## Status
- **Created**: 2026-10-18
- **Status**: Active
