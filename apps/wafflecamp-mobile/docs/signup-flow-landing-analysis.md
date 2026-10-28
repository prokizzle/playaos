# Sign-up flow: do we need a landing before login?

## Current flow (summary)

| User state        | First screen   | Then |
|-------------------|----------------|------|
| No session        | **Sign-in**    | After sign-in → role determines next screen |
| Session, no role  | (redirect)     | **apply-info** (camp overview, Apply Now) → apply-requirements → application |
| Session, applicant| (redirect)     | Applicant status |
| Session, member   | (redirect)     | Member dashboard |
| Session, admin    | (redirect)     | Admin dashboard |

So today:

- **Everyone without a session** lands on the **login screen** first (logo, tagline “Your next adventure awaits”, Apple/Google/Email OTP).
- **New users** (signed in but no role) are then sent to **apply-info**, where they see camp value (amenities, events, dues, “Apply Now”) and only then go into apply-requirements and the real application.

So the “landing” content (what the camp is, why to apply) is **after** sign-in for new users.

---

## Signup-flow CRO lens

- **Show value before asking for commitment.** Right now we ask for sign-in (commitment) before showing camp value (apply-info). For new users, that’s the wrong order.
- **Two audiences:** (1) Returning users (members, applicants, admins) want to sign in. (2) New users (prospective applicants) want to understand the camp and apply. Both currently see the same first screen (sign-in) with no way to explore first.
- **Reduce uncertainty.** A first screen that only says “sign in” doesn’t answer “what is this app?” or “why should I create an account?”

So from a CRO perspective, the app **does** benefit from a step that shows value and intent **before** the login screen (or before requiring login).

---

## Recommendation: yes — add a step before login (in one of two ways)

### Option A: Dedicated landing screen before login

- **New route:** e.g. `(auth)/index` or `(auth)/welcome` as the **default** when there is no session (AuthGate sends unauthenticated users here instead of `sign-in`).
- **Content:** Short hero (Waffles & House + one-line value), then two clear CTAs:
  - **“Apply to attend”** → `apply-info` (then apply-requirements; still no auth required).
  - **“Sign in”** → `sign-in`.
- **When to require sign-in:** Only when they tap **“Continue to Application”** on apply-requirements (i.e. when they’re about to open the real application form). Until then they can browse apply-info and apply-requirements without an account.
- **Pros:** Clear separation of “discover/apply” vs “sign in”; one purpose per screen.  
- **Cons:** One extra screen and route to maintain.

### Option B: Use apply-info as the “landing” (no new screen)

- **Change AuthGate:** When there is no session, send users to **apply-info** instead of sign-in.
- **apply-info:** Keep current camp content; add a secondary CTA: **“Already have an account? Sign in”** that goes to `sign-in`.
- **Flow:** apply-info (value) → Apply Now → apply-requirements → “Continue to Application” → **then** require sign-in (redirect to sign-in if no session), then after sign-in go to the application.
- **Pros:** No new screen; value is the first thing users see; same “value before commitment” fix.  
- **Cons:** apply-info does double duty (landing + pre-application); returning users who only want to sign in must tap “Sign in” from apply-info (one extra tap).

---

## Suggested choice

- Prefer **Option B** if you want the smallest change and are okay with apply-info being the first screen for everyone (with a clear “Sign in” for returning users).
- Prefer **Option A** if you want a clear “welcome” moment and two distinct paths (Apply vs Sign in) from a single, short landing screen.

In both cases:

- **AuthGate** must allow unauthenticated users to stay on `(auth)/apply-info` and `(auth)/apply-requirements` (only redirect to sign-in when they try to enter the actual application or another protected area).
- **Sign-in** is required only at the point where they start the real application (e.g. when they tap “Continue to Application” from apply-requirements).

---

## Conclusion

**Yes, the app needs a “landing” step before the login screen** in the sense that value (what the camp is, why apply) should be visible **before** we ask for sign-in. That can be either a dedicated landing screen (Option A) or apply-info as the first screen (Option B). Both satisfy “show value before commitment” and give returning users a clear “Sign in” path.
