# Member Onboarding Wizard Design

**Date:** 2026-03-09

## Problem

New members arrive via magic link, land on the dashboard, and face a passive checklist. Nothing compels them to act. Real user feedback confirms the gaps: the login link is easy to miss, and shelter setup feels optional. Admins lack visibility into who is undecided on attendance or shelter.

## Solution

A sequential first-run wizard that gates re-entry until each required step is answered. "Not sure yet" counts as an answer — it closes the gate and gives admins data to follow up on. The existing dashboard checklist and camp readiness gates remain unchanged. The wizard adds to them; it does not replace them.

---

## Gate Behavior

The wizard runs on every login until all required steps are done. Each login resumes from the first incomplete step. A step is done when the member gives any answer, including "not sure yet."

Two items remain soft throughout and never gate:
- Pay Dues
- Optional tasks (WhatsApp, Meownual, Instagram, etc.)

These appear on the wizard's final summary screen and on the existing dashboard checklist.

---

## Step 1 — Set Password

**Shown only if the member has no password set.**

Members who signed in via magic link have no way to log back in without requesting a new link. This step explains that and offers a fix: set a password to sign in anytime.

Skip is available. Skipping marks the step done and keeps the member on magic-link login.

---

## Step 2 — Attending This Year?

**"Are you coming to Waffles & House this year?"**

Three choices: **Yes**, **Not Sure Yet**, **No**. All three save and close the gate. Admins see the breakdown on the members list.

---

## Step 3 — Profile & Emergency Contacts

Fields are pre-filled with whatever the admin entered at import. The member reviews and completes: name, phone, emergency contact name, emergency contact phone.

No skip. This is safety data.

---

## Step 4 — Required Documents

The existing document signing flow, surfaced inline. All current required documents must be signed before proceeding.

No skip.

---

## Step 5 — Your Shelter

Four paths, described in plain terms:

| Choice | Label |
|---|---|
| Tent or personal shelter | "I'm bringing my own tent or shelter" |
| RV or trailer | "I'm bringing an RV or trailer" |
| Staying with someone | "I'm sharing with another camper" |
| Undecided | "I haven't decided yet" |

Choosing "I haven't decided yet" saves and closes the gate.

### Authority Model

Two roles apply across all shelter types:

| Role | Adding members | Requesting to join |
|---|---|---|
| Owner / RV dues payer | Immediate — ungates them | — |
| Everyone else | — | Requires owner/payer confirmation |

When an owner adds a member directly, that member's shelter step is marked done immediately. No confirmation needed. When a member requests to join, the owner receives an email with a magic confirmation link. That link opens a public page — no login required — where the owner confirms with one click. Confirmation ungates the requester.

### Tent / Personal Shelter Path

The member names the shelter, sets the type, and enters rough capacity. Two optional actions follow:

1. **Add members by search.** Finds other camp members by name. Adding them ungates their shelter step immediately.
2. **List available space.** A checkbox: "I have space available for others." Checking it auto-creates a Camp List housing listing pre-filled with the shelter details. The shareable link appears on the final screen.

### RV / Trailer Path

**Step 1: Who is paying the RV dues?**

RV dues are not split. One person holds them on their account and settles up with mates outside the app.

- **Me** — RV dues are added to my account. I collect: shelter name, length (ft), power needs, notes. I can add RV mates by name search; they are ungated immediately.
- **Someone else** — I search for the payer by name. They receive the dues on their account. I am added as a confirmed mate. No confirmation needed because the payer has full authority over their RV.

When someone *requests* to join a payer's RV (rather than being added directly), the payer receives the email notification and magic confirm link described above.

**Optional: List available space.** Same as tent path — checkbox auto-creates a Camp List listing. RV owners can set an asking price on the listing.

### Staying with Someone Path

The member searches for a shelter by camper name or shelter name and submits a join request. The owner or payer receives the magic confirm link email. The shelter step shows as **Pending** until confirmed. It does not ungate until then.

---

## Final Screen — What's Next

Before reaching the dashboard, the member sees a soft summary:

- Shareable Camp List link (if one was generated)
- Pay Dues prompt with link to the dues flow
- Any remaining optional tasks

Then → member dashboard. The existing `GettingStartedChecklist` and camp readiness gates are unchanged from this point.

---

## Camp List Integration

When a member checks "I have space available," the wizard creates a Camp List housing listing in the shelter/housing section. The listing is pre-filled with shelter type, capacity, and any notes the member entered. RV listings accept an optional asking price. The shareable link appears on the wizard's final screen for the member to copy and distribute.

---

## What Does Not Change

- `GettingStartedChecklist` component on the member dashboard
- Existing camp readiness gates
- DB schema for shelter assignments, dues, and documents (migrations defined in the implementation plan)
- All existing server actions for shelter, dues, and documents

The wizard is a new layer on top of the existing system.

---

## Scope

- New wizard route and step components under `src/app/(portal)/member/onboarding/`
- Wizard state tracked per-member (new DB table or column set on profile)
- Auth callback updated to redirect new members to wizard instead of dashboard
- Magic confirm link: signed token, public route, no-auth page
- Camp List API integration for auto-creating listings
- Admin members list: new "Attending?" and "Shelter Status" columns showing wizard answers
- No changes to existing shelter, dues, or document pages
