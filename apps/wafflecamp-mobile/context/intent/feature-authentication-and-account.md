# Feature: Sign-in and account management

## What
People can sign in, stay signed in when reopening the app, sign out, and request account deletion. Members and applicants are directed to the appropriate experience; an account-loading failure offers recovery.

## Why
Give camp participants access to their own information and a clear way to leave the app or remove an account.

## Acceptance Criteria
- [x] Email sign-in and available social sign-in options are presented to the user.
- [x] Returning users are routed according to their account role.
- [x] Account-loading failures offer retry and sign-out actions.
- [x] Settings and applicant Status explicitly hand off account-deletion requests to the member website; browser return never claims deletion.

## Related
- [Project Intent](project-intent.md)
- [Decision: Runtime authentication and mixed data access](../decisions/002-auth-and-backend-boundaries.md)
- [Decision: Native permissions, notifications, and lifecycle handling](../decisions/007-native-integrations.md)
- [Pattern: Authenticated API request boundary](../knowledge/patterns/authenticated-api.md)
- [Pattern: Chunked and serialized secure storage](../knowledge/patterns/secure-session-storage.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.

## Review hardening — 2026-10-27

Sign-out awaits best-effort push-token removal while the legacy authenticated user is still available, before the auth event clears the store. Provider logout errors are logged; the pinned SDK removes saved credentials. Verify the SDK session is gone before completing local logout, and offer retry if storage removal failed. Regression tests simulate the auth event and a pending token update. Native authentication activation remains separate.

## Client security review outcome — 2026-10-27

[Client security boundaries](../decisions/017-client-security-boundaries.md) records trusted role resolution, legacy S256 sign-in, diagnostic data minimization and Android backup exclusion. Existing account/data services and canonical native activation gates remain separate.

## Account deletion handoff — 2026-10-28

Member Settings and applicant Status explain that deletion continues on the member website, where identity and deletion are confirmed. A browser return does not mean the account was deleted or sign out the native session. Browser failures remain visible and retryable. The website owns its authenticated deletion policy and production freeze.

## Member route authorization — 2026-10-28

AuthGate redirects applicant member deep links; the member layout requires a restored session and verified member/admin role before onboarding hooks run. Role changes remove the member subtree immediately. Member onboarding loading/error states no longer mount the member stack. The canonical website member API also checks the verified role before camp reads/writes; application/account endpoints explicitly retain applicant access. Regression tests exercise both actual layouts and a bearer-authenticated shelter join. Legacy backend activation and production freeze remain unchanged.
