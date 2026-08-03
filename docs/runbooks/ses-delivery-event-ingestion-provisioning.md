# Runbook — Provision SES delivery-event ingestion (PLA-798)

> **Provisioned in prod 2026-08-03** (account `<aws-account-id>`, `us-east-1`) with one
> deviation: the SES side pre-existed under different names — configuration set
> **`playaos-production`** (not `playaos-email`) already had an event destination
> publishing to SNS topic `playaos-ses-events`. Only the SQS half was missing and
> was created per steps 3–5 (queue + DLQ, redrive 5, visibility 60s, topic-scoped
> queue policy, raw-delivery subscription). Consumer creds are IAM user
> `ses-sender` (inline policy `playaos-ses-events-consume`); provisioning identity
> is `playaos-ses-admin` (local AWS profile `ses`). Env values are live in Edge
> secrets: `SES_EVENTS_SQS_URL`, `AWS_SES_ACCOUNT_ID`, and
> `SES_CONFIGURATION_SET=playaos-production`.

Real-AWS provisioning for the SES → SNS → SQS event pipeline consumed by the
`process-ses-events` edge function. Produces the three env-var values the feature reads.
Ship-dark until these are set. See ADR-049 + `docs/superpowers/specs/2026-07-02-ses-delivery-event-ingestion-design.md`.

> Run in the **target AWS account** (the one whose SES sends PlayaOS email). The `aws` CLI
> must be authenticated for that account. Validate in a non-prod account first. This
> mirrors the LocalStack block in `scripts/setup-local.sh` but targets real AWS and adds the
> SES event destination + the SNS→SQS queue policy that LocalStack does not require.

## 0. Context

```bash
export AWS_REGION=us-east-1                       # must match AWS_REGION used by the send + consumer creds
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
CONFIG_SET=playaos-email
TOPIC_NAME=playaos-ses-events
QUEUE_NAME=playaos-ses-events
DLQ_NAME=playaos-ses-events-dlq
```

## 1. SES v2 configuration set

```bash
aws sesv2 create-configuration-set --configuration-set-name "$CONFIG_SET" --region "$AWS_REGION"
```

## 2. SNS topic (+ allow SES to publish)

```bash
TOPIC_ARN=$(aws sns create-topic --name "$TOPIC_NAME" --region "$AWS_REGION" \
  --query TopicArn --output text)
```

The default SNS topic policy is owner-only — SES (`ses.amazonaws.com`) cannot publish to it,
so **without this the config-set event destination silently emits nothing** (the #1 cause of
"wired everything, no events"). Grant it:

```bash
aws sns set-topic-attributes --topic-arn "$TOPIC_ARN" --region "$AWS_REGION" \
  --attribute-name Policy --attribute-value "$(cat <<JSON
{"Version":"2012-10-17","Statement":[{
  "Sid":"AllowSESPublish","Effect":"Allow","Principal":{"Service":"ses.amazonaws.com"},
  "Action":"SNS:Publish","Resource":"$TOPIC_ARN",
  "Condition":{"StringEquals":{"aws:SourceAccount":"$ACCOUNT_ID"}}}]}
JSON
)"
```

## 3. SQS DLQ + events queue (redrive maxReceiveCount 5, visibility 60s)

```bash
DLQ_URL=$(aws sqs create-queue --queue-name "$DLQ_NAME" --region "$AWS_REGION" \
  --query QueueUrl --output text)
DLQ_ARN=$(aws sqs get-queue-attributes --queue-url "$DLQ_URL" --region "$AWS_REGION" \
  --attribute-names QueueArn --query 'Attributes.QueueArn' --output text)

QUEUE_URL=$(aws sqs create-queue --queue-name "$QUEUE_NAME" --region "$AWS_REGION" \
  --attributes "{\"VisibilityTimeout\":\"60\",\"RedrivePolicy\":\"{\\\"deadLetterTargetArn\\\":\\\"$DLQ_ARN\\\",\\\"maxReceiveCount\\\":\\\"5\\\"}\"}" \
  --query QueueUrl --output text)
QUEUE_ARN=$(aws sqs get-queue-attributes --queue-url "$QUEUE_URL" --region "$AWS_REGION" \
  --attribute-names QueueArn --query 'Attributes.QueueArn' --output text)
```

> **Visibility-timeout invariant** (spec): `VisibilityTimeout × maxReceiveCount` (here 60×5 =
> 300s) must comfortably exceed worst-case send→`email_logs`-write latency, so a valid event
> is never DLQ'd before its log row exists.

