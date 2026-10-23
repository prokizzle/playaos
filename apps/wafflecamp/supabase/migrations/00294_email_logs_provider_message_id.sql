-- Give email_logs a join key back to the sending provider.
--
-- Resend delivery webhooks identify the message by its Resend id (data.email_id),
-- but nothing in email_logs records it: email-drain POSTs to Resend and discards
-- the response body. With no key, the webhook handler could only ever update
-- email_broadcast_recipients (matched on broadcast_id + address), so transactional
-- mail — interview invites, payment confirmations, application decisions, ~70% of
-- volume — had nowhere to land and stayed at status 'sent' forever.
--
-- The SES path never needed this: SNS echoes back the emailLogId we put in the
-- message tags. Resend has no equivalent, so we store its id at send time.

ALTER TABLE public.email_logs
  ADD COLUMN IF NOT EXISTS provider_message_id text;

COMMENT ON COLUMN public.email_logs.provider_message_id IS
  'Provider-assigned message id (Resend data.email_id). Set by email-drain on a successful send; used by the Resend webhook to resolve delivery events back to this row.';

-- Webhook lookups are single-row by exact id, and the handler reads them with
-- maybeSingle() — which errors outright if two rows ever share an id. Resend
-- assigns one id per accepted message, so enforce that rather than assume it.
--
-- Partial: rows predating this column, and any that never reached the provider,
-- stay NULL and out of the index (Postgres would treat multiple NULLs as
-- distinct anyway, but the predicate keeps the index small).
CREATE UNIQUE INDEX IF NOT EXISTS email_logs_provider_message_id_idx
  ON public.email_logs (provider_message_id)
  WHERE provider_message_id IS NOT NULL;
