# Bulk Import Members

**Date:** 2026-02-05
**Status:** Draft

## Summary

Add a "Bulk Import" modal to the admin members page. Admins upload a CSV of existing campers, the system creates auth users and profiles in Supabase, syncs contacts to a new Resend segment, and sends a welcome broadcast directing them to `app.wafflecamp.com`.

## Context

This is a new system for an existing camp. The first use of bulk import is onboarding all returning campers who have never used this platform. The welcome email should feel like the "approved" email tone — warm, camp-flavored — but framed as "we built a new portal for you."

## Decisions

| Question | Decision |
|----------|----------|
| Upload location | Modal on existing `/admin/members` page |
| CSV columns | `name` + `email` required; `phone`, `playa_name`, `year_joined`, `role`, `status` optional |
| Defaults | `role: "member"`, `status: "active"` |
| Validation | All-or-nothing — every row must be valid before import starts |
| Email delivery | Resend Broadcasts API (not per-user `sendEmail` loop) |
| Magic link | None — email links to `app.wafflecamp.com`, user signs in however they want |
| Resend segment | Created automatically per import batch |

## Architecture

### Data Flow

```
CSV file
  → Client-side parse (FileReader + split)
  → Client-side validate (required fields, email format)
  → Server-side validate (check duplicate emails against existing profiles)
  → Preview table (all green = ready)
  → Server action: create users + profiles
  → Server action: sync contacts to new Resend segment
  → Server action: create + send Resend broadcast
  → Summary screen
```

### Modal — 3 Steps

**Step 1: Upload**
- "Import Members" button opens modal
- File picker: `.csv` only
- Client-side parsing extracts headers + rows
- Column mapping: match CSV headers to known fields (case-insensitive, flexible — e.g., "Email", "email", "Email Address" all map to `email`)
- Unknown columns ignored
- Show parsed row count and detected columns

**Step 2: Preview & Validate**
- Table showing all parsed rows
- Per-row validation:
  - Client: `name` present, `email` is valid format, no duplicates within file
  - Server: no duplicates against existing `profiles.email`
- Red rows show error reason
- Admin can remove individual bad rows via X button
- "Import All" button disabled until 0 errors
- Shows count: "48 valid, 0 errors"

**Step 3: Import & Send**
- Progress indicator while import runs
- Server action sequence:
  1. Loop through rows, for each: `supabase.auth.admin.createUser({ email, email_confirm: true })` — the `handle_new_user` trigger auto-creates the profile
  2. Update each profile with extra fields (phone, playa_name, year_joined, role, status)
  3. Create Resend contacts via API, assigned to a new segment named "Bulk Import YYYY-MM-DD"
  4. Create broadcast via Resend API with welcome email HTML
  5. Send broadcast via Resend API
- Final summary: "48 members imported. Welcome email broadcast sent."

### Email Template

New template: `BulkImportWelcomeEmail`

Tone matches the "approved" application-status email — warm, camp-flavored — but framed for existing campers joining a new system. Content:

- Heading: "Welcome to the New Waffles & House Portal"
- Body: "We built a shiny new home base for our camp — your profile, shifts, payments, and everything camp-related lives here now."
- CTA button: "Visit app.wafflecamp.com" → `https://app.wafflecamp.com`
- Reminder: same onboarding steps as approval email (pay dues, join WhatsApp, read Meownual) if applicable
- Sign-off: "See you on the playa!"

Since Resend broadcasts use HTML (not React components), we'll render the React Email component to static HTML via `render()` from `@react-email/render` and pass it as the `html` parameter.

## Files Changed

| File | Change |
|------|--------|
| `src/app/(portal)/admin/members/page.tsx` | Add "Import Members" button, render modal |
| `src/app/(portal)/admin/members/import-modal.tsx` | New — 3-step modal component |
| `src/app/(portal)/admin/members/import-actions.ts` | New — server actions: validate, import, send broadcast |
| `src/lib/email/templates/bulk-import-welcome.tsx` | New — welcome email template |
| `src/lib/email/resend-broadcasts.ts` | New — Resend Broadcasts + Contacts API client |
| `src/lib/contracts/emails.ts` | Add `bulk_import_welcome` to EMAIL_TYPES |

## Edge Cases

- **Duplicate in CSV** — Flagged at preview step, must be removed before import
- **Email already exists in Supabase** — Flagged at preview step via server validation
- **Partial import failure** — If `createUser` fails mid-batch (e.g., network), show how many succeeded and which failed. Already-created users are fine (idempotent). Admin can re-import the remaining rows.
- **Resend broadcast failure** — Users are imported even if broadcast fails. Admin can resend via existing broadcast UI or re-trigger from import summary.
- **Large CSV (500+ rows)** — `createUser` is sequential so this will be slow. Show progress. Could batch in future but unlikely for a camp of this size.
