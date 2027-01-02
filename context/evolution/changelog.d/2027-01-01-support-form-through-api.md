## 2027-01-01 — playaos.app/support works again, and serves camp sites

- The public support form had been sending through a Resend account that no longer exists, so it could not deliver anything. It now posts to a new anonymous endpoint, `POST /api/public/support-requests`, which queues the email for the platform owner's inbox like other PlayaOS mail. The recipient is the new private `SUPPORT_INBOX_EMAIL`, or `CONTACT_EMAIL` when that is unset, because `CONTACT_EMAIL` is shown publicly.
- The visitor is told the message was sent only after it is queued. A missing recipient, a disabled email queue or a failed enqueue returns 503 and is logged.
- Camp sites can send visitors to `https://playaos.app/support?camp=<slug>`. The email subject then starts with `[Support: <slug>]`. The slug is a label from the URL and is not checked against real camps.
- The endpoint allows 20 requests per 10 minutes per address, per API instance. All visitors to the form share the marketing server's addresses.
- Removed `sendPlatformEmail`, which only the support form used.
