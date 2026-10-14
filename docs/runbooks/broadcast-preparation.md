# Custom-audience broadcast preparation

Custom audiences are accepted only when the queue invoker is enabled and dispatch credentials are present. Before setup, submissions fail without creating broadcast rows or messages. Accepted custom audiences are queued; preselected segments retain their existing send path. See [ADR-112](../decisions/112-durable-broadcast-preparation.md).

## Deployment order

1. Apply `20261013175807_pla1376_broadcast_preparation.sql` and its companion `20261013205757_pla1376_validate_broadcast_preparation.sql` through the normal migration deployment. The checks are added without scanning under the initial lock, then validated in a separate transaction. The existing broadcast recipient index serves bounded reads. It adds columns, a queue and a service-only configuration getter; it registers a disabled `process-broadcast_preparation` cron entry and creates no credential value.
2. Deploy the API with the targeted `broadcast-preparation` Node job. It uses the existing `SCHEDULED_JOBS_KEY` authentication and run ledger.
3. Verify a paired Vault dispatch configuration. Prefer `broadcast_job_api_url` and `broadcast_job_dispatch_key`; the key must match the Node runner and be at least 32 characters. If neither dedicated alias exists, the getter uses an already configured `api_base_url`/`scheduled_jobs_key` pair. A partially configured dedicated pair fails loudly. Do not populate shared cron secrets merely to enable broadcasts: that can activate unrelated schedules.
4. Deploy the updated `process-queue` Edge function and verify the dormant cron entry targets `broadcast_preparation`. Activate only that entry after the Node route and credentials are verified and custom-audience use is authorized; no additional scheduler is required. The queue lease is 120 seconds; the Node dispatch request is bounded to 70 seconds and preparation has a 30-second budget.
5. Deploy frontend feedback before enabling custom-audience use. Check a consented test audience in a non-production camp, including continuation and provider rejection; code tests alone are not a delivery receipt.

## Outcomes and recovery

- `queued`/`preparing`: work is pending; recipient `prepared_at` records durable progress.
- `ready`: the existing provider draft has been saved and is eligible for the send reservation.
- `send_pending`/`uncertain`: dispatch may have been accepted. The worker waits two minutes, then reads the existing provider broadcast. It never automatically resends an uncertain draft.
- `sent`: provider acceptance was recorded, not proof of delivery.
- `failed`: preparation or a definitive provider rejection failed. Queue retries reuse recorded progress and the existing draft.

Inspect the job ledger, queue/DLQ and broadcast preparation error together. An uncertain draft that still reports unsent requires operator reconciliation against the provider; do not clear its marker or enqueue a new broadcast without establishing whether the original send was accepted. A lost queue acknowledgement may duplicate dispatch, but locks and the send marker prevent a second send. Existing broadcasts with null preparation metadata are not adopted.

A permanent contact rejection intentionally stops preparation instead of silently dropping the recipient. The broadcast preparation error and job failure record the provider status; the queue retry policy eventually moves unresolved failures to the DLQ. Inspect the first still-unprepared recipient in snapshot order together with the provider response and integration credentials; a 4xx may be a credential/configuration failure rather than an invalid address. Resolve that cause before operator-controlled replay. Do not mark a rejected recipient prepared or assume the remaining audience was sent. Any recipient exclusion needs an explicit audience decision, not an automatic skip.

A lost segment-creation response can leave unused provider segments named `[camp-slug] <broadcast UUID>`. This does not bypass the saved provider-broadcast/send marker or send duplicate mail. After preparation is paused and no invocation is active, compare matching provider segments with the recorded `preparation_data.segmentId` and all provider broadcast references. Delete only confirmed unused segments; preserve the recorded segment and any segment referenced by a provider draft or send. Do not infer that a timed-out request failed, delete an in-use segment, or retry a send as part of artifact cleanup. Segment creation is not guaranteed exactly once.

This implementation does not activate production mail, shared scheduled jobs, or the Waffles backend flip. Those operations need their own deployment and delivery receipts.
