# Legacy Apple notification rollout

The primary App ID notification endpoint was blank on 2026-10-21 (owner verified).
Do not register a handler based only on source tests. Keep the production backend unchanged.

1. Apply reviewed migrations `00304_revoke_apple_user_sessions.sql` and
   `00305_allow_inactive_application_profiles.sql` through the approved database
   release process, before deploying the Edge function. Repository instructions prohibit direct
   remote `supabase db push`. Regenerate local DB types after applying locally.
2. Verify service-role execution grants, banned-user precondition and real Auth session/refresh
   token cascades. Local pgTAP: `supabase test db supabase/tests/apple_session_revocation_test.sql`.
   Also run `supabase test db supabase/tests/apple_profile_deactivation_test.sql` to verify
   current-year applicants can be deactivated without weakening other status pairs. Tests roll back all fixtures; never use a real member for the acceptance probe.
3. Deploy all files under `supabase/functions/apple-auth-webhook` with `verify_jwt=false`.
   Apple authenticates with its own signed payload, not a Supabase bearer JWT.
4. Verify `APPLE_CLIENT_ID` matches Apple's actual notification audience for the configured
   primary App ID. Do not infer it from the marketing domain or copy another project's value.
5. Only after those checks, register
   `https://exampleprojectrefbbb.supabase.co/functions/v1/apple-auth-webhook`
   in Apple Developer, and run an explicitly authorized test-account notification. Record signature
   acceptance, correct account/profile deactivation, lost refresh capability, other-user isolation,
   and retry/repeat behavior. JSON is Apple's notification format; form bodies remain supported.
6. Retain the legacy identity owner while installed clients still use it. Before sharing the same
   Apple client across both stores, review notification routing again. A migrated email account is
   not an Apple identity and must not be revoked by guessed email linkage.

Bad bodies/signatures return 400; missing config, Apple JWKS outages and cleanup failures return
500. Relay-email toggles do not disable accounts. Responses and operational logs omit payloads,
Apple subjects and member identifiers. Removing sessions prevents refresh; already-issued stateless
access tokens can survive until expiry, so profile authorization remains necessary.

Reference: [Decision 020](../../context/decisions/020-legacy-apple-revocation.md), PLA-1384.