## 4. Allow the SNS topic to send to the SQS queue

```bash
aws sqs set-queue-attributes --queue-url "$QUEUE_URL" --region "$AWS_REGION" --attributes Policy="$(cat <<JSON
{"Version":"2012-10-17","Statement":[{
  "Sid":"AllowSNSToSQS","Effect":"Allow","Principal":{"Service":"sns.amazonaws.com"},
  "Action":"sqs:SendMessage","Resource":"$QUEUE_ARN",
  "Condition":{"ArnEquals":{"aws:SourceArn":"$TOPIC_ARN"}}}]}
JSON
)"
```

## 5. Subscribe the queue to the topic with raw message delivery

```bash
aws sns subscribe --topic-arn "$TOPIC_ARN" --protocol sqs \
  --notification-endpoint "$QUEUE_ARN" --region "$AWS_REGION" \
  --attributes '{"RawMessageDelivery":"true"}'
```

Raw delivery makes the SQS message body the SES event JSON directly (the consumer also
tolerates the SNS envelope as a fallback).

## 6. Point the config set's event destination at the topic

```bash
aws sesv2 create-configuration-set-event-destination \
  --configuration-set-name "$CONFIG_SET" \
  --event-destination-name sns-delivery-events \
  --event-destination "{\"Enabled\":true,\"MatchingEventTypes\":[\"DELIVERY\",\"BOUNCE\",\"COMPLAINT\",\"REJECT\"],\"SnsDestination\":{\"TopicArn\":\"$TOPIC_ARN\"}}" \
  --region "$AWS_REGION"
```

(`MatchingEventTypes` are the SES v2 UPPER_CASE enums. `OPEN`/`CLICK` are intentionally
excluded — engagement tracking is PLA-799.)

## 7. IAM — consumer permissions

The consumer signs SQS calls with the existing SES creds (`AWS_ACCESS_KEY_ID_SES` /
`AWS_SECRET_ACCESS_KEY_SES`). Grant that principal `sqs:ReceiveMessage` +
`sqs:DeleteMessage` on the events queue (and `sqs:GetQueueAttributes` for tooling):

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"],
    "Resource": "arn:aws:sqs:<region>:<account-id>:playaos-ses-events"
  }]
}
```

Attach via `aws iam put-user-policy` / `put-role-policy` to whichever principal owns those
keys. The send principal must also be allowed to use the config set (default for the account
that owns it).

## 8. Set the edge-function env vars

```bash
echo "SES_CONFIGURATION_SET=$CONFIG_SET"
echo "SES_EVENTS_SQS_URL=$QUEUE_URL"
echo "AWS_SES_ACCOUNT_ID=$ACCOUNT_ID"

# Apply to the Supabase Edge Function secrets (build-time-independent; effective next invocation):
supabase secrets set \
  SES_CONFIGURATION_SET="$CONFIG_SET" \
  SES_EVENTS_SQS_URL="$QUEUE_URL" \
  AWS_SES_ACCOUNT_ID="$ACCOUNT_ID"
```

The `process-ses-events` cron (migration `…_schedule_process_ses_events.sql`) begins draining
once `SES_EVENTS_SQS_URL` is set; the send consumer begins emitting events once
`SES_CONFIGURATION_SET` is set.

## 9. Smoke test

1. Send one email through the queued path.
2. Confirm a new `email_logs` row with a non-null `ses_message_id` and `status='sent'`.
3. Within ~1–2 min it should transition to `status='delivered'` (`delivered_at` set).
4. Force a bounce via the SES simulator (`bounce@simulator.amazonses.com`): expect
   `status='bounced'`, `bounce_type='Permanent'`, and a `suppressed_addresses` row.

## Teardown

```bash
aws sesv2 delete-configuration-set-event-destination --configuration-set-name "$CONFIG_SET" --event-destination-name sns-delivery-events --region "$AWS_REGION"
aws sesv2 delete-configuration-set --configuration-set-name "$CONFIG_SET" --region "$AWS_REGION"
aws sns delete-topic --topic-arn "$TOPIC_ARN" --region "$AWS_REGION"
aws sqs delete-queue --queue-url "$QUEUE_URL" --region "$AWS_REGION"
aws sqs delete-queue --queue-url "$DLQ_URL" --region "$AWS_REGION"
# unset the three edge-function secrets
```
