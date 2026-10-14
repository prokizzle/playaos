# ADR-112: Durable custom-audience broadcast preparation

**Status**: Accepted
**Date**: 2026-10-13
**Context**: Custom audiences require up to two rate-limited provider calls per recipient. Preparing them inside the submission request can time out after committing a broadcast but before sending it (PLA-1376).

## Decision

Commit the custom-audience broadcast, recipient snapshot, rendered content and a pgmq dispatch message in one database transaction. Track preparation on the broadcast and each recipient. The request reports queued rather than sent. A service-only readiness check runs before any broadcast writes; custom submissions fail while dispatch is unconfigured or its cron entry is inactive.

A new `broadcast_preparation` queue invokes the existing authenticated Node job runner with a strict org/broadcast target. The Edge dispatcher reads a paired dedicated Vault alias (`broadcast_job_api_url`, `broadcast_job_dispatch_key`), or an already configured shared pair, through service-only access; credentials never enter queue messages. Node uses the existing per-camp integration resolver, including legacy encrypted credentials. This preserves the credential model while keeping retries on pgmq and its existing pg_cron invoker. The migration registers a disabled per-queue cron entry; deliberate activation follows deployment verification.

Each invocation prepares a bounded batch with abortable provider requests and records progress under a broadcast lock. A continuation drains remaining recipients. Creating contacts and adding segment membership are repeatable preparatory operations; a duplicate dispatch cannot send twice.

Create an unsent provider draft and persist its identifier before reserving the send. Commit a `send_pending` marker before making the send request. An interrupted or ambiguous send is reconciled through that same provider identifier; it is never automatically replaced with another send. Unresolved ambiguity remains visible for operator review. `sentAt` records provider acceptance, not proof of delivery.

Recipient preparation fails the broadcast visibly when the provider rejects a contact. It does not silently omit snapshot recipients or treat every 4xx as an address failure: authorization and configuration errors also use that range. Successful preparation checkpoints remain committed; retries are bounded by the queue policy and unresolved failures move to the DLQ for operator correction. Partial-audience sending would require an explicit product policy and user-visible skipped-recipient reporting.

Segment creation is not assumed to be exactly once. A lost creation response or process death before the local checkpoint can leave an unused provider segment; retries remain bounded and may create another. Segment names include the camp slug and broadcast UUID so operators can identify these artifacts. This is an accepted preparation-side recovery cost, not another sending path. Saving a returned ID sooner cannot recover an ID from a lost response, and a name lookup is not an atomic creation fence. Provider-supported segment idempotency has not been established; the [documented idempotency contract](https://resend.com/blog/engineering-idempotency-keys) concerns the email endpoint.

Existing preselected segments retain their current bounded request path. Existing broadcasts without preparation metadata are never adopted into the new worker.

## Rationale

The queue survives browser/request termination. The Node runner already supplies a machine-only key, a run lease, outcomes and error reporting (ADR-089), and can resolve every supported credential format. Keeping progress in the database makes retries resumable and keeps ambiguous sends from producing duplicates.

## Alternatives considered

- Keep the synchronous loop: exceeds the request budget and loses work after a committed row.
- Make the browser drive continuations: durable rows survive, but closing the browser stops the work.
- Add a second Node scheduler: duplicates existing queue and job-runner orchestration.
- Move credential decryption and rendering into Edge: duplicates Node integration/template logic and risks losing compatibility with existing encrypted credentials.
- Assume broadcast idempotency headers: the provider's documented email idempotency guarantee covers email endpoints; do not infer broadcast guarantees from SDK options.

## Connection tradeoff

One broadcast worker is admitted by the job lease. Its row-locked preparation transaction intentionally holds one connection for at most the 30-second provider-work budget, with individual calls bounded to 10 seconds, to fence duplicate preparation. Marketing context and credential reads occur before that transaction, so it never checks out a second global connection while locked. The Node job has a separate Next route from public API traffic; local single-process servers still have a three-connection pool. Short reservation/CAS phases would require a new processing-lease and stale-owner recovery protocol; introduce that separately if measured contention warrants it, preserving send fencing.

## Submission bound

Custom snapshots support at most 5,000 nonempty-email recipients. Read limit+1 and reject oversized audiences before writes; do not silently truncate. Five bound fields per recipient stay below PostgreSQL parameter limits. Larger audiences use preconfigured provider segments.

## Operational requirements

Apply the migration before deploying the API and queue consumer. Verify the API dispatch URL/key (dedicated aliases may point at the same Node key without populating shared cron secrets), Node route, per-camp sender and queue drain before accepting custom-audience sends. The dormant cron entry is not activated by migration. Deployment does not authorize job arming or the Waffles backend flip. Tests use mocks/local services and send no real mail.

## Related

- [Deployment and recovery](../runbooks/broadcast-preparation.md)

- [ADR-045: Queue package](045-queue-package-extraction.md)
- [ADR-053: Integration credentials](053-encrypt-integration-credentials-at-rest-vault.md)
- [ADR-069: Queue worker](069-queue-worker-vault-and-loud-failure.md)
- [ADR-089: Node job runner](089-node-scheduled-jobs-invoked-by-pg-cron.md)
- [Context decision](../../context/decisions/052-durable-broadcast-preparation.md)
- [Communications](../../context/intent/feature-communications.md)
- [Resend broadcast send](https://resend.com/docs/api-reference/broadcasts/send-broadcast)
- [Resend email idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys)
