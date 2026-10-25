# ADR-0002: Interest form persists via server-action stub, not a backend

- Status: Superseded by [ADR-123](../../../../docs/decisions/123-brc-application-receipts-and-reconciliation.md) for canonical application acceptance; retained as imported history.
- Date: 2026-05-14
- Tags: forms, persistence, backend

## Context

The interest form is the primary conversion target on the landing page. It
needs to:

1. Validate user input.
2. Persist the application somewhere the camp organizers can read it.
3. Reply to the user with success/error inline.

Options considered:

| Option | Pros | Cons |
|---|---|---|
| Next.js Server Action + storage | Same-origin, no CORS, type-safe, progressive enhancement, full control | Requires choosing + integrating a storage backend |
| Tally / Typeform embed | Zero backend, free tier covers low volume | Off-brand styling, third-party data residency, harder to evolve |
| `mailto:` link | Trivially simple | No validation, no record, fails on devices without mail clients |

Choosing the storage backend (Resend → camp inbox, Notion/Airtable row,
Postgres, Google Sheets append, …) is a separate decision that touches keys,
billing, and ownership of camp data. It is **not** blocking page launch.

## Decision

Ship the page with a **Next.js Server Action stub** that:

- Validates server-side (required fields, email shape, enum membership for
  burnYears/skill/housing).
- Includes a honeypot field for bot filtering.
- On success, **logs the submission to `console.log`** with a clear
  `TODO(persistence)` comment marking the exact insertion point.
- Returns a typed `InterestFormState` so client UX (errors, success) works
  end-to-end today.

The persistence choice is deferred to a follow-up decision; the action's
signature stays stable so the storage adapter is a drop-in.

## Consequences

**Positive**

- Page is shippable today without picking a storage vendor.
- Validation, UX, and error handling are real and tested.
- Form contract (field names, error shape) is locked in, so persistence work
  is mechanical when it lands.
- No third-party domain handles user data while we're still scoping privacy.

**Negative / trade-offs**

- Submissions are not durable. **Do not publish the URL until persistence is
  wired**, or applications will be silently lost.
- The `TODO(persistence)` comment is a load-bearing reminder; if it's deleted
  without action, the form silently does nothing.

**Follow-up required before public launch**

1. Choose persistence backend (recommend Resend → camp inbox + Airtable for
   roster review, but the call is the organizers').
2. Replace the `console.log` line with the adapter call.
3. Add an integration test against a sandboxed backend account.
4. Add rate limiting if the URL is shared publicly.

## Related

- `app/actions.ts` — server action with TODO marker
- `app/_components/InterestForm.tsx` — client component using `useActionState`
