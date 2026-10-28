# Pattern: Authenticated API request boundary

## Description
Keep Bearer headers, refresh/retry, response parsing and error classification in the shared API client.

## When to Use
Calling an authenticated member endpoint through the current runtime API client.

## Pattern
Hooks call api.get/post/patch/delete/upload. The request wrapper retries one 401 with a fresh token. Missing-session races do not force logout; rejected credentials do. Uploads that can retry use a FormData factory. This wrapper is still legacy-authenticated; the separate native OAuth client is not its token source.

## Example
Excerpt from [lib/api.ts](../../../lib/api.ts):

```typescript
  if (response.status === 401) {
    const { token: freshToken, sessionMissing } = await refreshAccessToken();
    if (!freshToken) {
      // sessionMissing → a request raced ahead of sign-in; don't sign out (that
      // would bounce an in-progress sign-in). A rejected refresh token is a real
      // expiry → sign out so AuthGate routes to login.
      await failSessionExpired(!sessionMissing);
    }
```

## Files Using This Pattern
- [lib/api.ts](../../../lib/api.ts)
- [hooks/use-application.ts](../../../hooks/use-application.ts)
- [hooks/use-documents.ts](../../../hooks/use-documents.ts)
- [hooks/use-profile-photo.ts](../../../hooks/use-profile-photo.ts)

## Related
- [Decision: Runtime authentication and mixed data access](../../decisions/002-auth-and-backend-boundaries.md)
- [Feature: Sign-in and account management](../../intent/feature-authentication-and-account.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Examples are verbatim excerpts of the existing source, not new implementations.
