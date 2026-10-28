**App Store Guideline 1.8 — Account Deletion (required)**

Apps that support account creation must let users **initiate deletion of their account within the app**.

**Current state**
- App has Sign Out only (member Profile, Settings, applicant flow).
- No "Delete my account" or equivalent in-app flow.
- Backend has `apple-auth-webhook` for Apple account-delete/revoke; no user-facing deletion.

**Required**
- Add an Account or Settings option: "Delete my account" (or equivalent).
- Initiate full account (and associated data) deletion from within the app.
- If deletion is completed on a website, provide a direct link to that page; do not require email/phone support for standard deletion.
- Re-authentication or confirmation steps are allowed; making deletion unnecessarily difficult is not.

**Suggested placement:** Settings screen (member) and equivalent for applicant; consider Profile for consistency.

**Reference:** [Apple — Offering account deletion in your app](https://developer.apple.com/support/offering-account-deletion-in-your-app/)  
**Audit:** `docs/app-store-audit.md`
