## 2026-11-18 — PLA-1137: remaining member-name searches use the shared predicate

ADR-130 (#2192) introduced `memberNameSearch`. Six member-identity name searches still used plain `ilike`, so they were not accent-insensitive or typo-tolerant. Two of them also passed raw input into a LIKE pattern, so `%` and `_` acted as wildcards. All six now use `memberNameSearch`:

- `listApplications` applicant search (`packages/db`). Email stays a literal, escaped `ilike`. The profile subquery is now also scoped to the org.
- Application workflow referrer picker (`getApplicationWorkflowOptions`).
- Member self-profile referrer lookup (`findMemberReferrers`). It now trims the query before applying the two-character minimum.
- Shelter wizard member picker (`searchShelterMembers`).
- Member photo export filter. It matches name, first name and last name; email stays a literal `ilike`.
- Email composer recipient search (`getEmailComposerOptions`).

Projections, ordering, limits and other filters are unchanged.
