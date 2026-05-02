# Email opt-in audit for OneSignal verification

This document answers OneSignal’s questions about business identity and email collection so you can complete their verification form.

---

## Primary use of OneSignal email (for your submission)

**We use OneSignal email mainly for automated transactional and onboarding messages, not marketing campaigns.**

- **Automated reminders:** We email members when they meet certain criteria (e.g. payment reminders for unpaid dues, document reminders for unsigned items, onboarding reminders for incomplete steps). These are one-to-one or criteria-based sends tied to their account or obligations.
- **Onboarding flow:** We send emails as part of the onboarding flow (e.g. next steps, missing items) when members meet defined criteria.
- **Marketing:** We have not run marketing campaigns yet. We have built an explicit opt-in for future “Community Updates” (events, news, announcements) and store consent in our database; when we do send marketing, we will restrict those sends to opted-in members only.

You can paste or adapt the above when OneSignal asks how you use email so they see the primary use is transactional/onboarding automation.

---

## 1. Business presence

*Fill in before sending to OneSignal.*

- **Official website:** [e.g. https://wafflecamp.com or your camp’s main site]
- **Social / LinkedIn:** [Links to official camp or organization social accounts; use a company/org page if applicable]

---

## 2. Email opt-in process

### How users consent to receive emails

We use **explicit opt-in** in two places:

1. **Apply / signup flow (public, before account exists)**  
2. **Logged-in member preferences (after account exists)**

Consent is stored in the database (`profiles.email_marketing_opt_in`) with timestamps for compliance (`marketing_opt_in_at`, `marketing_opt_out_at`).

---

### 2a. Where opt-in occurs

| Location | When | Type |
|----------|------|------|
| **Apply signup (web)** | User enters email to “Continue with Email” (magic link). Optional checkbox **below** the email field. | Optional checkbox; default **unchecked**. |
| **Member Preferences (web)** | Logged-in members: **Settings → Preferences** (or **Profile → Preferences**). “Communication Preferences” card. | Toggle: “Community Updates” on/off. |

**Mobile app:** The mobile app does **not** collect email marketing opt-in. It has **push** notification preferences only (shift reminders, event updates, etc.). Email consent is managed on the web (apply flow and member preferences).

---

### 2b. Opt-in language and placement

**Apply signup (magic link) – web**

- **Where:** Public apply page → “Let’s get started” section → email form.
- **Copy (default, also configurable in CMS):**
  - Checkbox label: **“Send me updates about Waffles & House events and community news”**
  - Footer: *“We’ll send you a secure link to access your application. No password needed.”*
- **Behavior:** Checkbox is **optional** and defaults to **unchecked**. User must actively check it to opt in. Submitting the form sends the magic link and, if checked, records `email_marketing_opt_in: true` and `marketing_opt_in_at`.

**Code reference (default copy):**  
UI: `src/app/(app)/(public)/apply/blocks/signup-email-form.tsx` (checkbox + `optInText`). Default copy lives in `src/lib/cms/apply-signup.ts` (`APPLY_SIGNUP_DEFAULTS.email_form.opt_in_text`), currently surfaced through the `blokText()` API. Both are slated for inlining when the Storyblok scaffolding comes out (PLA-444).

**Member Preferences – web**

- **Where:** Logged-in member → **Preferences** page.
- **Copy:**
  - **“Account & Application Updates”** – described as “Status changes, payment confirmations, shift reminders” – labeled **Required** (no toggle).
  - **“Community Updates”** – described as “Events, news, and announcements” – **toggle**. When on = opted in to marketing.
- **Behavior:** Toggle reflects current `email_marketing_opt_in`. Changing it updates the profile and sets `marketing_opt_in_at` (opt-in) or `marketing_opt_out_at` (opt-out).

**Code reference:**  
`waffles-admin-app/src/components/member/communication-preferences.tsx`,  
`waffles-admin-app/src/app/(portal)/member/settings/preferences/page.tsx`.

---

### 2c. Confirmation that users explicitly consent

- **Apply:** Marketing emails are **opt-in only**. The checkbox is unchecked by default; we do not pre-check it. We only set `email_marketing_opt_in: true` when the user checks the box and submits.
- **Preferences:** Users change a clear “Community Updates” toggle. Opt-in/opt-out and timestamps are stored in the database.
- **Unsubscribe:** Every marketing-style email can include an **“Unsubscribe from marketing emails”** link in the footer, which points to `/api/unsubscribe?token=...`. That endpoint sets `email_marketing_opt_in: false` and `marketing_opt_out_at`. The unsubscribed page states: *“You’ve been unsubscribed from marketing emails. You’ll still receive important account updates.”*

**Unsubscribe implementation:**  
`waffles-admin-app/src/lib/email/components/unsubscribe-footer.tsx`,  
`waffles-admin-app/src/app/api/unsubscribe/route.ts`,  
`waffles-admin-app/src/app/(public)/unsubscribed/page.tsx`.

---

### 2d. How the email list was collected

- **Organic signup:** Most addresses come from the **public apply flow**. Users enter their email to get a magic link; they can optionally check the box to receive “updates about Waffles & House events and community news.” No purchase or account is required to submit the form; the only requirement is a valid email to send the magic link.
- **Existing members:** Once an account exists, the email is already in the system. Consent for **marketing** (“Community Updates”) is managed in **Preferences** and can be turned on or off at any time. We do not add emails from other sources (e.g. spreadsheets) into marketing sends without an explicit opt-in or equivalent consent process; admin “broadcast” tools are intended for operational/community use and should target only opted-in users for marketing (see “Gaps / recommendations” below).

---

### Screenshots / links for OneSignal

You can provide:

1. **Apply signup:**  
   URL: `https://<your-app-domain>/apply` (or wherever the apply/signup block is).  
   Screenshot: Email form with the **unchecked** “Send me updates about Waffles & House events and community news” checkbox and the “Continue with Email” button.

2. **Member Preferences:**  
   URL: `https://<your-app-domain>/member/settings/preferences` (or `/member/profile` if preferences live there).  
   Screenshot: “Communication Preferences” card with “Account & Application Updates” (Required) and “Community Updates” toggle.

3. **Unsubscribe:**  
   URL after click: `https://<your-app-domain>/unsubscribed?success=true`.  
   Screenshot: “Unsubscribed” confirmation page stating they’ll still receive important account updates.

---

## 3. Business verification

OneSignal may ask for official business documentation, for example:

- Certificate of Status  
- Certificate of Incorporation  
- Or equivalent registration paperwork from your state or country  

Have the appropriate document (or a link to where it can be verified) ready to attach or link when they request it.

---

## Technical summary (for your team)

- **Storage:** `profiles.email_marketing_opt_in` (boolean), `marketing_opt_in_at`, `marketing_opt_out_at` (timestamps).
- **Apply flow:** `sendMagicLink(email, marketingOptIn)` in `app/(public)/apply/actions.ts`; when `marketingOptIn` is true, we update existing profile or pass `email_marketing_opt_in: true` in auth `data` (magic link).
- **Member preferences:** `updateCommunicationPreferences(emailMarketingOptIn)` in `app/(portal)/member/profile/actions.ts` and PATCH `api/member/preferences` (email marketing + timestamps).
- **Unsubscribe:** GET `/api/unsubscribe?token=<jwt>` sets opt-out and redirects to `/unsubscribed`.

---

## Gaps / recommendations (internal)

1. **New users who opt in at magic-link signup**  
   **Fixed.** Migration `00173_persist_email_marketing_opt_in_on_signup.sql` updates `handle_new_user()` so that when a new profile is created, we copy `email_marketing_opt_in` and `marketing_opt_in_at` from `raw_user_meta_data` (set by the apply form when the user checks the box). Signup opt-in is now persisted.

2. **Admin email broadcasts and opt-in**  
   The admin “broadcast” composer (`getFilteredRecipients`, segment-based sends) does **not** currently filter by `email_marketing_opt_in`. So admins can send to all members in a segment (e.g. “All Members”) regardless of consent. For OneSignal and compliance, **marketing** broadcasts should restrict to `email_marketing_opt_in = true`. **Recommendation:** Add an optional or default “Only members who opted in to Community Updates” filter (or equivalent) for broadcast sends, and use it for any campaign that counts as marketing.

Once these are addressed, you can briefly note in the OneSignal submission that new-user opt-in is persisted from signup and that marketing broadcasts are limited to opted-in members.
