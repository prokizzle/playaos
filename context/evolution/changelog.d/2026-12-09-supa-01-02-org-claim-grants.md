## 2026-12-09 — Close org-claim PostgREST paths on payments and profiles (SUPA-01, SUPA-02)

- Browser roles (`anon`, `authenticated`) lose INSERT/UPDATE/DELETE/TRUNCATE on `payments`, `dues_payments`, `dues_collections` and `applications`. All writes already use `dbAdmin`; no app behaviour changes.
- `profiles_select` now allows the caller's own profile or an org admin (`current_is_org_admin`), not every profile in the org. Member-to-member visibility needs a directory view, not raw `profiles` reads.
- `payments_select` now allows org admins or the payer's own rows (was every payment in the org, including `raw_webhook_data`).
