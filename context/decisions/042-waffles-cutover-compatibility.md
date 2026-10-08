# Decision: Preserve workflows across the Waffles cutover

Member requests remain bound to their session. Anonymous signed links use narrow capability facades, not a general system client. Writes preserve transactional state, notification behavior, contract content, original photos, and camp-year semantics. Pending shelter payer requests have dedicated storage and require an explicit import year.

Later fixes added these rules (ADR-101 notes, 2026-10-07):
- Interviewer calendar feed tokens live in a server-only table, not on `profiles`.
- The base-dues fee tier is named `base_dues`.
- `email_retries` is the only retry system, and imported email logs are evidence only ([ADR-051](../../docs/decisions/051-email-retry-resend.md)).
- The Givebutter discount-cleanup consumer resolves the API key through a `service_role`-only SECURITY DEFINER RPC ([ADR-053](../../docs/decisions/053-encrypt-integration-credentials-at-rest-vault.md)).
- Provider and email calls run outside row locks.

See [ADR-101](../../docs/decisions/101-waffles-cutover-compatibility.md).

## Related

- [Public API and embeds](../intent/feature-public-api-and-embeds.md)
- [Membership lifecycle](../intent/feature-membership-lifecycle.md)
- [Multi-tenancy](../intent/feature-multi-tenancy.md)
- [Dues and payments](../intent/feature-dues-and-payments.md)
