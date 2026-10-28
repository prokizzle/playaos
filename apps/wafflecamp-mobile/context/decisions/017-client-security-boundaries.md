# Decision: Native client security boundaries

## Decision

Use the server-issued `user_role` claim from the Supabase SDK session, or a server profile lookup, for client routing and notification selection. Ignore both metadata role shortcuts. Unknown/failed role lookups fail closed, and request revisions prevent old lookups overwriting newer sessions or role claims. APIs and RLS remain responsible for server authorization.

Legacy Google sign-in uses PKCE and S256 on the existing callback and Supabase project. Await SDK initialization before creating a verifier; use its flow ID for exchange. Existing Expo Crypto supplies native cryptographic randomness. Hermes need not expose `crypto.subtle`, so hash the SDK's locally generated plain challenge with Expo Crypto before opening the browser. Never send that plain challenge or accept bearer tokens from a callback. A real-SDK test with mocked native storage/browser starts without Web Crypto and with a stale session, checks the S256/verifier binding, and restores the session. This does not activate the separate canonical native auth client.

Disable Sentry screenshots, view hierarchy, structured logs and performance traces. Keep error reporting with pseudonymous ID and operation context, removing raw extras, breadcrumb contents, request credentials, headers, cookies, bodies and query/fragment values. Supabase integration retains errors without query tracing or breadcrumbs. Tests exercise the actual transport callbacks.

Disable Android application backup to prevent the plaintext MMKV cache entering cloud backup. Preserve existing offline cache and pending edits; no storage migration or deletion is introduced. Verify generated AndroidManifest.xml and retain the normal fingerprint policy. This setting requires a newly built native binary; source import is not release acceptance.

Sign-out handles resolved SDK errors as well as thrown errors. The pinned auth-js SDK removes the persisted session even when the logout endpoint fails; a real-SDK regression verifies secure-storage removal and a new client starting signed out after HTTP503. Before completing the app logout, check the SDK session again; retain recovery and show an error if storage still contains a session.

Document previews sanitize HTML through the browser/native-safe `xss` allowlist, retaining contract formatting while dropping executable elements, embedded resources, event handlers and author styles. The inline WebView disables JavaScript, DOM storage and file access and uses a `default-src 'none'` CSP. Every navigation goes through the request gate: only `about:blank` stays inside, top-level HTTP(S) links open externally, and file/data/custom schemes are rejected. Signed-file previews also disable scripts and local-file access. Neither a unit test nor an Expo export proves device-level WebView acceptance.

Private reviewer credentials must not be tracked or included in EAS uploads. The original import scanner missed a plaintext password in review notes; exclude that directory and replace secret copies throughout filtered source history. Rebuild only this feature branch against the unchanged PlayaOS base and cleaned source parent, and replace its archive tag. Previous upstream/cached objects can remain accessible, so history cleanup does not replace revoking account access. The legacy write freeze remains enabled; never weaken it silently to rotate a password.

## Evidence and verification

- [Role store](../../stores/auth-store.ts) and its regression tests
- [Google sign-in](../../lib/auth/google.ts) and [SDK/storage regression](../../__tests__/lib/auth/google-pkce-storage.test.ts)
- [Diagnostics policy](../../lib/sentry.ts)
- [Native configuration](../../app.json)
- Native/device/provider acceptance remains separate from unit tests, prebuild and exports.

- [Logout SDK/storage regression](../../__tests__/lib/auth/sign-out-storage.test.ts)
- [Document HTML boundary](../../lib/document-html.ts) and [WebView regression](../../__tests__/components/member/document-preview.test.tsx)

## Related

- [Authentication intent](../intent/feature-authentication-and-account.md)
- [Documents intent](../intent/feature-documents.md)
- [Secure session storage](../knowledge/patterns/secure-session-storage.md)
- [Offline intent](../intent/feature-offline-use.md)
- [Auth/backend boundary](002-auth-and-backend-boundaries.md)
- [Native integrations](007-native-integrations.md)
- [Workspace import](016-workspace-import.md)
- [Root ADR-127](../../../../docs/decisions/127-wafflecamp-mobile-workspace.md)

## Status

- **Created:** 2026-10-27
- **Status:** Accepted — review hardening authorized in PR #2194.

## Further review outcome — 2026-10-28

Push token acquisition is generation-bound to the authenticated identity. Logout blocks new registration for that identity and invalidates pending acquisition, then serializes its final clear after any server write already in flight. Permission prompts cannot hold logout open. Session refresh cannot unblock registration; a real identity transition starts a new cycle. Deferred acquisition/write and account-switch regressions verify ordering and queue recovery after failure.

Account deletion explicitly opens the configured member website deletion flow. The native client sends no DELETE to the public page, forwards no bearer token through the URL, and neither claims deletion nor signs out merely because a browser visit finished. Both member and applicant confirmations explain the handoff and retain browser-error retry. This does not reactivate the frozen legacy deletion function or activate canonical native auth.

## Cold-restart replay assessment

The body-only Copilot assessment identified unowned bike/shift entries despite its No open issues label. [Offline state decision](003-state-cache-and-offline.md) now requires persisted subject/API/auth-project context for these and analogous shelter responses, plus pinned credentials through dispatch and refresh. Historical unowned entries remain intact without automatic reassignment. Integration regressions reproduce the original cross-account writes and verify cancellation, retry and replacement-account session preservation.

## Member route authorization — 2026-10-28

AuthGate redirects applicant member deep links; the member layout requires a restored session and verified member/admin role before onboarding hooks run. Role changes remove the member subtree immediately. Member onboarding loading/error states no longer mount the member stack. The canonical website member API also checks the verified role before camp reads/writes; application/account endpoints explicitly retain applicant access. Regression tests exercise both actual layouts and a bearer-authenticated shelter join. Legacy backend activation and production freeze remain unchanged.
